# DeepFarms - Plataforma de Gestão Rural Modular

Sistema avançado para gestão de fazendas, focado em produtividade, isolamento de dados (multi-tenancy) e interface de alta performance.

## Leitura Inicial

A ordem oficial de leitura para agentes de IA vive em **`docs/architecture/ai-bootstrap.md`** — não repetida aqui.

Manual operacional da Plataforma Balança: [docs/MANUAL_BALANCA.md](docs/MANUAL_BALANCA.md).
Manual do Usuário da Plataforma (Documentação e Portal Interativo `/manual`): [docs/manual-usuario/README.md](docs/manual-usuario/README.md).

Utilize português (pt-BR) para documentos e interações com o usuário, com acentuação correta e linguagem não técnica nas explicações.

> A fonte oficial do frontend web é `apps/web/`. O backend principal fica em `services/api` e os contratos compartilhados em `packages/`.

Sempre que for necessário apresenta uma informação que a origem seja o ID, a informação que deve ser apresentada deve ser nome ou descrição, nunca do GUID.

## Documentação operacional

- Deploy em produção: [runbook oficial](docs/operations/DEEPFARMS-RUNBOOK-DEPLOY-HOSTINGER.md) e [procedimentos manuais e limpeza da VPS](docs/operations/deploy-producao-manual.md).
- Como executar em desenvolvimento (portas, serviços e workers): [docs/operations/desenvolvimento-local.md](docs/operations/desenvolvimento-local.md).
- Integração Pondaxis: [docs/integracoes/pondaxis.md](docs/integracoes/pondaxis.md).

## Arquitetura do Sistema

Monorepo dividido em:
- **apps/web**: Interface Next.js 16 com shadcn/ui e Zustand.
- **apps/campo**: PWA de campo offline-first, extensão oficial do Caderno de Campo.
- **../balanca-platform/station**: PWA de estação de balança offline-first (pesagem de carga e animais), desacoplado dos demais módulos.
- **services/api**: Backend Python com FastAPI, SQLAlchemy e PostgreSQL.
- **../balanca-platform/service**: Serviço independente de pesagem, estações, operadores,
outbox Observer e conciliação; o DeepFarms fala com ele somente por contrato HTTP.
- **../balanca-platform/contracts**: Contratos próprios da integração da Balança.
- **packages/zod-schemas**: Contratos compartilhados do DeepFarms.

Inventário técnico completo (versões, libs, infra): `docs/architecture/architecture-inventory.md`.

## Módulos Implementados

- Identidade e Multi-Tenancy (auth, RBAC, onboarding, convites)
- Gestão Agrícola e Pecuária (talhões, safras, análise de solo, DRE por safra)
- Templates e Governança de fase de safra
- Alertas e Recomendações financeiras automáticas
- Suprimentos e Compras (reposição automática, cotações, análise de melhor fornecedor)
- Frota (manutenção preventiva, custos operacionais, benchmarks)
- Copiloto Financeiro e IA (simulação, plano de ação, autopilot adaptativo)
- Growth & A/B Testing, Telemetria de UX adaptativa
- Hedge de commodities (Mark-to-Market, exposição física × financeira)
- Vínculo territorial/fundiário (Propriedade ↔ Imóvel Rural)
- Balança (pesagem de carga e animais, offline-first, serviço desacoplado consumido por colheita/compras/vendas/pecuária)
- TARA (adapter HTTP versionado, ordens, pesagens, eventos, webhooks e ativação de estações)

Detalhamento de cada feature, decisões e histórico de implementação: `docs/CHANGELOG.md` (não faz parte da leitura padrão — consulte apenas quando precisar entender por que algo foi construído de determinada forma).

## Features

Cada feature tem *Descrição curta* e *Fluxo de funcionamento* no arquivo do módulo correspondente em `docs/features/`.
Registre novas features no arquivo do módulo e acrescente o título no índice abaixo.

### [DeepFarms Agro (app gratuito, Mercado, Clima e Backoffice Agro)](docs/features/agro-app.md)

