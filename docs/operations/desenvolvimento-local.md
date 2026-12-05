# Como executar em desenvolvimento

> Conteúdo movido do `README.md` para reduzir o contexto de leitura padrão.

Execute cada bloco em um terminal separado, mantendo o backend ativo antes dos workers e das aplicações web.
Para a Balança, a ordem recomendada é: banco/migrations, backend DeepFarms,
serviço independente, configuração do conector, worker, backoffice web, PWA da
estação e Bridge do indicador.

### Subir o ambiente DeepFarms em segundo plano

O atalho `pnpm test:env` inicia e administra os processos locais da API, Web,
Campo e Agro. O PostgreSQL e o Redis continuam sendo dependências externas e
devem estar disponíveis conforme `services/api/.env.local`.

```bash
pnpm test:env start
pnpm test:env status
pnpm test:env restart --api --web
pnpm test:env stop
```

Use `pnpm test:env start --worker` para iniciar também o worker de automações.
O script verifica dependências e portas antes de iniciar cada app em sequência,
esperando uma resposta HTTP antes de seguir para o próximo. Grava logs e PIDs
em `.runtime/test-env/` e encerra apenas processos DeepFarms identificados.

### Mapa de Portas e Serviços (Sem Conflitos)

| Serviço / Aplicação | Diretório | Tecnologia | Porta | Observação |
| :--- | :--- | :--- | :---: | :--- |
| **DeepFarms API** (Backend Monolito) | `services/api` | FastAPI / Python | **8000** | Documentação interativa em `/docs` |
| **Serviço Balança** (Independente) | `balanca-platform/service` | FastAPI / Python | **8010** | Healthcheck em `/healthz` |
| **DeepFarms Web** (Painel Comercial) | `apps/web` | Next.js | **3000** | Acesso ao SaaS multi-tenant comercial |
| **PWA de Campo** | `apps/campo` | Next.js | **3002** | Operação offline-first de campo |
| **PWA Estação Balança** | `balanca-platform/station` | Next.js | **3003** | Interface de pesagem na estação |
| **PWA DeepFarms Agro** | `apps/agro` | Next.js | **3004** | Acesso gratuito: PTAX, Mercado e BYOK |
| **Ponte Eletrônica Balança (Bridge)** | `balanca-platform/bridge` | Python / Serial | **8321** | Conexão com indicador físico de pesagem |
| **Redis** | Local / Docker | Redis | **6379** | Cache distribuído L2 e rate-limiting |
| **PostgreSQL** | Local / Docker | PostgreSQL | **5432** | Banco comercial (`agrosaas`) |
| **SQLite Segregado Agro** | `data/agro_identity` | SQLite (WAL) | *Arquivo* | Banco de identidades individuais e BYOK |


### 1. Aplicar migrations do banco

O que faz: atualiza o schema PostgreSQL para o head atual antes de iniciar a API.

```bash
cd /opt/lampp/htdocs/farm/services/api
./.venv/bin/alembic upgrade head
```

### 2. Iniciar o backend FastAPI

O que faz: sobe a API em `http://localhost:8000` e disponibiliza a documentação em `/docs`.

```bash
cd /opt/lampp/htdocs/farm/services/api
./start_server.sh
```

Para iniciar manualmente sem o script:

```bash
cd /opt/lampp/htdocs/farm/services/api
./.venv/bin/uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### 3. Verificar a API

O que faz: confirma que o processo FastAPI está respondendo antes de iniciar os consumidores.

```bash
curl -fsS http://localhost:8000/docs >/dev/null && echo "API OK"
```

### 4. Iniciar o worker de automações

O que faz: executa o scheduler de automações do DeepFarms usando o virtualenv oficial da API.

```bash
cd /opt/lampp/htdocs/farm
./services/api/.venv/bin/python scripts/run_worker.py
```

### 5. Iniciar o Outbox em desenvolvimento

O que faz: processa continuamente os eventos pendentes de um tenant específico. Substitua o UUID pelo tenant desejado.

```bash
cd /opt/lampp/htdocs/farm/services/api
PYTHONPATH=. .venv/bin/python -m events.outbox_worker run --loop --tenant-id SEU_TENANT_ID
```

Não execute este modo simultaneamente com o cron global para o mesmo conjunto de tenants.

### 6. Iniciar o frontend Web

O que faz: sobe o painel administrativo em `http://localhost:3000`.

```bash
cd /opt/lampp/htdocs/farm/apps/web
pnpm run dev
```

Se houver lock antigo do Next.js:

```bash
rm -f /opt/lampp/htdocs/farm/apps/web/.next/dev/lock
```

### 7. Iniciar o PWA de Campo

O que faz: sobe a aplicação offline-first de campo em `http://localhost:3002`.

