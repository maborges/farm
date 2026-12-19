# Features — Agrícola (safras, fenologia, NDVI, custeio e áreas)

> Conteúdo movido do `README.md` para reduzir o contexto de leitura padrão.

## Índice

- [Acompanhamento Fenológico Inteligente da Safra (`/agricola/safras/[id]/fenologia`)](#acompanhamento-fenológico-inteligente-da-safra-agricolasafrasidfenologia)
- [Hierarquia Territorial Flexível e Áreas Produtivas Unificadas (Agrícola + Pecuária)](#hierarquia-territorial-flexível-e-áreas-produtivas-unificadas-agrícola-pecuária)
- [Correção: Erro de Renderização em Custeio Agrícola (`/agricola/custos`)](#correção-erro-de-renderização-em-custeio-agrícola-agricolacustos)
- [Monitoramento Vegetativo NDVI (`/dashboard/agricola/ndvi` e `/agricola/safras/[id]/ndvi`)](#monitoramento-vegetativo-ndvi-dashboardagricolandvi-e-agricolasafrasidndvi)
- [Modelos Fitossanitários Base (Referência Embrapa/UFV) e Trava de Uso Personalizado](#modelos-fitossanitários-base-referência-embrapaufv-e-trava-de-uso-personalizado)
- [Jornada Guiada da Safra, Painel Executivo do Produtor e Consolidação Operacional](#jornada-guiada-da-safra-painel-executivo-do-produtor-e-consolidação-operacional)
- [Eventos de Recebimento de Pedido de Compra (Expedição, Pesagem, Recusa, Parcial e Fechamento Fiscal)](#eventos-de-recebimento-de-pedido-de-compra-expedição-pesagem-recusa-parcial-e-fechamento-fiscal)

### Acompanhamento Fenológico Inteligente da Safra (`/agricola/safras/[id]/fenologia`)
- **Descrição curta:** Reformulação completa da experiência de monitoramento e registro fenológico por talhão na safra, introduzindo painel de KPIs agronômicos, pipeline horizontal de desenvolvimento da cultura (escala BBCH), filtros dinâmicos com busca por texto, ação de registro rápido diretamente nos cards de talhão, alerta visual para talhões desatualizados (> 15 dias), integração real de grupos de talhões e visualização consolidada em `DataTable` com suporte a pesquisa e exportação para PDF e Excel.
- **Fluxo de funcionamento:**
  1. O usuário acessa a safra e clica no atalho **Fenologia** (`/agricola/safras/[id]/fenologia`).
  2. O topo da tela apresenta 4 cards de síntese: Total de Talhões/Área (ha), Talhões Monitorados (% de cobertura), Estágio Predominante da cultura e Talhões que requerem atenção/visita.
  3. A barra de desenvolvimento da cultura exibe visualmente todos os estágios BBCH cadastrados para a cultura em sequência horizontal, indicando a quantidade de talhões em cada fase e permitindo filtrar talhões ao clicar diretamente no estágio.
  4. Na visão em Cards, cada talhão exibe seu estágio atual, data e tempo relativo da última observação, indicador de alerta para talhões sem visita há mais de 15 dias e botão de registro rápido ("+ Registrar") que abre o modal com o talhão já pré-selecionado.
  5. O histórico do talhão foi linearizado em uma linha do tempo vertical à esquerda (eliminando o layout confuso em zigue-zague).
  6. Pela barra de ferramentas, o usuário pode alternar entre a visão de **Cards** e a visão de **Tabela** (`DataTable`), mantendo paridade 1:1 na quantidade de talhões exibidos e filtros sincronizados. Na visão de tabela, o usuário pode visualizar a situação atual de cada talhão (com atalho para registrar e modal de histórico) ou alternar para o histórico completo de observações com exportação para PDF e Excel conforme as diretrizes do sistema.
  7. A aba **Grupos de Talhões** e o registro em lote por grupo agora estão totalmente integrados à API da safra.

### Hierarquia Territorial Flexível e Áreas Produtivas Unificadas (Agrícola + Pecuária)
- **Descrição curta:** Flexibilização da hierarquia territorial (`GLEBA → TALHAO / PIQUETE`) e unificação dos fluxos transversais (custeio, estoque e App Campo) por áreas produtivas (`TIPOS_AREA_PRODUTIVA`) em vez de exigir exclusivamente `TALHAO`.
- **Fluxo de funcionamento:**
  1. Em `core/cadastros/propriedades/models.py`, `GLEBA` aceita diretamente `TALHAO`, `PIQUETE` e `AREA_AMBIENTAL`; `TALHAO` aceita diretamente `SUBTALHAO`, `ZONA_MANEJO`, `PIQUETE` (ILPF) e `AREA_OPERACIONAL` (opcional).
  2. O endpoint `GET /api/v1/cadastros/areas-rurais` aceita `apenas_produtivas=true` (`TALHAO`, `PIQUETE`, `SUBTALHAO`, `ZONA_MANEJO`, `AREA_OPERACIONAL`), utilizado por Estoque (`EstoqueDialogs`), Tarefas/App Campo (`campo/service.py`, `tarefa-drawer.tsx`) e Relatórios Financeiros (`relatorio_service.py`).
  3. A tela `/dashboard/pecuaria/piquetes` foi consolidada como painel de consulta zootécnica, direcionando a manutenção estrutural para `/cadastros/propriedades`.
  4. Na tela de **Georreferenciamento** (`/cadastros/propriedades/talhoes`), todas as áreas produtivas podem ter sua geometria desenhada, editada, limpa em rascunho (`Limpar Desenho`) ou removida permanentemente (`Desmarcar Região`, via `PATCH /api/v1/cadastros/areas-rurais/{area_id}` com `geometria`, `area_hectares`, `centroide_lat` e `centroide_lng` explicitamente zerados como `null`).
  5. **Cadastro de Áreas, Limite Ciente da Hierarquia (ILPF) e Limpeza de Polígono (`/cadastros/propriedades` e `/cadastros/propriedades/[id]`):**
     - *Área obrigatória e indicador para Piquetes:* `PIQUETE`, `SUBTALHAO` e `ZONA_MANEJO` passaram a exigir o campo `Área (ha) *` no formulário de áreas da propriedade (`/cadastros/propriedades/[id]`), acompanhados do card contador de **Piquetes** na aba de Estrutura de Áreas.
     - *Validação de limite ciente da hierarquia (`AreaRuralService._validar_limite_hectares_area`):* áreas produtivas primárias ligadas diretamente à `GLEBA` (`TALHAO`, `PIQUETE`, etc.) somam seus hectares entre si contra a área total da propriedade e o `limite_hectares` do pacote contratado; subdivisões internas/ILPF (como `PIQUETE`, `SUBTALHAO` ou `ZONA_MANEJO` filhos de um `TALHAO`) validam apenas contra a área do próprio `TALHAO` pai, evitando dupla contagem no limite do plano e em `sumario_areas`.
     - *Problema corrigido (Limpar Área Geométrica):* ao clicar em **Limpar desenho** no mapa da Unidade Produtiva ou em **Limpar Desenho** em `/cadastros/propriedades/talhoes`, o botão **Confirmar** / **Salvar** ficava desabilitado e o payload omitia `geometria: null` na edição.
     - *Comportamento esperado:* quando havia polígono prévio, o botão **Confirmar** / **Salvar** permanece habilitado após limpar o desenho, preservando `geometria: null` no payload (`PUT /unidades-produtivas/{id}/cadastro-completo` e `PATCH /cadastros/areas-rurais/{id}`) para remover o polígono salvo e zerar a área geométrica calculada.

### Correção: Erro de Renderização em Custeio Agrícola (`/agricola/custos`)
- **Problema corrigido:** ao acessar `/agricola/custos` sem safras cadastradas, durante a transição inicial da consulta dependente ou em falha da API `/api/v1/custos/safra/{safra_id}`, o componente lia `relatorio.fonte_apuracao` antes de validar a existência de `relatorio`, lançando `TypeError: Cannot read properties of undefined (reading 'fonte_apuracao')`.
- **Comportamento esperado:** a tela protege a renderização do selo de fonte de apuração, aguarda corretamente o carregamento da safra selecionada, exibe estados vazios ou de erro amigáveis quando não há safras ou há falha na consulta, e ordena as categorias de custo sem mutar o cache em memória.

### Monitoramento Vegetativo NDVI (`/dashboard/agricola/ndvi` e `/agricola/safras/[id]/ndvi`)
- **Descrição curta:** Consolidação real do vigor vegetativo por propriedade e área produtiva (`Talhão`, `Piquete`, `Subtalhão`, `Zona de Manejo`), com mapa georreferenciado MapLibre colorido por faixa de NDVI, gráfico de série temporal, alertas automáticos de queda/estresse/nuvem, registro e exclusão manual (`POST /api/v1/ndvi/registro-manual`, `DELETE /api/v1/ndvi/{id}`) e exportação via `DataTable` para PDF/Excel.
- **Fluxo de funcionamento:**
  1. Ao abrir `/dashboard/agricola/ndvi` (ou via menu **Agrícola → Índices de Vegetação (NDVI)**), `NdviDashboardClient` consulta `GET /api/v1/ndvi/resumo` filtrado pela propriedade ativa e período selecionado (30, 90, 180 dias ou completo) juntamente com os polígonos de áreas produtivas em `GET /api/v1/cadastros/areas-rurais?apenas_produtivas=true`.
  2. `NdviMapView` renderiza os polígonos no MapLibre coloridos pelo último índice registrado de cada área; clicar no polígono, em um alerta ou na tabela consolidada foca o respectivo talhão na seção de análise temporal (`NdviTalhao`).
  3. Produtores e agrônomos registram ou removem leituras NDVI calculadas externamente (QGIS, drone ou provedor) no componente `NdviTalhao`, recalculando automaticamente média da propriedade, tendência e alertas.
- **Bugfix focado:**
  * **Problema corrigido:** a tela `/dashboard/agricola/ndvi` exibia dados mockados fixos e botões sem ação; o componente `NdviTalhao` acionava um endpoint mock de sincronização satelital retornando sucesso fictício; e `/agricola/safras/[id]/ndvi` enviava o `id` do vínculo `safra_talhoes` em vez de `area_id` (`cadastros_areas_rurais.id`) ao consultar ou salvar `ImagemNDVI`.
  * **Comportamento esperado:** `/dashboard/agricola/ndvi` opera integralmente com dados reais do PostgreSQL; `/agricola/safras/[id]/ndvi` mapeia `area_id` corretamente via `mapSafraTalhoesParaNdvi`; e `POST /api/v1/ndvi/sincronizar/{talhao_id}` retorna HTTP 501 orientando o registro manual enquanto a integração automática Sentinel-2 não está configurada.

### Modelos Fitossanitários Base (Referência Embrapa/UFV) e Trava de Uso Personalizado
- **Descrição curta:** Biblioteca opcional de 78 modelos-base globais (37 das 38 culturas canônicas de `seed_culturas.py`; apenas `Sisal` fica de fora por ter patossistema oportunista de ferimentos e déficit hídrico) referenciados em literatura pública da Embrapa e UFV (`scripts/initial_load/seed_modelos_fitossanitarios.py`), acompanhada de trava no motor climático para que modelos globais atuem exclusivamente como templates para cópia, nunca como cálculo automático em produção.
- **Fluxo de funcionamento:**
  1. Os modelos globais (`tenant_id IS NULL`) carregam agente causal, fonte institucional, URL de referência (`http://`/`https://` validado no backend e frontend) e observação de triagem dentro de `regras_risco.metadados`, exibidos nos modais de Modelos Fitossanitários (`/dashboard/agricola/clima/inteligencia/modelos` e `/backoffice/clima/modelos`) e preservados nas edições.
  2. O produtor visualiza os modelos padrão do sistema ao habilitar *"Listar itens do sistema"*, copia um modelo-base para o seu tenant e ajusta os limiares com o responsável agronômico antes de utilizá-lo no painel fitossanitário.
- **Bugfix Focado:**
  * **Problema corrigido:** o aviso em `/dashboard/agricola/clima/inteligencia/modelos` informava que somente modelos personalizados entram na inteligência agrícola, mas `ClimaService._calcular_risco_doencas()` consultava e avaliava modelos globais automaticamente mesmo quando o tenant não havia copiado nenhum modelo.
  * **Comportamento esperado:** `_calcular_risco_doencas()` avalia estritamente os modelos do tenant atual (`SEM_MODELO_APLICAVEL` quando o tenant ainda não personalizou regras), garantindo que modelos globais sirvam apenas como referência.
- **Bugfix Focado (RLS de Catálogo Global no Backoffice e Seeds):**
  * **Problema corrigido:** sob `FORCE ROW LEVEL SECURITY`, todas as policies de escrita (`INSERT`, `UPDATE`, `DELETE`) de `modelos_fitossanitarios` e `modelos_zoosanitarios` exigiam `tenant_id = current_tenant_id`, bloqueando também a carga inicial de modelos globais (`tenant_id IS NULL`) e a gestão via Backoffice administrativo.
  * **Comportamento esperado:** a migration `20261119_rls_global_catalog_admin_write` cria policies permissivas nominativas restritas ao owner da tabela e roles dedicadas de catálogo (`df_catalog_admin`, `deepfarms_catalog_admin`) exigindo `tenant_id IS NULL` e ausência de `app.current_tenant_id`, enquanto rotas de Backoffice utilizam `get_catalog_admin_session` (`CATALOG_ADMIN_DATABASE_URL`, fail-closed com HTTP 503 em modo restrito) e tenants comuns permanecem impedidos de escrever registros globais.

### Jornada Guiada da Safra, Painel Executivo do Produtor e Consolidação Operacional
- **Descrição curta:** Reestruturação da experiência operacional da safra para guiar o produtor do início ao fechamento do ciclo agrícola, unindo `/dashboard` executivo, Hub da Safra em 5 Macro-Etapas → Micro-Passos, Simulador Rápido de Resultado/Ponto de Equilíbrio, Wizard de criação em 3 passos (amigável ao pequeno produtor), sidebar por perfil e consolidação de rotas duplicadas.
- **Fluxo de funcionamento:**
  1. Ao acessar `/dashboard`, `ProducerSafraCommand` exibe a safra ativa em 5 Macro-Etapas (`1. Planejar e Orçar` → `2. Plantar e Comprar` → `3. Manejar e Controlar` → `4. Colher e Comercializar` → `5. Fechar e Lucro`), o próximo passo sugerido e os 3 indicadores vitais do negócio (Caixa atual, Custo da safra até agora com termômetro orçado × realizado, e Resultado projetado).
  2. Ao criar uma nova safra (`SafraCreateDialog`), um Wizard curto de 3 passos permite definir áreas e metas (Passo 1), informar estimativa simples em 2 números, usar referência da cultura ou pular sem bloqueio (Passo 2), e abrir diretamente `/agricola/safras/[id]` (Passo 3).
  3. No Hub `/agricola/safras/[id]`, `SafraSaudeProjecao` oferece acompanhamento progressivo de custos, receitas, ponto de equilíbrio e simulador interativo *"Simular e se..."* com drill-down para DRE e Cenários; `SafraMacroJourney` expande cada Macro-Etapa em Micro-Passos com explicação prática (*Por quê* e *O que precisa*), destaque do próximo passo recomendado e pré-vínculo (`?safra_id=`) ao abrir Compras (`/suprimentos/compras`), Despesas (`/dashboard/financeiro/despesas`) e Receitas (`/dashboard/financeiro/receitas`), com `SafraContextBanner` para retorno direto à safra.
  4. Na navegação lateral (`sidebar-config.ts`, `use-visible-navigation.ts`, `app-sidebar.tsx`), perfis `owner`/`admin` visualizam por padrão o **Fluxo Essencial** com botão para expandir **Mais recursos / Técnico** (mantendo busca global completa e visões focadas para perfis especialistas), enquanto rotas legadas sobrepostas em `/dashboard/agricola/*` e `/dashboard/financeiro/romaneios` redirecionam para suas rotas canônicas.


### Eventos de Recebimento de Pedido de Compra (Expedição, Pesagem, Recusa, Parcial e Fechamento Fiscal)
- **Descrição curta:** Fluxo em etapas para recebimento de Pedidos de Compra (`Balança/Portaria → Conferência da Expedição → Fechamento Fiscal/Financeiro`), com trilha auditável (`compras_recebimentos_eventos`), trava condicional de pesagem (`requer_pesagem`), recusa no ato sem movimentação de estoque, encerramento de saldo parcial e ajuste financeiro proporcional em devoluções.
- **Fluxo de funcionamento:**
  1. A Expedição acessa `/suprimentos/recebimentos` (`GET /compras/expedicao/fila`, sem exposição de preços) para conferir entregas físicas, solicitar/vincular pesagem na balança e registrar conferência (`POST /compras/pedidos/{id}/conferir-expedicao`), dando entrada imediata no estoque com status `AGUARDANDO_FECHAMENTO`.
  2. Itens com `requer_pesagem=true` exigem pesagem concluída (`peso_liquido_kg`) antes da confirmação; entregas a maior além da tolerância exigem justificativa (`DIVERGENCIA_QUANTIDADE`).
  3. Recusas totais ou parciais no ato (`POST /compras/pedidos/{id}/recusar-entrega`) registram `RECUSA_ENTREGA` sem gerar estoque nem despesa, mantendo o saldo pendente; Compras pode encerrar saldo remanescente (`POST /compras/pedidos/{id}/encerrar-saldo`).
  4. Compras/Financeiro conclui o fechamento fiscal (`POST /compras/recebimentos/{recebimento_id}/fechar-fiscal`) validando NF e preços reais para gerar a `Despesa`; devoluções concluídas (`concluir_devolucao`) abatem proporcionalmente despesas em aberto e registram crédito quando aplicável.