- DeepFarms Agro — Correções Críticas de Sessão, Cotas e Preparação de Staging (AGRO-ADMIN-01H1)
- Mercado Público — Inteligência e Estatísticas Agropecuárias Oficiais (IBGE/SIDRA)
- Mercado Público — Preços Públicos Reais de Commodities (DERAL e CONAB)
- Mercado Público — Expansão Controlada do Catálogo de Commodities (DERAL/SEAB-PR)
- Mercado Público — Integração Reativa da Conversão Cambial nos Cards de Commodities
- Mercado Público — Saneamento do Catálogo e Homologação Final de Commodities (DERAL/SEAB-PR)
- Mercado Público — Integridade Criptográfica do Cache Offline e Paridade Binária DERAL
- Identidade Individual Segregada (DeepFarms Agro)
- Cofre BYOK e Proxy Seguro de Cotações (DeepFarms Agro)
- Clima Público — Fundação Técnica do Backend Meteorológico (DeepFarms Agro)
- Clima Público — Catálogo Territorial e Seleção de Localidades (DeepFarms Agro)
- Clima Público — Dashboard Meteorológico e Previsão do Tempo (DeepFarms Agro)
- Clima Público — Arquitetura Multi-Provedor e Preparação OpenWeather One Call 3.0 (DeepFarms Agro)
- Clima Público — Integração Controlada WeatherAPI (Piloto DeepFarms Agro)
- Identidade Global DeepFarms — Integração Definitiva do Agro e Backoffice (AGRO-ADMIN-01B2B)
- Identidade Global Agro — Homologação Final e Persistência Canônica BYOK (AGRO-ADMIN-01B2C)
- Backoffice Agro — Gestão de Produtores, Auditoria e Conversão Comercial (AGRO-ADMIN-01D)
- Backoffice Agro — Fundação de Configurações Dinâmicas, RBAC e Auditoria (AGRO-ADMIN-01E2)
- Backoffice Agro — Provedores Climáticos, Credenciais e Contingência (AGRO-ADMIN-01E3)
- Backoffice Agro — Mercado, PTAX, DERAL e Governança de Fontes Oficiais (AGRO-ADMIN-01E4)
- Backoffice Agro — Hardening de Snapshots DERAL, Publicação Distribuída e Fontes Oficiais (AGRO-ADMIN-01E4A)
- Backoffice Agro — Bibliotecas Globais, Avisos, Feature Flags e Integração Final (AGRO-ADMIN-01E5)
- Backoffice Agro — Dashboard Executivo, Observabilidade e Governança Operacional (AGRO-ADMIN-01F)
- Fontes de Mercado Resilientes, Sync/CSV DERAL e Cotações Regionais
- Padrão UI/UX Mobile-First Unificado dos PWAs (DeepFarms Agro & DeepFarms Campo)
- Coletor Multi-Fonte de Cotações Agropecuárias (Fases 1A e 1B — Multi-UF, PDFs com IA, Parceiros & Backoffice)

### [Agrícola (safras, fenologia, NDVI, custeio e áreas)](docs/features/agricola.md)

- Acompanhamento Fenológico Inteligente da Safra (`/agricola/safras/[id]/fenologia`)
- Hierarquia Territorial Flexível e Áreas Produtivas Unificadas (Agrícola + Pecuária)
- Correção: Erro de Renderização em Custeio Agrícola (`/agricola/custos`)
- Monitoramento Vegetativo NDVI (`/dashboard/agricola/ndvi` e `/agricola/safras/[id]/ndvi`)
- Modelos Fitossanitários Base (Referência Embrapa/UFV) e Trava de Uso Personalizado
- Jornada Guiada da Safra, Painel Executivo do Produtor e Consolidação Operacional
- Eventos de Recebimento de Pedido de Compra (Expedição, Pesagem, Recusa, Parcial e Fechamento Fiscal)

### [Financeiro e Gestão (viabilidade, caixa, CapEx, planos e maturidade)](docs/features/financeiro-gestao.md)

