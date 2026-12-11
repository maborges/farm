# Videoaulas DeepFarms (`training-video-v1`)

Diretório central para roteiros, prompts do Google Flow, scripts de captura de tela (Playwright) e vídeos renderizados da série de treinamento do DeepFarms.

## Ordem das Aulas

1. **`01-apresentacao-landing-page/`** — Apresentação da plataforma pela Landing Page:
   - Dores do produtor rural e soluções da DeepFarms;
   - Plataforma de balança **Pondaxis** embarcada sem custo adicional;
   - Acesso integral a todos os módulos para qualquer tamanho de produtor via **Hectares Equivalentes (HEq)**;
   - Benefício gratuito **DeepFarms Agro** (`Agro Ferramentas` no menu) e aplicativo mobile/PWA offline;
   - *Regra de roteiro:* ao passar pela seção de **Planos**, informar que os planos serão detalhados no **próximo vídeo**.
2. **`02-como-se-cadastrar-e-planos/`** — `02 - Como se cadastrar e planos` (aba de simulação, Hectares Equivalentes, campos obrigatórios e opcionais, 14 dias grátis sem cartão e suporte comercial).
3. **`03-aprendendo-a-navegar-na-deepfarms/`** — `03 - Aprendendo a navegar na DeepFarms` (UI/UX: Visão do Dia, Sidebar + busca rápida, Topbar, troca de assinante e fazenda, clima, tema claro/escuro, perfil e alternância para Mega Menu).
4. **`04.1-unidades-produtivas/`** — `04.1 - Unidades Produtivas` (tipos de unidade, identificação fiscal, área informada vs. área geométrica, APP/RL ref., localização operacional, múltiplas unidades por safra, Estrutura de Áreas, Resumo Operacional, Mapa operacional e Visão Territorial).
5. **`04.2-georreferenciamento/`** — `04.2 - Georreferenciamento` (estatísticas, lista de talhões, mapa Relevo/Satélite, edição de geometria e impacto em custo/ha, NDVI e EUDR).
6. **`04.3-insumos-e-ativos/`** — `04.3 - Cadastros: Insumos & Ativos` (*Catálogo de Produtos*, *Equipamentos & Frota* e *Tipos de Serviço*).
7. **`04.4-pessoas-e-parceiros/`** — `04.4 - Cadastros: Pessoas & Parceiros` (base única de contatos, PF/PJ, Base Legal LGPD e múltiplos vínculos).
8. **`04.5-tabelas-auxiliares/`** — `04.5 - Cadastros: Tabelas Auxiliares` (*Commodities*, *Marcas*, *Modelos* e *Categorias de Produto*).
9. **`05.1-agricultura-conceito-de-safra/`** — `05.1 - Agricultura: Conceito de Safra` (base nos cadastros anteriores, jornada em 5 etapas e caminho mínimo vs. recursos opcionais).
10. **`05.2-agricultura-planejamento-receitas-e-custeio/`** — `05.2 - Agricultura: Planejamento e Custeio` (*Culturas e Variedades*, *Templates de Operação*, *Receitas de Aplicação*, *Planejamento Operacional*, *Orçamento de Safra* e *Custeio Agrícola*).
11. **`05.3-agricultura-diagnostico/`** — `05.3 - Agricultura: Diagnóstico` (*Análises de Solo*, *Pragas & Doenças*, *Fitossanitário*, *Receituário Agronômico* e *Logística Reversa*).
12. **`05.4-agricultura-monitoramento-e-precisao/`** — `05.4 - Agricultura: Monitoramento e Precisão` (*Fenologia*, *Índices de Vegetação (NDVI)* e *Mapa de Prescrições*).
13. **`05.5-agricultura-execucao/`** — `05.5 - Agricultura: Execução` (*Operações Consolidadas*, *Caderno de Campo* e *Timeline Operacional*).
14. **`05.6-agricultura-producao-e-resultados/`** — `05.6 - Agricultura: Produção e Resultados` (*Romaneios de Colheita*, *Produtos Colhidos*, *Beneficiamento*, *Rentabilidade Agrícola*, *DRE Agrícola* e *Relatórios*).
15. **`05.7-agricultura-passo-a-passo-safra/`** — `05.7 - Na Prática: Criando a Safra e Linha do Tempo` (criação campo a campo de safra real de Café Arábica `2027/28`, seleção de talhões, meta, estimativa e uso da Linha do Tempo da Safra).
16. **`05.8-agricultura-fase1-planejamento/`** — `05.8 - Na Prática (Fase 1): Planejamento` (etapa *Planejar e Orçar*: obrigatório vs. opcional, *Revisar cultivos e áreas*, *Análises de solo*, *Orçamento*, *Planejamento operacional*, *Precisa de atenção* e bloqueio de avanço).
17. **`05.8b-agricultura-rotina-campo-e-os/`** — `05.8b - Na Prática: Rotina Diária, OS e Módulo Campo` (criação/aprovação de tarefas na safra, geração de Ordem de Serviço, cadastro de dispositivos offline/PWA, atribuição ao operador em *Tarefas de Campo* e retorno para baixa FIFO em *Operações da Safra*).
18. **`05.9-agricultura-fase2-preparo-do-solo/`** — `05.9 - Na Prática (Fase 2): Preparo do Solo` (etapa *Plantar e Comprar*: *Solicitar compra para a safra*, geração/envio de OS para o *Módulo Campo*, *Operações de preparo de solo*, *Estoque da safra* e checklist da fase).
19. **`05.10-agricultura-fase3-plantio/`** — `05.10 - Na Prática (Fase 3): Plantio` (continuação na etapa *Plantar e Comprar*: OS no *Módulo Campo*, registro de plantio, consumo de sementes/adubos e avanço para *Desenvolvimento*).
20. **`05.11-agricultura-fase4-desenvolvimento/`** — `05.11 - Na Prática (Fase 4): Desenvolvimento` (etapa *Manejar e Controlar*: *Pulverizações e adubações*, *Despesas da safra*, *Tarefas de campo* integradas ao *Módulo Campo* e checklist).
21. **`05.12-agricultura-fase5-colheita/`** — `05.12 - Na Prática (Fase 5): Colheita` (etapa *Colher e Comercializar*: *Romaneios de colheita* e produtividade real).
22. **`05.13-agricultura-fase6-pos-colheita/`** — `05.13 - Na Prática (Fase 6): Pós-Colheita` (etapa *Colher e Comercializar*: *Beneficiamento* e *Vendas/Receitas*).
23. **`05.14-agricultura-fase7-encerrada/`** — `05.14 - Na Prática (Fase 7): Encerrada` (etapa *Fechar e Lucro*: *Financeiro/DRE*, *Cenários* e encerramento da safra).
24. **`06.1-campo-pwa-operacao-offline/`** — `06.1 - Aplicativo de Campo (PWA Offline)` (pareamento com código de ativação + PIN, tela inicial do operador, execução offline de *Tarefas/OS*, *Agricultura*, *Caderno de Campo* e fila de *Sincronização*).
