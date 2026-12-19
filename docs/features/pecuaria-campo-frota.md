# Features — Pecuária, PWA Campo e Frota

> Conteúdo movido do `README.md` para reduzir o contexto de leitura padrão.

## Índice

- [Pecuária Econômica (Leite e Corte)](#pecuária-econômica-leite-e-corte)
- [Modelos Zoossanitários Base (Referência Embrapa) e Trava de Uso Personalizado](#modelos-zoossanitários-base-referência-embrapa-e-trava-de-uso-personalizado)
- [Correção: Renderização de /operacional (Painel da Frota) em Produção](#correção-renderização-de-operacional-painel-da-frota-em-produção)
- [Pecuária — Modo Híbrido de Lotes (Por Lote / Individual), Custo Real da Arroba e Valor de Mercado](#pecuária-modo-híbrido-de-lotes-por-lote-individual-custo-real-da-arroba-e-valor-de-mercado)
- [Pecuária — Importação de Planilhas (.xlsx / .csv / .xls) de Lotes, Animais e Pesagens](#pecuária-importação-de-planilhas-xlsx-csv-xls-de-lotes-animais-e-pesagens)
- [Bloco 3: Manejo Coletivo Híbrido no App Campo (Offline-First)](#bloco-3-manejo-coletivo-híbrido-no-app-campo-offline-first)
- [Atualização Controlada do PWA Campo](#atualização-controlada-do-pwa-campo)

### Pecuária Econômica (Leite e Corte)
- **Descrição curta:** Indicadores econômicos e zootécnicos reais para pecuária leiteira (`L/vaca/dia`, `R$/L` e margem por litro) e pecuária de corte (`UA/ha`, `@/ha` e custo total por arroba).
- **Fluxo de funcionamento:**
  1. Em `PecuariaAdvancedService.resumo_leite` (`GET /api/v1/pecuaria/leite/dashboard`), o backend cruza `ProducaoLeite`, plantel de vacas leiteiras ativas (`VACA_LEITE`) e custos alocados/lançamentos (`PECUARIA_LEITE`), exibindo `producao_media_por_vaca_dia`, `custo_por_litro`, `preco_medio_litro` e `margem_por_litro` em `/dashboard/pecuaria/leite`.
  2. Em `LoteIndicadoresService` e `PecuariaDashboardResumoService` (`GET /api/v1/pecuaria/dashboard/resumo`), o backend calcula `lotacao_ua_ha`, `arrobas_por_hectare`, `custo_nutricao_total` e `custo_total_por_arroba` com base na área dos piquetes (`AreaRural`) e custos vinculados, exibidos nos cards econômicos de `/dashboard/pecuaria`.

### Modelos Zoossanitários Base (Referência Embrapa) e Trava de Uso Personalizado
- **Descrição curta:** Biblioteca opcional de 10 modelos-base globais de estresse térmico (ITH clássico) cobrindo todas as espécies pecuárias canônicas (`Bovino de Leite`, `Bovino de Corte`, `Ovino`, `Caprino`, `Equino`, `Suíno`, `Aves de Corte`, `Aves de Postura`, `Bubalino` e `Asinino`) referenciados em publicações técnicas da Embrapa (`scripts/initial_load/seed_modelos_zoosanitarios.py`), acompanhada de trava no motor climático pecuário para que modelos globais atuem exclusivamente como referência para cópia.
- **Fluxo de funcionamento:**
  1. Os modelos globais (`tenant_id IS NULL`) armazenam limiares validados (`0 < nivel_medio < nivel_alto < nivel_critico <= 100`), fonte institucional, URL `https://` validada e observação de triagem dentro de `regras_risco` e `regras_risco.metadados`, exibidos nos modais de `/dashboard/pecuaria/clima/inteligencia/modelos` e preservados durante edições do produtor.
  2. O produtor visualiza os modelos padrão do sistema ao habilitar *"Listar itens do sistema"*, copia explicitamente o modelo desejado para o seu tenant e ajusta os limiares com o responsável técnico antes de utilizá-lo na Inteligência Pecuária.
- **Bugfix Focado:**
  * **Problema corrigido:** `InteligenciaPecuariaService.analisar_estresse_termico()` chamava `get_or_copy_model()`, copiando e avaliando modelos globais automaticamente sem autorização do tenant; `ModeloZoosanitarioService.copy_global_to_tenant()` executava `commit=False` descartando a cópia persistida ao final da requisição; e `get_all_models()` não deduplicava espécies já personalizadas sobre os modelos globais.
  * **Comportamento esperado:** `analisar_estresse_termico()` consulta exclusivamente `get_tenant_model()` e retorna `None` quando o tenant ainda não habilitou modelo para a espécie; `copy_global_to_tenant()` valida regras, faz upsert com `deepcopy`, comita e atualiza o registro retornado; e `get_all_models()` deduplica por `(especie, tipo_risco)` priorizando personalizações do tenant.

### Correção: Renderização de /operacional (Painel da Frota) em Produção
- **Problema corrigido:** a rota `/operacional` (`apps/web/src/app/(dashboard)/operacional/page.tsx`) era um Server Component passando referências de componentes de ícone (`lucide-react`) em `actions` diretamente para o Client Component `QuickActionGrid`, causando erro de serialização RSC em produção (`Functions cannot be passed directly to Client Components`).
- **Comportamento esperado:** `apps/web/src/app/(dashboard)/operacional/page.tsx` delega a renderização ao Client Component `OperacionalDashboardClient` (`apps/web/src/components/operacional/operacional-dashboard-client.tsx`), eliminando o erro de fronteira Server → Client e carregando o Painel Operacional & Frota normalmente.

### Pecuária — Modo Híbrido de Lotes (Por Lote / Individual), Custo Real da Arroba e Valor de Mercado
- **Descrição curta:** Suporte híbrido para gestão de lotes pecuários no modo coletivo (`POR_LOTE`, sem obrigatoriedade de brinco individual) ou individual (`INDIVIDUAL`), acompanhado da consolidação completa de custos (aquisição, sanidade, nutrição e outros), cálculo de arrobas produzidas, break-even (R$/@) e estimativa de valor de mercado com base na cotação de boi gordo (`public_mercado` ou cotação personalizada no lote).
- **Fluxo de funcionamento:**
  1. Na criação ou edição de lotes (`/dashboard/pecuaria/lotes`), o produtor escolhe o modo de gestão, piquete, rendimento de carcaça (padrão 50%), peso inicial médio, valor de aquisição e cotação manual opcional.
  2. Manejos coletivos (`NASCIMENTO`, `COMPRA`, `MORTE`, `VENDA`, `ABATE`, `PESAGEM`) em lotes `POR_LOTE` atualizam automaticamente o saldo de cabeças, valor de aquisição e peso médio, calculando GMD coletivo e arrobas produzidas.
  3. O painel executivo (`/dashboard/pecuaria`) e o drawer de indicadores de lote consolidam cabeças, UA real (`peso_total / 450`), lotação, custos operacionais, break-even e margem bruta estimada.
- **Bugfix Focado:**
  * **Problema corrigido:** o cálculo de custo por arroba nos serviços de lote e dashboard multiplicava por 15 sobre o peso vivo (subestimando pela metade em carcaça 50%), o dashboard executivo considerava apenas custos sanitários e o painel web exibia totais de cabeças/UA divergentes entre `LoteAnimal` e `pec_animais`.
  * **Comportamento esperado:** ambos os serviços utilizam `arroba_utils` (`peso_vivo * rendimento_carcaca_pct / 100 / 15`), somam sanidade, nutrição e outros custos sobre rebanho híbrido e alimentam integralmente os cartões do `/dashboard/pecuaria`.

### Pecuária — Importação de Planilhas (.xlsx / .csv / .xls) de Lotes, Animais e Pesagens
- **Descrição curta:** Fluxo em wizard para carga em lote de lotes pecuários, animais individuais e pesagens (individuais ou coletivas) com pré-visualização dry-run, remapeamento de colunas, templates baixáveis (`.xlsx`/`.csv`) e blindagem contra ataques em arquivos de planilha.
- **Fluxo de funcionamento:**
  1. Em `/dashboard/pecuaria/importar` (com atalhos em Lotes, Meus Animais e Painel Pecuária), o produtor escolhe o tipo de carga (`LOTES`, `ANIMAIS` ou `PESAGENS`), baixa o modelo `.xlsx` ou `.csv` preenchido e envia sua planilha (até 5 MB e 5.000 linhas).
  2. A etapa de pré-visualização (`/api/v1/pecuaria/importacoes/preview`) analisa os dados em memória sem gravar no banco, sugere mapeamento automático de sinônimos pt-BR, classifica cada linha (`CRIAR`, `ATUALIZAR`, `IGNORAR`, `ERRO`) e permite remapeamento manual ou exportação de erros em CSV sanitizado.
  3. Na confirmação (`/api/v1/pecuaria/importacoes/executar`), os registros são persistidos em transação única por fazenda, criando lotes individuais automaticamente (quando habilitado), materializando contagem/peso médio de lotes e atualizando histórico de pesagens para GMD, com proteção contra XXE/DTD, Zip Slip, Zip Bomb e CSV Formula Injection.

### Bloco 3: Manejo Coletivo Híbrido no App Campo (Offline-First)
- **Descrição curta:** Execução offline no aplicativo de campo (`apps/campo`) de manejos coletivos e híbridos (`PESAGEM`, `VACINACAO`, `MORTE_REGISTRO`, `NASCIMENTO_LOTE`, `MOVIMENTACAO_LOTE` e `MEDICACAO_ANIMAL`) com sincronização em idempotência com o backend (`api`) e telas web padronizadas (`apps/web`).
- **Fluxo de funcionamento:**
  1. O sync pull (`GET /api/v1/campo/sync/pull`) entrega os lotes com `modo_gestao` (`POR_LOTE` ou `INDIVIDUAL`), `peso_medio_kg` e `area_id` para cache offline no IndexedDB/Dexie.
  2. No PWA de campo (`/pecuaria`), Pesagem e Vacinação adaptam o fluxo para lotes coletivos (por quantidade de cabeças e peso médio/total) ou individuais, e os fluxos de Movimentação entre Pastos/Áreas, Medicação/Ocorrência Clínica, Nascimento em Lote e Morte/Baixa gravam tarefas locais para operação offline.
  3. Ao sincronizar (`POST /api/v1/campo/sync`), o backend processa cada tarefa de forma idempotente (`ManejoCampoColetivoService`), atualiza saldo de estoque, lotação do lote e custo unitário para indicadores econômicos, com acompanhamento nas interfaces web de `/dashboard/pecuaria/manejo` e `/dashboard/pecuaria/sync-campo`.

### Atualização Controlada do PWA Campo
- **Descrição curta:** Ciclo de vida controlado de Service Worker (`skipWaiting: false` com `SKIP_WAITING` sob demanda e cabeçalhos `no-cache` para `/sw.js`, `/workbox-*` e `/manifest.json`) com detecção automática de nova versão e botão manual em `/sync` sem perder registros offline do IndexedDB.
- **Fluxo de funcionamento:**
  1. Ao retomar o aplicativo (`visibilitychange`), reconectar à internet (`online`) ou verificar manualmente em `/sync`, o cliente consulta o servidor por atualizações do Service Worker.
  2. Quando há nova build aguardando ativação, o banner **"Nova versão disponível — Atualizar"** aparece nas telas de PIN e operação mantendo o banco local Dexie/IndexedDB intacto.
  3. Ao tocar em **"Atualizar"**, o cliente envia `{ type: "SKIP_WAITING" }` ao Service Worker aguardando e recarrega a interface apenas quando a nova versão assume o controle.

## Configuração de Pesagem por Direção, Momentos de Captura e Carga Fracionada
- **Descrição curta:** Separação entre *como o item é pesado* (Configuração de Pesagem única para Produto/Commodity com sujeito padrão e tipo de pesagem por direção Entrada/Saída/Interna, fallback `UNICA`) e *quais campos extras perguntar* (Grupos de Captura com Momentos `ABERTURA`, `INTERMEDIARIA`, `FECHAMENTO` e filtro de direções).
- **Fluxo de funcionamento:** Ao solicitar pesagem em um pedido de compra, o modal lista todos os itens com saldo pendente em `kg`, pré-marca os pesáveis e permite exceções, múltiplas frações por item e ajuste de sujeito/tipo. Cada item/fração gera 1 ordem autossuficiente no Pondaxis, e o retorno acumula os pesos líquidos por `ordem_pesagem_id` preservando `dados_captura` por viagem.