```bash
cd /opt/lampp/htdocs/farm/apps/campo
pnpm run dev
```

A primeira ativação usa `/activate` → `/pin`; depois, a aplicação abre em `/home`.

### 8. Iniciar o PWA de Balança

O que faz: sobe a aplicação de estação de pesagem em `http://localhost:3003`.

```bash
cd /opt/lampp/htdocs/balanca-platform
pnpm install
cd station
pnpm run dev
```

Para encaminhar a estação ao serviço independente, crie
`/opt/lampp/htdocs/balanca-platform/station/.env.local` a partir de
`/opt/lampp/htdocs/balanca-platform/station/.env.example` e preencha:

    BALANCA_SERVICE_URL=http://127.0.0.1:8010
    BALANCA_SERVICE_CLIENT_ID=client-id-do-agrosaas
    BALANCA_SERVICE_CLIENT_SECRET=segredo-do-agrosaas
    BALANCA_TENANT_ID=UUID_DO_TENANT_DA_ESTACAO

As credenciais não devem usar o prefixo NEXT_PUBLIC e não devem ser enviadas
ao navegador. O proxy Next.js adiciona os headers no servidor.

### 9. Iniciar o PWA DeepFarms Agro

O que faz: sobe o aplicativo gratuito do produtor rural (calculadoras, PTAX, indicadores de mercado BCB/IBGE e cofre BYOK) em `http://localhost:3004`.

```bash
cd /opt/lampp/htdocs/farm/apps/agro
pnpm run dev
```

Ou a partir da raiz do monorepo:

```bash
pnpm --filter agro dev
```

### 10. Iniciar o serviço independente da Balança

O que faz: disponibiliza a API consumida pela estação e pelo DeepFarms. A
instalação pode ser feita separadamente do backend principal.

Comandos:

    cd /opt/lampp/htdocs/balanca-platform/service
    python3 -m venv .venv
    ./.venv/bin/pip install -r requirements.txt
    cp .env.example .env
    set -a; source .env; set +a
    psql --set=ON_ERROR_STOP=1 "$BALANCA_DATABASE_URL" -f migrations/000_platform_foundation.sql
    psql --set=ON_ERROR_STOP=1 "$BALANCA_DATABASE_URL" -f migrations/001_service_tables.sql
    psql --set=ON_ERROR_STOP=1 "$BALANCA_DATABASE_URL" -f migrations/002_security_identity.sql
    psql --set=ON_ERROR_STOP=1 "$BALANCA_DATABASE_URL" -f migrations/003_contingency.sql
    ./start_server.sh

### 10.1. Configurar a integração Pondaxis no DeepFarms

Para o conector canônico, acesse `/dashboard/settings/integracoes/tara` e
salve a URL base do serviço, Client ID, Client Secret, sistema cliente e
identificador do tenant cliente. A configuração é isolada por tenant e o
segredo é armazenado criptografado. O Client ID/Secret deve ser provisionado
previamente por um administrador Pondaxis no portal ou backoffice, com os
escopos mínimos listados em “Integração Pondaxis”. Não configure essas
credenciais em `BALANCA_SERVICE_*`: esse adaptador de compatibilidade não é o
fluxo operacional da integração atual.

Para receber confirmações, salve o segredo compartilhado em
`PUT /api/v1/integracoes/balanca/webhook-credentials`, informando o UUID da
Conta Pondaxis, e configure o destino do webhook para
`POST /api/v1/integracoes/balanca/events`. O endpoint valida assinatura sobre
método, caminho, timestamp e corpo bruto, deduplica por `event_id` e confirma
com `204` após a gravação durável. Falhas recebem resposta de erro para retry;
reentregas duplicadas são aceitas sem repetir o processamento.

### 10.2. Contingência por pendrive

O serviço Balança aceita pacotes físicos assinados em
`POST /v1/contingency/import`. A estação pode exportar o arquivo para um
pendrive; o backoffice importa o arquivo pela interface que consuma essa API
ou pelo utilitário `/opt/lampp/htdocs/balanca-platform/service/import_contingency.py`. O recurso pertence
ao serviço Balança e pode ser utilizado por qualquer cliente integrado, não
somente pelo DeepFarms. O lote original, a assinatura, a sequência e o resultado
de cada pesagem são preservados para auditoria e reprocessamento.

### 10.3. Iniciar o worker da Balança

O worker entrega os eventos Observer pendentes por HTTP ou arquivo JSONL.
Configure no .env do serviço BALANCA_OUTBOX_TENANT_ID e um dos destinos:

    BALANCA_OUTBOX_TARGET_URL=https://cliente.exemplo/api/eventos
    BALANCA_OUTBOX_TARGET_API_KEY=chave-do-consumidor

