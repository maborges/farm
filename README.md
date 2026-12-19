# DeepFarms — Plataforma de Gestão Rural Modular

Sistema de gestão de fazendas focado em produtividade, isolamento de dados (multi-tenancy) e interface de alta performance.

## Mapa Rápido de Leitura

Use esta tabela para ir direto ao documento certo sem ler arquivos desnecessários.

| Precisa de... | Documento |
|---|---|
| Ordem oficial de leitura para agentes de IA | [docs/architecture/ai-bootstrap.md](docs/architecture/ai-bootstrap.md) |
| Inventário técnico (versões, libs, infra) | [docs/architecture/architecture-inventory.md](docs/architecture/architecture-inventory.md) |
| Regras de domínio (Propriedade ↔ Imóvel Rural) | [docs/architecture/agrosaas-domain-map.md](docs/architecture/agrosaas-domain-map.md) |
| Arquitetura do Caderno de Campo (`FIELD-CORE`) | [docs/architecture/field-core-final-governance.md](docs/architecture/field-core-final-governance.md) |
| Executar localmente (portas, serviços, workers) | [docs/operations/desenvolvimento-local.md](docs/operations/desenvolvimento-local.md) |
| Deploy em produção (runbook oficial) | [docs/operations/DEEPFARMS-RUNBOOK-DEPLOY-HOSTINGER.md](docs/operations/DEEPFARMS-RUNBOOK-DEPLOY-HOSTINGER.md) |
| Deploy manual e limpeza da VPS | [docs/operations/deploy-producao-manual.md](docs/operations/deploy-producao-manual.md) |
| Integração Pondaxis | [docs/integracoes/pondaxis.md](docs/integracoes/pondaxis.md) |
| Manual operacional da Plataforma Balança | [docs/MANUAL_BALANCA.md](docs/MANUAL_BALANCA.md) |
| Manual do Usuário (portal `/manual`) | [docs/manual-usuario/README.md](docs/manual-usuario/README.md) |

## Diretrizes Rápidas

- **Idioma:** português (pt-BR) com acentuação correta e linguagem não técnica nas explicações.
- **Fontes oficiais:** frontend web em `apps/web/`, backend principal em `services/api`, contratos compartilhados em `packages/`.
- **Exibição de IDs:** sempre que uma informação vier de um ID/GUID, exiba o **nome** ou **descrição**, nunca o GUID.

## Arquitetura do Sistema

Monorepo dividido em:

- **`apps/web`**: Interface Next.js 16 com shadcn/ui e Zustand.
- **`apps/campo`**: PWA de campo offline-first, extensão oficial do Caderno de Campo.
- **`../balanca-platform/station`**: PWA de estação de balança offline-first (pesagem de carga e animais), desacoplado dos demais módulos.
- **`services/api`**: Backend Python com FastAPI, SQLAlchemy e PostgreSQL.
- **`../balanca-platform/service`**: Serviço independente de pesagem, estações, operadores, outbox Observer e conciliação; o DeepFarms fala com ele somente por contrato HTTP.
- **`../balanca-platform/contracts`**: Contratos próprios da integração da Balança.
- **`packages/zod-schemas`**: Contratos compartilhados do DeepFarms.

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

## Conceitos-Chave: Propriedade, Talhão e Unidade Produtiva

- **Propriedade / Unidade Produtiva:** cadastro mestre da fazenda (nome, tipo, documentos, endereço, áreas, geometria).
- **Área Rural (Talhão / Piquete / Subtalhão):** divisão física dentro da gleba — base unificada para solo, caderno de campo, pastagens, estoque, custeio e NDVI.
- **Production Unit da safra:** vínculo `cultivo + área + participação` dentro de uma safra específica.
- **Fluxo:** cadastra-se a propriedade em `/cadastros/propriedades` → organiza-se glebas, talhões e/ou piquetes → safras, pecuária, estoque, campo e custeio operam sobre essas áreas produtivas.

Regras completas: [docs/architecture/agrosaas-domain-map.md](docs/architecture/agrosaas-domain-map.md) · Caderno de Campo: [docs/architecture/field-core-final-governance.md](docs/architecture/field-core-final-governance.md).

## Features

Cada arquivo em `docs/features/` possui um **`## Índice`** no topo para navegação direta, além de *Descrição curta* e *Fluxo de funcionamento* por feature. Registre novas features no arquivo do módulo e acrescente apenas o título abaixo.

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