- Painel Café: Qualidade (SCA/ABIC) × Preço × Margem
- Planos de Ação Gerenciais (Indicador → Ação)
- Score Consolidado de Maturidade da Fazenda
- Simulador Comparativo de Viabilidade de Investimentos Agro (VPL, TIR, Payback e TMA)
- Detector de Custo da Decisão Reativa e Vales de Capital de Giro (`/dashboard/financeiro/fluxo-caixa`)
- Governança Financeira CapEx nos Planos de Ação e Maturidade ESG (`/dashboard/planos-acao` e `/dashboard`)
- Preço de Equilíbrio Econômico por TMA (`VPL = 0`) e Sensibilidade Cambial (`/dashboard/financeiro/hedge/exposicao`)

### [Pecuária, PWA Campo e Frota](docs/features/pecuaria-campo-frota.md)

- Pecuária Econômica (Leite e Corte)
- Modelos Zoossanitários Base (Referência Embrapa) e Trava de Uso Personalizado
- Correção: Renderização de /operacional (Painel da Frota) em Produção
- Pecuária — Modo Híbrido de Lotes (Por Lote / Individual), Custo Real da Arroba e Valor de Mercado
- Pecuária — Importação de Planilhas (.xlsx / .csv / .xls) de Lotes, Animais e Pesagens
- Bloco 3: Manejo Coletivo Híbrido no App Campo (Offline-First)
- Atualização Controlada do PWA Campo

### [Plataforma SaaS (landing, planos, acesso, segurança, UI e IA)](docs/features/plataforma-saas.md)

- Seletor de Produtos e Navegação Integrada nas Landing Pages (DeepFarms Gestão & Agro)
- Acesso Assistido e Suporte Operacional a Assinantes (Impersonação de Tenant)
- Política de Preços e Pacotes All-In por Perfil Produtivo, Hectares Equivalentes (HEq), Acessos Simultâneos e Checkout Composto
- Controle de Ativação de Módulos e Extensões (IoT / ERP) nos Pacotes
- Visualização e Ocultação de Senha (PasswordInput) e Harmonização de Diálogos
- Cadastro Manual de Assinantes no Backoffice com Política Comercial All-In
- Correção: Sessões Vencidas Exibidas como Ativas (`/dashboard/settings/sessoes`)
- Blindagem de Isolamento Multi-Tenant e PostgreSQL RLS (Hardening Pré-Deploy)
- UI/UX Adaptativa Multi-Dispositivo e Design System Unificado — Painel Web (`apps/web`), PWA Agro (`apps/agro`) e PWA Campo (`apps/campo`)
- Auto-Provisionamento Resiliente do Perfil Owner no Onboarding
- Mudança de Plano com Cobrança Pro-Rata via Stripe
- Portal de Carteira do Consultor (Multi-Tenant)
- DeepFarmIA Multi-Provider com Failover Automático
- Correção e Padronização: Legibilidade de Alertas em `/agricola/fenologia` e Mensagens Globais (Light/Dark)
- Padronização de Cards e KPIs (Light/Dark Mode)
- Perfil Demonstração (Somente Consulta), CRM Comercial e Prorrogação via Suporte

## Conceitos-Chave: Propriedade, Talhão e Unidade Produtiva


- **Propriedade / Unidade Produtiva**: cadastro mestre da fazenda (nome, tipo, documentos, endereço, áreas, geometria).
- **Área Rural (Talhão / Piquete / Subtalhão)**: divisão física dentro da gleba — base unificada para solo, caderno de campo, pastagens, estoque, custeio e NDVI.
- **Production Unit da safra**: vínculo `cultivo + área + participação` dentro de uma safra específica.
- **Fluxo**: cadastra-se a propriedade em `/cadastros/propriedades` → organiza-se glebas, talhões e/ou piquetes → safras, pecuária, estoque, campo e custeio operam sobre essas áreas produtivas.

Regras completas de fronteira territorial/fundiária: `docs/architecture/agrosaas-domain-map.md`.

## Referência Oficial FIELD-CORE

Arquitetura consolidada do Caderno de Campo (governança, cadeia documental, papel do PWA): `docs/architecture/field-core-final-governance.md`.
