# DeepFarms — Runbook de deploy de produção na Hostinger

**Versão:** 2.1  
**Data:** 24/11/2026  
**Ambiente-alvo:** Hostinger VPS KVM 4, Ubuntu  
**Projeto Compose:** `farm` (`/opt/deepfarms/farm/docker-compose.hostinger.yml`)  
**Status:** procedimento operacional padrão ativo via CLI `deploy_hostinger` (`/usr/local/bin/deploy_hostinger`)

---

## 1. Objetivo e limites

Este documento define o procedimento oficial para publicar imagens no GitHub Container Registry (GHCR) e atualizar a aplicação DeepFarms na VPS Hostinger utilizando a CLI [`scripts/deploy_hostinger`](../../scripts/deploy_hostinger) (instalada em `/usr/local/bin/deploy_hostinger`), preservando banco de dados, volumes persistentes, arquivos de ambiente e serviços não selecionados.

Regras operacionais fundamentais:

- **Imagens imutáveis:** cada atualização aplica o digest `@sha256:...` exato da build publicada para o commit SHA aprovado. Nunca usar tags mutáveis como `latest` ou `pilot`.
- **Persistência no Compose e backup:** antes de atualizar qualquer serviço, o `deploy_hostinger` gera uma cópia de segurança `docker-compose.hostinger.yml.bak.YYYYMMDDHHMMSS` e grava os novos digests diretamente em `/opt/deepfarms/farm/docker-compose.hostinger.yml`, garantindo que recriações futuras do Compose não voltem para imagens antigas.
- **Política de migrations:** o deploy padrão **não** executa migrations nem altera schema/dados. Quando uma release incluir nova migration Alembic, ela deve ser revisada e testada previamente e aplicada explicitamente com a flag `-m` / `--migrate` (que executa `alembic upgrade head` no container `api` após `docker compose up -d`).
- **Limite de rollback:** rollback restaura apenas as imagens da aplicação; ele **não** reverte migrations Alembic, DDL ou DML já executados no PostgreSQL.

---

## 2. Ambientes e arquitetura verificada

| Ambiente | Máquina / usuário | Diretório |
|---|---|---|
| Desenvolvimento | Lauro, WSL Ubuntu / `borgus` | `/opt/lampp/htdocs/farm` |
| Banco de desenvolvimento | Flash, WSL Borgus | ambiente separado |
| Produção | Hostinger VPS / `deepfarms` | `/opt/deepfarms/farm` |

### Inventário confirmado em produção (`18/11/2026`)

Todos os nove containers abaixo são gerenciados pelo projeto Compose `farm` em `/opt/deepfarms/farm/docker-compose.hostinger.yml`:

| Serviço Compose | Container | Componente GHCR / Imagem base | Porta local |
|---|---|---|---|
| `web` | `farm-web-1` | `web` (`ghcr.io/maborges/deepfarms-web@sha256:...`) | `127.0.0.1:3000` |
| `campo` | `farm-campo-1` | `campo` (`ghcr.io/maborges/deepfarms-campo@sha256:...`) | `127.0.0.1:3002` |
| `agro` | `farm-agro-1` | `agro` (`ghcr.io/maborges/deepfarms-agro@sha256:...`) | `127.0.0.1:3004` |
| `api` | `farm-api-1` | `backend` (`ghcr.io/maborges/deepfarms-backend@sha256:...`) | `127.0.0.1:8000` |
| `automations-worker` | `farm-automations-worker-1` | `backend` (`ghcr.io/maborges/deepfarms-backend@sha256:...`) | interna (`8000/tcp`) |
| `background-worker` | `farm-background-worker-1` | `backend` (`ghcr.io/maborges/deepfarms-backend@sha256:...`) | interna (`8000/tcp`) |
| `outbox-worker` | `farm-outbox-worker-1` | `backend` (`ghcr.io/maborges/deepfarms-backend@sha256:...`) | interna (`8000/tcp`) |
| `postgres` | `farm-postgres-1` | `postgres:16` (protegido; nunca recriado sem plano próprio) | interna (`5432/tcp`) |
| `redis` | `farm-redis-1` | `redis:7-alpine` | interna (`6379/tcp`) |

