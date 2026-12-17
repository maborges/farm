# Contrato DeepFarms ↔ Pondaxis

Verificado nos schemas e rotas do Pondaxis em 17/12/2026. Nenhum arquivo Pondaxis foi alterado.

## Eventos e reabertura

O DeepFarms consome `balanca.ordem.cancelada.v1` e `balanca.ordem.reaberta.v1` pelo mesmo endpoint autenticado por HMAC, deduplicado por `event_id` e roteado pelo `external_reference`. A reabertura atualiza o vínculo local para `PENDENTE`, mantendo pesos e capturas históricos. O consumidor ignora replay, versão repetida ou mais antiga; o Pondaxis só reabre ordens sem pesagens, e ordens com pesagem recusadas com HTTP 409 devem originar uma nova ordem.

## Escopos

Para o fluxo operacional configurado pelo DeepFarms, a credencial deve receber `clients:write`, `orders:write`, `orders:read`, `catalogs:read`, `catalogs:write`, `weighings:read`, `weighings:reconcile`, `events:read`, `delivery:read` e `delivery:write`. Funções opcionais de administração/integração também usam `stations:read`, `stations:activate`, `operators:read`, `operators:write`, `webhooks:read`, `webhooks:manage` e `webhooks:replay`.

Os escopos são os nomes declarados pelo Pondaxis em `INTEGRATION_SCOPES`; habilitar a credencial pelo menor conjunto necessário à instalação. `orders:write` cobre criação, PATCH e cancelamento; catálogos usam leitura/escrita; consumo do outbox usa leitura e confirmação de delivery.

## Contratos revisados

- Campos de captura e produtos são importados como listas; grupos de campos usam `{ "items": [...] }`. `classificacao_papel` permanece interno ao DeepFarms e não segue no payload.
- PATCH de ordem envia correlação (máximo 120), estação UUID e contexto; cancelamento limita `motivo` a 255 caracteres e aceita `abort_in_progress`.
- Campos/grupos seguem limites Pondaxis: external id/chave 120, rótulo/nome 160, descrição 255, unidade 30, valor padrão 255; grupo de produto referencia id/string e ordem não negativa.
- Ordem preserva os literais e defaults legados; estação pode impor precedência sobre tipo/campos conforme a validação de compatibilidade do Pondaxis.
- As solicitações de compra resolvem sujeito/tipo pela configuração do produto em `ENTRADA` e campos para a mesma direção; pedido de compra serializa `data_agendada` no formato ISO-8601. Romaneio resolve commodity em `ENTRADA` e manda `contexto.direcao=ENTRADA`; comercialização resolve em `SAIDA` com `natureza_operacao=EXPEDICAO`. Animal/lote mantém `subject_type=ANIMAL`, `UNICA` e `tipo_balanca=CURRAL`.
- A estação selecionada no Pondaxis é validada contra `subject_type`, `tipo_pesagem` e contexto da ordem; incompatibilidades são rejeitadas no cadastro/redirecionamento. Campos próprios da estação continuam sendo a fonte operacional durante a pesagem e as sobrescritas configuradas nela não são substituídas por campos da commodity.