ou:

    BALANCA_OUTBOX_FILE_PATH=/var/lib/balanca/outbox/eventos.jsonl

Em desenvolvimento:

    cd /opt/lampp/htdocs/balanca-platform/service
    ./.venv/bin/python run_worker.py

Em produção, instale balanca-outbox.service.example como serviço systemd.

### 11. Iniciar a ponte eletrônica da balança

O que faz: conecta o indicador físico ou simulador à aplicação da balança pela porta `8321`.

```bash
cd /opt/lampp/htdocs/balanca-platform/bridge
python3 -m venv .venv
./.venv/bin/pip install -r requirements.txt
cp config.yaml.example config.yaml
# Edite config.yaml com a porta serial ou host/porta TCP do indicador.
./.venv/bin/python -m balanca_bridge.main
```

Para usar o simulador em vez do indicador físico:

```bash
cd /opt/lampp/htdocs/balanca-platform/bridge
./.venv/bin/python simulator.py
```

Para instalar a Bridge como serviço no computador da balança:

    cd /opt/lampp/htdocs/balanca-platform/bridge
    sudo ./install.sh

Em uma rede sem internet, prepare previamente o wheelhouse em uma máquina
conectada:

    cd /opt/lampp/htdocs/balanca-platform/bridge
    ./prepare-offline-bundle.sh /tmp/balanca-bridge-wheelhouse

Transfira o diretório para a estação e instale usando:

    BALANCA_BRIDGE_WHEELHOUSE=/caminho/wheelhouse sudo -E ./install.sh

O instalador preserva o config.yaml existente. Para atualizar, execute o
mesmo instalador; a configuração local e a fila do PWA não são apagadas.

### 12. Executar o Outbox global no cron

O que faz: percorre os tenants ativos, ativa o contexto RLS de cada tenant e processa lotes de 50 eventos. Retorna `0` sem falhas e `1` quando algum tenant falha.

Validar sem processar eventos:

```bash
cd /opt/lampp/htdocs/farm/services/api
PYTHONPATH=. .venv/bin/python -m events.outbox_worker --help
PYTHONPATH=. .venv/bin/python -m py_compile scripts/run_outbox_global.py
```

Executar manualmente:

```bash
cd /opt/lampp/htdocs/farm/services/api
PYTHONPATH=. .venv/bin/python scripts/run_outbox_global.py
echo "exit_code=$?"
```

Configurar o log e o cron:

```bash
sudo install -d -o borgus -g borgus /var/log/farm
crontab -e
```

Adicione a linha abaixo. A execução a cada 5 minutos evita sobreposição em ambientes com muitos tenants; `flock` impede duas execuções simultâneas:

```cron
*/5 * * * * /usr/bin/flock -n /tmp/farm-outbox.lock /bin/bash -lc 'cd /opt/lampp/htdocs/farm/services/api && PYTHONPATH=. .venv/bin/python scripts/run_outbox_global.py >> /var/log/farm/outbox.log 2>&1'
```

Confirmar instalação e acompanhar logs:

```bash
crontab -l
tail -f /var/log/farm/outbox.log
```

### 12.1. Gerar o pacote offline da estação

Com a máquina de empacotamento conectada:

    cd /opt/lampp/htdocs/balanca-platform/station
    npm run package:offline

Transfira o diretório gerado em `/opt/lampp/htdocs/balanca-platform/station/dist` para a estação. A primeira
ativação e a sincronização inicial precisam ocorrer com rede disponível. Não
apague o IndexedDB durante uma atualização, pois ele contém as pesagens
pendentes.

### 12.2. Verificar a instalação completa

Execute as verificações abaixo:

    curl -fsS http://127.0.0.1:8000/docs >/dev/null && echo "DeepFarms API OK"
    curl -fsS http://127.0.0.1:8010/healthz && echo "Balanca service OK"
    curl -fsS http://127.0.0.1:8010/readyz && echo "Balanca database OK"
    curl -I http://127.0.0.1:3000
    curl -I http://127.0.0.1:3002
    curl -I http://127.0.0.1:3003
    curl -I http://127.0.0.1:3004
    systemctl status balanca-bridge.service --no-pager

Na estação, confirme: ativação do terminal, login do operador, leitura estável
da Bridge, criação do ticket offline, fila pendente e reprocessamento após
restaurar a rede.

### 13. Parar os processos de desenvolvimento

O que faz: encerra a API e os servidores Next.js iniciados por este workspace.

```bash
# mata processo na porta
lsof -i :8000
kill 12345

# força kill
lsof -i :8000
kill -9 12345

# mata processos pelo nome
pkill -f "uvicorn|next dev"
```
