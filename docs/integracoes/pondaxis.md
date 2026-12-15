# Integração Pondaxis

> Conteúdo movido do `README.md` para reduzir o contexto de leitura padrão.

O conector canônico do DeepFarms é `services/api/integracoes/tara`; ele faz
requisições ao Pondaxis por `/api/v1/integracoes/tara`. A integração de
`services/api/integracoes/balanca` recebe webhooks assinados e mantém contratos
de eventos; não crie um segundo fluxo de ordens ou sincronização nessa pasta.
O contrato externo vigente é `GET <PONDAXIS_BASE_URL>/openapi.json`, descrito
operacionalmente em `/opt/lampp/htdocs/pondaxis/service/README.md`.

Configure por tenant a URL base e o Client ID/Secret. O segredo é criptografado
no domínio de integrações e nunca é devolvido ao frontend. Em chamadas HTTP de
saída, o Pondaxis autentica pelos headers `X-Balanca-Client-ID` e
`X-Balanca-Client-Secret`; a Conta é obtida dessa credencial. Não envie
`X-Tenant-ID` para o Pondaxis: o tenant DeepFarms fica no payload como
`client_tenant_id` e a credencial deve estar vinculada à Conta Pondaxis
correspondente.

Um administrador Pondaxis provisiona a credencial API Client pelo backoffice
ou portal (as rotas `/v1/admin/api-clients` exigem JWT humano e permissão
administrativa). O DeepFarms nunca chama essas rotas com Client ID/Secret.
Cadastre apenas os escopos necessários para as operações habilitadas:

| Operação | Escopo Pondaxis |
| --- | --- |
| Associar identidade do sistema em `POST /v1/clients` | `clients:write` |
| Criar ordem em `POST /v1/orders` | `orders:write` |
| Consultar ordem em `GET /v1/orders/{id}` | `orders:read` |
| Consultar pesagens em `GET /v1/weighings` | `weighings:read` |
| Consultar eventos em `GET /v1/events` | `events:read` |
| Criar/revogar operador em `/v1/client/operators` | `operators:write` |
| Listar operadores em `GET /v1/client/operators` | `operators:read` |
| Consultar/configurar/repetir webhooks | `webhooks:read`, `webhooks:manage`, `webhooks:replay` |
| Ativar estação em `POST /v1/stations/activate` | `stations:activate` |

O cliente envia `Idempotency-Key` nas criações repetíveis de ordem/operador.
A sincronização usa o cursor opaco devolvido em `next_cursor` e só persiste o
cursor após cada página ter sido obtida com sucesso. GET e POST idempotentes
são repetidos em falhas de rede/429/5xx com backoff limitado; 401/403 e demais
erros de contrato não são repetidos. Um 403 indica escopo ausente ou operação
não autorizada.

Para webhooks de entrada, configure `PUT /api/v1/integracoes/balanca/webhook-credentials`
com o UUID da Conta e o segredo HMAC compartilhado (mínimo 32 caracteres), e
aponte a entrega Pondaxis para `POST /api/v1/integracoes/balanca/events`.
O DeepFarms valida HMAC sobre método, caminho, timestamp e corpo bruto, valida
o envelope e a Conta, e deduplica pelo `event_id` antes de publicar no outbox.
Só responde `204` depois da persistência/publicação durável; falhas retornam
erro para retry e duplicatas aceitas retornam sucesso sem reaplicar negócio.

Rotas internas principais: `PUT/GET /config`, `POST /clients`, `POST /orders`,
`GET /orders/{id}`, `GET /weighings`, `POST /weighings/sync`, `GET /events`,
`GET/PUT /webhooks`, `POST /webhooks/replay` e `POST /stations/activate`.
O teste de conexão consulta uma página leve e registra o resultado sem expor
credenciais. O cadastro inicial da identidade em `/v1/clients` exige
`clients:write`; a credencial em si deve existir previamente.

## Campos Dinâmicos de Captura, Grupos e Classificação

1. **Separação de responsabilidades (Pondaxis vs DeepFarms):**
   - O **Pondaxis** é generalista: armazena e coleta apenas a definição neutra dos campos (`chave`, `rotulo`, `tipo`, `opcoes`, `unidade`, `valor_padrao`, `status`), os grupos (`etapas_padrao`, `direcoes_padrao`, itens com `ativo`/`obrigatorio`/`ordem`) e o vínculo `Produto <-> Grupos`, devolvendo `{ [chave]: valor }` em `payload.contexto.dados_captura` nos webhooks `balanca.pesagem.etapa_registrada.v1` e `balanca.pesagem.concluida.v1`.
   - O **DeepFarms (ERP)** concentra a regra de negócio: o campo local `classificacao_papel` (`NENHUM`, `UMIDADE`, `IMPUREZA`, `DEFEITO`, `SAFRA`) nunca é enviado ao Pondaxis; ele mapeia quais chaves recebidas em `dados_captura` compõem descontos e peso líquido classificado em Compras e Romaneios (com fallback automático para chaves padrão como `umidade_pct`, `impureza_pct`, `broca_pct`, `avariados_pct` e `safra`).
2. **Fluxo em 4 etapas:**
   - **Campos** (`/tara/campos-captura`) -> **Grupos** (`/tara/grupos-captura`, com etapas, direções e toggle `ativo` por item) -> **Produtos / Commodities** (`/tara/produtos/{id}/grupos-captura` e `/tara/commodities/{id}/grupos-captura`) -> **Injeção em `contexto.campos_captura`** ao criar ordens (`POST /v1/orders`) em Compras, Romaneios e Comercialização.
3. **Arquivamento (Soft-delete):**
   - Campos em uso por grupos/estações e grupos vinculados a produtos/commodities não podem ser excluídos fisicamente (`409 Conflict`); utilize `/arquivar` (`INATIVO`) e `/reativar` (`ATIVO`) para preservar o histórico.
4. **Compatibilidade:**
   - Os atributos `obrigatorio_padrao`, `etapas_padrao` e `direcoes_padrao` permanecem no modelo de `PondaxisCampoCaptura` apenas por compatibilidade retroativa com o contrato inicial (deprecated; enviados com defaults `false` / `[]`).
