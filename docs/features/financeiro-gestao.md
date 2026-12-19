# Features — Financeiro e Gestão (viabilidade, caixa, CapEx, planos e maturidade)

> Conteúdo movido do `README.md` para reduzir o contexto de leitura padrão.

## Índice

- [Painel Café: Qualidade (SCA/ABIC) × Preço × Margem](#painel-café-qualidade-scaabic-preço-margem)
- [Planos de Ação Gerenciais (Indicador → Ação)](#planos-de-ação-gerenciais-indicador-ação)
- [Score Consolidado de Maturidade da Fazenda](#score-consolidado-de-maturidade-da-fazenda)
- [Simulador Comparativo de Viabilidade de Investimentos Agro (VPL, TIR, Payback e TMA)](#simulador-comparativo-de-viabilidade-de-investimentos-agro-vpl-tir-payback-e-tma)
- [Detector de Custo da Decisão Reativa e Vales de Capital de Giro (`/dashboard/financeiro/fluxo-caixa`)](#detector-de-custo-da-decisão-reativa-e-vales-de-capital-de-giro-dashboardfinanceirofluxo-caixa)
- [Governança Financeira CapEx nos Planos de Ação e Maturidade ESG (`/dashboard/planos-acao` e `/dashboard`)](#governança-financeira-capex-nos-planos-de-ação-e-maturidade-esg-dashboardplanos-acao-e-dashboard)
- [Preço de Equilíbrio Econômico por TMA (`VPL = 0`) e Sensibilidade Cambial (`/dashboard/financeiro/hedge/exposicao`)](#preço-de-equilíbrio-econômico-por-tma-vpl-0-e-sensibilidade-cambial-dashboardfinanceirohedgeexposicao)

### Painel Café: Qualidade (SCA/ABIC) × Preço × Margem
- **Descrição curta:** Correlação entre classificação de qualidade do lote de café (pontuação SCA e bebida), custo de produção por saca da safra, preço de venda comercializado e margem financeira, destacando o prêmio de qualidade obtido por cafés especiais (`SCA ≥ 80`).
- **Fluxo de funcionamento:**
  1. O endpoint `GET /api/v1/beneficiamento/qualidade-margem?safra_id=<uuid>` (módulo `A5_COLHEITA`, liberado em todos os pacotes All-In por tamanho de propriedade) consolida os lotes da safra, rateia o custo total da safra pelas sacas beneficiadas e cruza com os preços de venda registrados em `ComercializacaoCommodity` vinculados ao lote (`dados_extras["lote_beneficiamento_id"]`).
  2. O serviço calcula margem por saca (`R$/sc` e `%`), agrupa os indicadores por tipo de bebida e computa o prêmio percentual de preço dos lotes especiais (`SCA ≥ 80`) em relação aos lotes convencionais.
  3. Na interface `/agricola/safras/[id]/beneficiamento`, o componente `BeneficiamentoCafe` exibe os 4 cards-resumo (`Custo Médio / Saca`, `Preço Médio Especial`, `Preço Médio Convencional`, `Prêmio Qualidade`), chips agrupados por bebida e a tabela comparativa lote a lote.

### Planos de Ação Gerenciais (Indicador → Ação)
- **Descrição curta:** Conversão de prioridades e gargalos operacionais/econômicos em planos de ação persistidos, com responsável, meta, prazo e acompanhamento de status (`ABERTO`, `EM_ANDAMENTO`, `ATRASADO`, `CONCLUIDO`).
- **Fluxo de funcionamento:**
  1. Os endpoints `GET/POST/PATCH/DELETE /api/v1/planos-acao` (`PlanoAcaoService`) persistem ações na tabela `planos_acao_gerenciais` com isolamento estrito por `tenant_id`, derivação automática de atraso quando o prazo expira e registro de `concluido_em` + `resultado_obtido`.
  2. Em `/dashboard/agricola/prioridades`, cada card possui o botão **"Gerar Plano de Ação"**; a gestão completa fica centralizada em `/dashboard/planos-acao`.

### Score Consolidado de Maturidade da Fazenda
- **Descrição curta:** Nota executiva determinística de 0 a 100 em 4 pilares (*Operacional*, *Agronômico/Zootécnico*, *Econômico* e *Financeiro*) com histórico mensal e recomendações diretas.
- **Fluxo de funcionamento:**
  1. O endpoint `GET /api/v1/dashboard/maturidade` (`MaturidadeService.calcular_e_registrar`) calcula as notas dos 4 pilares a partir dos registros reais do tenant (funcionando com dados parciais agrícolas, pecuários ou mistos), persiste o snapshot mensal em `maturidade_snapshots` e calcula a tendência em relação ao mês anterior.
  2. No painel executivo `/dashboard`, o card `DashboardMaturidadeCard` exibe a nota geral, barras por pilar e links diretos para os módulos que puxam a nota para baixo.

### Simulador Comparativo de Viabilidade de Investimentos Agro (VPL, TIR, Payback e TMA)
- **Descrição curta:** Analisador financeiro de CapEx integrado ao módulo Financeiro (`④ Gestão Financeira` → `/dashboard/financeiro/viabilidade`), com composição da **TMA** (capital próprio + Plano Safra + risco agro), cálculo de **Payback Simples/Descontado**, **VPL**, **TIR**, **TIRM** (para fluxos não convencionais), comparativo lado a lado de projetos e exportação PDF/Excel.
- **Fluxo de funcionamento:**
  1. O usuário acessa **Viabilidade (VPL/TIR)** na seção `④ Gestão Financeira` (`/dashboard/financeiro/viabilidade`), onde pode compor e aplicar a **TMA** ponderando participação e custo do capital próprio vs. financiamento rural + prêmio de risco (`POST /api/v1/financeiro/viabilidade/calcular-tma`).
  2. O portfólio permite carregar templates prontos do agro (*Pivô Central*, *Expansão de Silo*, *Pulverizador Autopropelido*, *Abertura de Área*) via `GET /api/v1/financeiro/viabilidade/templates` ou personalizar investimento inicial, prazo máximo aceitável, valor residual e fluxos anuais.
  3. Ao clicar em **Simular Comparativo** (`POST /api/v1/financeiro/viabilidade/simular`), `ViabilidadeFinanceiraService` calcula VPL, TIR, TIRM, Índice de Lucratividade, Payback Simples e Payback Descontado, sinalizando fluxos não convencionais (múltiplas inversões de sinal) e recomendando o projeto com maior VPL positivo.
  4. A interface exibe o resumo executivo, gráfico comparativo de VPL, curva de recuperação do capital e tabelas `DataTable` com busca e exportação para PDF e Excel.

### Detector de Custo da Decisão Reativa e Vales de Capital de Giro (`/dashboard/financeiro/fluxo-caixa`)
- **Descrição curta:** Evolução do Fluxo de Caixa mensal para antecipar meses com saldo acumulado projetado negativo ("Vales de Caixa") e quantificar o custo financeiro de recorrer a crédito emergencial caro em vez de planejar o capital de giro via Plano Safra.
- **Fluxo de funcionamento:**
  1. O endpoint `GET /api/v1/relatorios/fluxo-caixa` (`RelatorioService.fluxo_caixa` + `ViabilidadeFinanceiraService.analisar_decisao_reativa_fluxo`) aceita `saldo_inicial`, `taxa_credito_planejado_aa` (padrão `8,5%`) e `taxa_credito_reativo_aa` (padrão `24,0%`), calculando mês a mês `saldo_projetado`, `saldo_acumulado_projetado` e a flag `em_vale_caixa`.
  2. Quando há déficit projetado (`saldo_acumulado_projetado < 0`), o retorno inclui `analise_decisao_reativa` com o valor do pior vale, meses em déficit, antecedência até o primeiro vale, nível de risco (`SAUDAVEL`, `ALERTA` ou `CRITICO`) e economia obtida ao antecipar o crédito planejado (`custo_decisao_reativa`).
  3. Em `/dashboard/financeiro/fluxo-caixa`, o usuário visualiza um horizonte padrão de 6 meses (alternável para Mês Atual ou 12 Meses), ajusta saldo inicial e taxas de crédito em tempo real, acompanha a curva de caixa em gráfico e exporta o detalhamento mensal via `DataTable` em PDF ou Excel.

### Governança Financeira CapEx nos Planos de Ação e Maturidade ESG (`/dashboard/planos-acao` e `/dashboard`)
- **Descrição curta:** Integração do motor de viabilidade (`VPL`, `TIR`, `Payback Descontado`) aos Planos de Ação Gerenciais e ao pilar Financeiro ("G" de Governança ESG) do Score Consolidado de Maturidade.
- **Fluxo de funcionamento:**
  1. Ao cadastrar ou editar um plano em `/dashboard/planos-acao`, o usuário pode informar investimento estimado, retorno anual, horizonte, TMA e payback máximo (`PlanoAcaoCreate`/`PlanoAcaoUpdate`); `PlanoAcaoService` retorna automaticamente o resumo `viabilidade` (`vpl`, `tir_aa`, `payback_descontado_anos`, `veredito_final`).
  2. No cálculo do Score de Maturidade (`GET /api/v1/dashboard/maturidade`), `MaturidadeService._avaliar_governanca_capex` avalia a carteira CapEx do tenant, exibe o status `governanca_financeira` (`SEM_CAPEX`, `SOLIDA` ou `ATENCAO`) em `DashboardMaturidadeCard` e ajusta a nota do pilar Financeiro quando há aportes avaliados (`+15` para carteira viável ou `-15` para projetos inviáveis em aberto).

### Preço de Equilíbrio Econômico por TMA (`VPL = 0`) e Sensibilidade Cambial (`/dashboard/financeiro/hedge/exposicao`)
- **Descrição curta:** Calculadora de preço mínimo por saca remunerando o custo de oportunidade (`TMA`) versus equilíbrio contábil, com simulação de sensibilidade cambial e recomendação comercial de trava em Hedge.
- **Fluxo de funcionamento:**
  1. O endpoint `POST /api/v1/financeiro/viabilidade/preco-equilibrio-tma` (`ViabilidadeFinanceiraService.calcular_preco_equilibrio_tma`) capitaliza o custo total da safra pela TMA no ciclo produtivo, calcula `preco_equilibrio_contabil_sc`, `preco_equilibrio_tma_sc`, `vpl_safra_atual` e gera cenários cambiais (`Dólar -10%`, `Base`, `Dólar +10%`) com ação recomendada (`TRAVAR_MARGEM`, `ATENCAO_TMA` ou `DEFESA_CAIXA`).
  2. O componente reutilizável `PrecoEquilibrioTmaCard` integra o cálculo diretamente em **Exposição Física × Financeira (Hedge)** e na tela de **Viabilidade (VPL/TIR)**.