### Mapeamento de componentes publicados pelo CI/CD

| Componente | Imagem GHCR | Dockerfile | Ocorrências no Compose | Gatilho em `changed_components.py` |
|---|---|---|---|---|
| `backend` | `ghcr.io/maborges/deepfarms-backend` | `Dockerfile.backend` | **4** (`api` + 3 workers) | `services/api/**`, `scripts/**`, `Dockerfile.backend` |
| `web` | `ghcr.io/maborges/deepfarms-web` | `Dockerfile.web` | **1** (`web`) | `apps/web/**`, `Dockerfile.web`, `packages/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` |
| `campo` | `ghcr.io/maborges/deepfarms-campo` | `Dockerfile.campo` | **1** (`campo`) | `apps/campo/**`, `Dockerfile.campo`, `packages/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` |
| `agro` | `ghcr.io/maborges/deepfarms-agro` | `Dockerfile.agro` | **1** (`agro`) | `apps/agro/**`, `Dockerfile.agro`, `packages/**`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` |

Alterações somente em `docs/**` ou `README.md` não acionam build de imagens.

---

## 3. Passo a passo do deploy padrão (`deploy_hostinger`)

### Visão rápida do fluxo

```mermaid
flowchart LR
    A["1. Local: git push main<br/>Gera NOVO_SHA"] --> B["2. GitHub Actions<br/>Usa BASE_SHA anterior<br/>Publica imagens :NOVO_SHA"]
    B --> C["3. VPS: --dry-run<br/>Valida NOVO_SHA"]
    C --> D["4. VPS: deploy_hostinger NOVO_SHA<br/>Atualiza Compose + sobe containers"]
    D --> E["5. Validar healthchecks<br/>Anotar NOVO_SHA na Seção 6"]
```

**Guarde apenas estes 2 hashes (40 caracteres) durante o deploy:**
- **`BASE_SHA`** = commit da **última release já publicada** (use o valor destacado no topo da **[Seção 6](#6-histórico-de-releases-e-base_sha-atual)**). Ele serve **só** para o GitHub Actions saber o que mudou desde o último deploy.
- **`NOVO_SHA`** = commit **novo** que você acabou de enviar para `main` (`git rev-parse HEAD`). Ele serve para o `deploy_hostinger` baixar e aplicar as novas imagens na VPS.

> **Regra de ouro:** `BASE_SHA` e `NOVO_SHA` **nunca** são iguais. Se forem iguais, o GitHub Actions entende que nada mudou e pula a publicação das imagens.

---

### Passo 1 — Máquina local (`/opt/lampp/htdocs/farm`): Commit e Push

1. Revise suas alterações, rode os testes pertinentes e garanta que não há segredos ou `.env` no staging. *(Se houver migration Alembic nova, confirme que `alembic heads` possui apenas um head.)*
2. Faça o commit dos arquivos revisados e envie para `main`:
   ```bash
   git status -s
   git add <arquivos-revisados>
   git commit -m "feat(modulo): descricao objetiva da alteracao"
   git push origin main
   ```
3. Copie o **`NOVO_SHA`** (40 caracteres):
   ```bash
   git rev-parse HEAD
   ```

---

### Passo 2 — GitHub Actions: Build e publicação das imagens no GHCR

O CI comum (`ci.yml`) apenas testa e valida; quem publica as imagens no GHCR é o workflow manual [`publish-images.yml`](../../.github/workflows/publish-images.yml).

1. No GitHub, abra **Actions → Publish DeepFarms images to GHCR → Run workflow**.
2. Preencha o formulário:
   - **Use workflow from:** `Branch: main`
   - **`approve_publish`:** **`true`** *(se deixar `false`, o build roda mas não publica nada)*
   - **`base_sha`:** cole o **`BASE_SHA`** da última release (disponível na **[Seção 6](#6-histórico-de-releases-e-base_sha-atual)**)
3. Clique em **Run workflow** e acompanhe:
   - O job `validate` roda a suíte completa de testes e validações.
   - O job `changed-components` compara `base_sha..HEAD` e decide quais componentes (`backend`, `web`, `campo`, `agro`) precisam de nova imagem.
   - Se o Environment **`ghcr-publish`** pedir aprovação manual, clique em **Review deployments → Approve and deploy**.
4. Aguarde todos os jobs (inclusive **`publish`**) ficarem verdes antes de ir para a VPS.

<details>
<summary>Não tem certeza do <code>BASE_SHA</code>? Como conferir na VPS ou no GitHub</summary>

- **Na VPS (mais confiável):** lê o commit gravado dentro dos containers em execução:
  ```bash
  docker inspect farm-api-1 farm-web-1 farm-campo-1 farm-agro-1 \
    --format '{{.Name}}: {{ index .Config.Labels "org.opencontainers.image.revision" }}'
  ```
  Use o SHA mais recente entre os containers.
- **Via GitHub CLI (`gh`):**
  ```bash
  gh run list --workflow publish-images.yml --branch main --status success --limit 5 \
    --json headSha,displayTitle,createdAt
  ```
- *(Apenas na primeira publicação histórica do repositório usa-se `0000000000000000000000000000000000000000`.)*

</details>

---

### Passo 3 — VPS Hostinger: Conferir ambiente e simular (`--dry-run`)

Conecte na VPS (`ssh deepfarms@IP_DA_VPS`) e entre no diretório do projeto:

```bash
cd /opt/deepfarms/farm
docker compose -p farm -f docker-compose.hostinger.yml ps --all
```

> *(Opcional)* Só atualize o binário `/usr/local/bin/deploy_hostinger` se você tiver alterado `scripts/deploy_hostinger` neste release — veja os comandos na seção **[Referência e instalação da CLI](#31-instalação-atualização-e-referência-da-cli-deploy_hostinger)**.

Simule o deploy com `--dry-run` (não baixa imagens nem altera arquivos):

```bash
# Detecção automática dos componentes publicados para o NOVO_SHA:
deploy_hostinger <NOVO_SHA> --dry-run

# Ou informando explicitamente os componentes publicados no Passo 2:
deploy_hostinger <NOVO_SHA> backend web --dry-run
```

---

### Passo 4 — VPS Hostinger: Executar o deploy

Com o `--dry-run` validado, rode o deploy real escolhendo **uma** das opções abaixo:

- **Sem migration nova no banco (caso padrão):**
  ```bash
  deploy_hostinger <NOVO_SHA>
  ```
- **Com migration Alembic nova e revisada:**
  ```bash
  deploy_hostinger <NOVO_SHA> --migrate
  ```

*(Você também pode listar os componentes após o SHA, ex.: `deploy_hostinger <NOVO_SHA> backend web`, caso queira exigir que aqueles componentes específicos existam no GHCR para aquele SHA.)*

**O que o `deploy_hostinger` faz automaticamente:**
1. Faz `docker pull` das imagens publicadas para `<NOVO_SHA>` e extrai o digest imutável `@sha256:...`.
2. Cria backup `docker-compose.hostinger.yml.bak.YYYYMMDDHHMMSS`.
3. Atualiza os digests no `docker-compose.hostinger.yml`.
4. Sobe os serviços com `docker compose -p farm -f /opt/deepfarms/farm/docker-compose.hostinger.yml up -d`.
5. *(Se `--migrate`)* Roda `alembic upgrade head` no container `api`.
6. Mostra o status final dos containers.

---

### Passo 5 — Pós-deploy: Validar saúde e atualizar o Runbook

1. Confirme que os containers estão `Up` e sem reinicializações inesperadas:
   ```bash
   docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
   docker inspect farm-api-1 farm-web-1 \
     --format '{{.Name}}: Estado={{.State.Status}} Reinicios={{.RestartCount}}'
   ```
2. Valide os endpoints HTTP locais na VPS:
   ```bash
   curl -fsS -o /dev/null -w 'live HTTP %{http_code}\n' http://127.0.0.1:8000/health/live
   curl -fsS -o /dev/null -w 'ready HTTP %{http_code}\n' http://127.0.0.1:8000/health/ready
   curl -fsS -o /dev/null -w 'mercado HTTP %{http_code}\n' http://127.0.0.1:8000/api/v1/public/mercado/precos
   curl -fsS -o /dev/null -w 'web HTTP %{http_code}\n' http://127.0.0.1:3000/login
   curl -fsS -o /dev/null -w 'campo HTTP %{http_code}\n' http://127.0.0.1:3002/home
   curl -fsS -o /dev/null -w 'agro HTTP %{http_code}\n' http://127.0.0.1:3004/
   ```
3. Teste os fluxos alterados na aplicação e confira os logs (`docker compose -p farm -f docker-compose.hostinger.yml logs --tail=100 api`).
4. **Atualize a [Seção 6](#6-histórico-de-releases-e-base_sha-atual)** deste documento anotando o `<NOVO_SHA>` como o próximo `base_sha` e registrando os novos digests `@sha256:...`.

---

### 3.1 Instalação, atualização e referência da CLI `deploy_hostinger`

*(Necessário somente na primeira instalação na VPS ou quando [`scripts/deploy_hostinger`](../../scripts/deploy_hostinger) for alterado.)*

**Pré-requisitos na VPS:** `docker` (com plugin `docker compose`), `python3`, permissão de acesso ao Docker e login ativo no GHCR (`docker login ghcr.io`).

**Atualizar na VPS com clone em `/opt/deepfarms/farm`** *(sem rodar `git pull`, para não conflitar com arquivos locais)*:
```bash
cd /opt/deepfarms/farm
git fetch origin main
git show FETCH_HEAD:scripts/deploy_hostinger | sudo tee /usr/local/bin/deploy_hostinger > /dev/null
sudo chmod 755 /usr/local/bin/deploy_hostinger
```

**Alternativa via `scp` (sem clone Git na VPS):**
```bash
# Local:
scp /opt/lampp/htdocs/farm/scripts/deploy_hostinger usuario@IP_DA_VPS:/tmp/deploy_hostinger
# VPS:
sudo install -m 755 /tmp/deploy_hostinger /usr/local/bin/deploy_hostinger && rm -f /tmp/deploy_hostinger
```

#### Opções e variáveis da CLI

```text
Uso: deploy_hostinger [COMMIT_SHA] [COMPONENTES...] [OPCOES]
```

| Parâmetro / Opção / Variável | Comportamento |
|---|---|
| `COMMIT_SHA` | Hash SHA completo de **40 caracteres** (hashes curtos de 7–39 chars são rejeitados). Se omitido, resolve `HEAD` de `main` via `git ls-remote`. **Na VPS, informe o SHA explicitamente**, pois o padrão de `DEEPFARMS_REPO_URL` é HTTPS enquanto a VPS usa SSH. |
| `COMPONENTES` | Lista opcional entre `backend`, `web`, `campo`, `agro`. **Informados:** modo estrito (falha se algum não tiver imagem para o SHA). **Omitidos:** verifica os 4 e atualiza apenas os publicados para aquele SHA. |
| `-m`, `--migrate` | Executa `alembic upgrade head` no container `api` logo após `up -d`. |
| `-c`, `--compose <caminho>` | Caminho alternativo para o `docker-compose`. |
| `-n`, `--dry-run` | Simula a execução sem baixar imagens nem alterar arquivos. |
| `-h`, `--help` | Exibe a ajuda completa da CLI. |
| `DEEPFARMS_REPO_URL` | Padrão `https://github.com/maborges/farm.git` (use `git@github.com:maborges/farm.git` na VPS se quiser omitir o SHA). |
| `DEEPFARMS_GHCR_OWNER` | Padrão `maborges`. |
| `DEEPFARMS_COMPOSE_FILE` | Padrão `/opt/deepfarms/farm/docker-compose.hostinger.yml`. |
| `DEEPFARMS_PROJECT` | Padrão `farm`. |

---

## 4. Rollback no fluxo `deploy_hostinger`

Como cada execução bem-sucedida de `deploy_hostinger` cria um backup completo do `docker-compose.hostinger.yml` com os digests anteriores imutáveis, o rollback de aplicação restaura o arquivo de backup e reaplica o Compose:

```bash
cd /opt/deepfarms/farm
ls -lt docker-compose.hostinger.yml.bak.*
cp docker-compose.hostinger.yml.bak.<TIMESTAMP> docker-compose.hostinger.yml
docker compose -p farm -f docker-compose.hostinger.yml up -d
docker compose -p farm -f docker-compose.hostinger.yml ps
```

Alternativamente, sabendo o SHA da release anterior cujas imagens ainda estão no GHCR, também é possível executar `deploy_hostinger <SHA_ANTERIOR> <COMPONENTES>`.

**Atenção:**
- Rollback de imagem **não** desfaz migrations Alembic já aplicadas (`alembic upgrade head`). Se a release problemática alterou o schema de forma incompatível com a versão anterior, execute primeiro um plano específico e revisado de banco antes de retornar a imagem da API.
- Não execute `docker image prune` antes de confirmar a estabilidade da nova versão, para manter as imagens anteriores disponíveis no cache local em caso de rollback imediato.

---

## 5. Fluxo alternativo com controller estrito (`scripts/cicd`)

O repositório também mantém o controller estrito [`scripts/cicd/deploy_hostinger.py`](../../scripts/cicd/deploy_hostinger.py) com wrappers [`scripts/cicd/deploy_hostinger.sh`](../../scripts/cicd/deploy_hostinger.sh) e [`scripts/cicd/rollback_hostinger.sh`](../../scripts/cicd/rollback_hostinger.sh). Diferenças principais em relação ao fluxo padrão (`scripts/deploy_hostinger`):

- Exige execução como root/`sudo` em Linux, `DEEPFARMS_DEPLOY_TARGET=hostinger`, `--confirm-production`, manifesto JSON (`release-<comp>-<SHA>.json`), recibo JSON de backup gerado há menos de 24h (com validação de tarefa agendada, manipulação segura de temporários, teste recente de restore isolado, caminho absoluto e SHA-256 do artefato) e overlay `docker-compose.hostinger.healthchecks.yml`.
- Exige projeto `farm`, serviços protegidos `postgres` e `redis`, healthchecks nos serviços selecionados e volumes `farm_postgres_data`, `farm_redis_data` e `farm_uploads_data`.
- Aceita `backend`, `web`, `campo`, `agro` (sem suporte a `migrations` ou execução de Alembic).
- Grava estado de rollback em `/var/lib/deepfarms-deploy/previous.json` e utiliza um **override temporário** removido ao final — ou seja, **não** persiste os digests novos dentro do `docker-compose.hostinger.yml`.

Caso seja utilizado em uma janela com governança estrita:

```bash
# Deploy
cd /opt/deepfarms/farm
export DEEPFARMS_DEPLOY_TARGET=hostinger
sudo --preserve-env=DEEPFARMS_DEPLOY_TARGET \
  scripts/cicd/deploy_hostinger.sh \
  --manifest /caminho/protegido/release-manifest.json \
  --components backend \
  --backup-receipt /caminho/protegido/backup-receipt.json \
  --confirm-production

# Rollback (restaura /var/lib/deepfarms-deploy/previous.json)
sudo --preserve-env=DEEPFARMS_DEPLOY_TARGET \
  scripts/cicd/rollback_hostinger.sh \
  --confirm-production
```

---

## 6. Histórico de releases e `base_sha` atual

> **Próximo `base_sha` para o workflow `publish-images.yml`:** `bbaec0f0cb196f032da4297f725292d08752426d`

### Release atual em produção — `24/11/2026`

- **Commit SHA (`base_sha` vigente):** `bbaec0f0cb196f032da4297f725292d08752426d`
- **Migrations aplicadas:** `20261123_demo_readonly_profile` *(via `--migrate`)*

| Componente | Ocorrências atualizadas | Digest SHA-256 em execução |
|---|---|---|
| `backend` (`api` + 3 workers) | 4 | `sha256:139d176a445bf1ab1bfccb5bcf285afc41552e6815f20c6c09d98f955cf1b3d2` *(atualizado em `bbaec0f0cb196f032da4297f725292d08752426d`)* |
| `web` | 1 | `sha256:2700bd64ce52ed2c2ace1d9907650aa175862d3fb2da419f8bf9af9dc23d8c5d` *(atualizado em `bbaec0f0cb196f032da4297f725292d08752426d`)* |
| `campo` | 1 | `sha256:7b385bec100c2c21d27db010372fe642b9bafd99264aa905396deaff7a7cf78c` *(mantido em `678012d261e913544b6f8b228b16a58100d996b9`)* |
| `agro` | 1 | `sha256:659e0ee7b19e1161d5fd9f834d0b31a2fa6691ba6ce1f7679726f432ddf9c4b2` *(atualizado em `bbaec0f0cb196f032da4297f725292d08752426d`)* |

### Releases anteriores registradas

| Data | Commit SHA | Observação |
|---|---|---|
| 23/11/2026 | `678012d261e913544b6f8b228b16a58100d996b9` | Deploy somente de `campo` e `agro` (sem migration); `campo` `@sha256:7b385bec100c2c21d27db010372fe642b9bafd99264aa905396deaff7a7cf78c`, `agro` `@sha256:59b03e789b704236f707b58875a810ff8a7d5b71a2e93ab09f4a105917c81548` (`backend` e `web` mantidos em `88ea65aae64328491c0484cb1d0c9d83437ab1a8`) |
| 22/11/2026 | `88ea65aae64328491c0484cb1d0c9d83437ab1a8` | Coletor multi-fonte de cotações (`agro_collector`), acessibilidade em commodities e homologação Hostinger; migrations `20261119_rls_global_catalog_admin_write`, `20261120_pecuaria_lote_hibrido`, `20261122_agro_collector_foundation` *(via `--migrate`)*; `backend` `@sha256:ad7c43b719197aeecdeb507056ab45c6c681b7189beec5893b38c707aa5b1737`, `web` `@sha256:5813436027109010348edb078402a87a37cd0584c10c2343018bffdcffc1c349`, `campo` `@sha256:0fbb2da86e1a47a14827c19d3614a5c7e82e9eb6583e768c16cc467f33d62b3d`, `agro` `@sha256:12ac6266eaaa79d20c026b7f594d505d71e143aad7d95bf76010558c6c1dc7a5` |
| 19/11/2026 | `2f2acc104b60e3ee2ec4f0a2421ad2a27afb5165` | Release sem migration; `backend` `@sha256:a1d882054f0a73f579383c6df99ed14d2e9a6fb8cfc8ede35d28eedf3420e953`, `web` `@sha256:e89e401a9cf85b4954218c5405bf780427015ec72f7951af80632fc2a682f193` (`campo` e `agro` mantidos no commit `30fd5daebd1d5c511d02629d24d303dc878add8b`) |
| 18/11/2026 | `5e99b24ddc38f48ce41101e49027e86f944cec7a` | Viabilidade, Fluxo de Caixa, CapEx e Hectares ILPF; migration `20261118_plano_acao_capex`; backup `.bak.20261119012247`; `backend` `@sha256:3a261eefb8fdde9ff99198503d605cff049ebf40209662a2cb170a55e04c388f`, `web` `@sha256:2f068a75de57244980283585569f646ad3c44a340e2a1f80ec19d733b3f8b99d` |
| Anterior a 18/11/2026 | `d97e0a36891af84ee276fef8cd39cbbbf020c709` | `feat: adicionar gerenciamento de alterações de plano pendentes e tratamento de upgrade automático` |

### Baseline histórico da migração GHCR — `04/11/2026`

Digests consolidados na migração inicial para GHCR (registro histórico):

| Aplicação | Digest SHA-256 histórico |
|---|---|
| Web | `a442620a9ec89714db8c609df11a052b3312bb21223092b93414986a09ba3d73` |
| Campo | `53644851660b1a4340826dfff892982088e83a171c1e71894a4e8da689d58900` |
| Agro | `53f68032d9f3b31472383d0a04ad37a7122a4566f7449bcdf4d722f8dbc0f1d6` |
| Backend e workers | `bb81cb9c502051b6710212c5b6dbf199a3b7e31fee8fbd80d7b25023f72473dc` |

---

## 7. Segurança e preservação

Durante qualquer deploy, é **proibido** executar sem plano específico revisado e autorização explícita:

- DDL/DML manual no banco de produção `farms`, criação ou alteração manual de roles ou políticas RLS;
- comandos destrutivos do Docker: `docker volume prune`, `docker system prune`, `down -v`, `--volumes`;
- impressão, commit ou envio de arquivos `.env`, tokens GHCR ou saída expandida de `docker compose config`;
- sincronização destrutiva na árvore da VPS (`git reset --hard`, `git clean -fd`, `git pull` forçado);
- alteração do mecanismo de descoberta de tenants ou ativação indevida de `RECOMMENDATION_DISPATCHER_DATABASE_URL`.

Preservar integralmente `farm-postgres-1`, `farm-redis-1`, volumes de banco, cache e uploads, bem como outros projetos eventualmente hospedados na VPS.

---

## 8. Registro do deploy

| Campo | Informação |
|---|---|
| Data/hora e fuso | |
| Responsável | |
| Host / projeto Compose | |
| Commit Git (`<NOVO_SHA>`) | |
| Workflow e URL/run | |
| Componentes atualizados | |
| Migration Alembic aplicada (`--migrate`?) | |
| Digests anteriores e novos | |
| Arquivo de backup Compose (`.bak.*`) | |
| Resultado dos healthchecks / endpoints | |
| Resultado funcional e logs relevantes | |
| Reinicializações inesperadas? | |
| Rollback necessário? | |
| Veredicto | GO / GO COM RESSALVAS / NO-GO |

---

## 9. Melhorias e pendências de governança contínua

Itens já resolvidos em relação à versão 1.0:
- `farm-web-1` já está integrado e gerenciado diretamente em `/opt/deepfarms/farm/docker-compose.hostinger.yml`.
- CLI `deploy_hostinger` instalada em `/usr/local/bin/deploy_hostinger`, persistindo digests `@sha256:...` no Compose e criando backup automático `.bak.<timestamp>` antes de cada alteração.

Pendências operacionais de endurecimento contínuo:
1. Manter rotina agendada de backup lógico/físico do PostgreSQL de produção com ensaios periódicos de restauração isolada (e emissão de recibo caso se opte por adotar o controller estrito `scripts/cicd`).
2. Revisar periodicamente as proteções da branch `main` e os revisores obrigatórios do Environment `ghcr-publish` no GitHub.
3. Monitorar espaço em disco da VPS para retenção segura de imagens anteriores de rollback e arquivos `.bak.*` antigos.
4. Opcionalmente, realizar limpeza controlada dos arquivos locais/untracked legados em `/opt/deepfarms/farm` (após inspeção de diff e backup) caso haja necessidade de alinhar o checkout da VPS com `origin/main`.
5. Opcionalmente, definir `DEEPFARMS_REPO_URL=git@github.com:maborges/farm.git` no ambiente da VPS para permitir resolução automática de `HEAD` ao omitir `COMMIT_SHA`.

---

## 10. Regra operacional

Publicar imagens imutáveis pelo GitHub Actions, simular com `--dry-run`, usar `--migrate` somente após revisão de schema/migration, validar healthchecks e fluxos funcionais após cada janela e manter o último backup do Compose e imagens locais preservados para rollback rápido.
