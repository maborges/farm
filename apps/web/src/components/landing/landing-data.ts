export interface PainPointItem {
  title: string;
  description: string;
}

export interface IntegrationStageItem {
  step: string;
  title: string;
  description: string;
}

export interface IntegrationGuaranteeItem {
  title: string;
  description: string;
}

export interface ComplianceItem {
  code: string;
  title: string;
  description: string;
}

export interface EngineeringPillarItem {
  title: string;
  description: string;
}

export interface TestimonialItem {
  quote: string;
  author: string;
  role: string;
  region: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface PricingRuleItem {
  title: string;
  description: string;
}

export const painPoints: PainPointItem[] = [
  {
    title: "Planilhas desconectadas",
    description:
      "Campo, compras e financeiro seguem fluxos paralelos que exigem retrabalho diário para fechar o mês.",
  },
  {
    title: "Risco de embargo na exportação",
    description:
      "Sem polígonos GeoJSON vinculados ao lote, sua carga corre risco de retenção por falta de comprovação EUDR.",
  },
  {
    title: "Fichas de EPI em papel",
    description:
      "Auditorias trabalhistas e Fairtrade exigem comprovação real. Fichas físicas somem, rasgam e geram passivos.",
  },
  {
    title: "Custo por hectare no escuro",
    description:
      "Sem origem operacional conectada ao estoque, margem e custo real viram estimativa em vez de gestão.",
  },
];

export const integrationFlow: IntegrationStageItem[] = [
  {
    step: "1",
    title: "Planejamento",
    description:
      "A atividade nasce com o insumo e a dose previstos para cada talhão dentro da safra ativa.",
  },
  {
    step: "2",
    title: "Separação de estoque",
    description:
      "Ao confirmar a Ordem de Serviço, o almoxarifado recebe automaticamente a lista de separação.",
  },
  {
    step: "3",
    title: "Compras e reposição",
    description:
      "Cotações, pedidos e recebimentos repõem o estoque antes que o insumo falte no campo.",
  },
  {
    step: "4",
    title: "Requisição assinada",
    description:
      "O operador confere o volume retirado e assina no celular. O estoque só baixa na entrega real.",
  },
  {
    step: "5",
    title: "Devolução de sobra",
    description:
      "Insumos não utilizados e ferramentas retornam ao almoxarifado com registro auditável.",
  },
];

export const integrationGuarantees: IntegrationGuaranteeItem[] = [
  {
    title: "Zero dupla baixa",
    description:
      "O insumo só sai do saldo quando conferido fisicamente, evitando duplicidade pela mesma ordem.",
  },
  {
    title: "Rastreabilidade ponta a ponta",
    description:
      "Cada saco ou litro retirado mantém responsável, data, máquina e talhão de destino vinculados.",
  },
  {
    title: "Menos perda silenciosa",
    description:
      "Sobras de aplicação retornam ao estoque com histórico completo, protegendo o custo da safra.",
  },
];

export const complianceItems: ComplianceItem[] = [
  {
    code: "EUDR",
    title: "Desmatamento zero comprovado",
    description:
      "Polígonos GeoJSON dos talhões cruzados com monitoramento satelital para atender às exigências de exportação europeia.",
  },
  {
    code: "Fairtrade",
    title: "Assinatura digital de EPI no campo",
    description:
      "Coleta de assinaturas válidas em tela touch pelo celular, mesmo sem sinal de internet, eliminando fichas de papel.",
  },
  {
    code: "LGPD",
    title: "Isolamento rigoroso por produtor",
    description:
      "Segregação em banco de dados com Row Level Security e controle granular para proprietário, agrônomo, gerente e operador.",
  },
  {
    code: "SHA-256",
    title: "Passaporte criptográfico por lote",
    description:
      "Hash encadeado em cada movimentação crítica, gerando comprovação auditável acessível via QR Code.",
  },
];

export const engineeringPillars: EngineeringPillarItem[] = [
  {
    title: "Implantação assistida por cultura",
    description:
      "Configuração guiada com validações obrigatórias para soja, milho, café, algodão e pecuária antes do Go-Live.",
  },
  {
    title: "Integração nativa com ERP",
    description:
      "Sincronização bidirecional e assíncrona com Sankhya e ERPs corporativos, mantendo cadastros e insumos alinhados.",
  },
  {
    title: "Operação offline-first no campo",
    description:
      "O PWA de Campo registra ordens, fotos, assinaturas e pesagens sem internet e sincroniza assim que a conexão volta.",
  },
  {
    title: "Alta disponibilidade e séries temporais",
    description:
      "Infraestrutura clusterizada e TimescaleDB para processar milhões de eventos de rebanho, GMD e telemetria sem lentidão.",
  },
];

export const testimonials: TestimonialItem[] = [
  {
    quote:
      "Antes do DeepFarms, eu gastava três dias por mês fechando planilhas. Hoje o DRE da safra atualiza em tempo real e o copiloto avisa quando a margem começa a cair.",
    author: "Carlos Mendonça",
    role: "Produtor de Soja e Milho",
    region: "Mato Grosso",
  },
  {
    quote:
      "A conformidade EUDR era um gargalo para nossos embarques. Com os polígonos GeoJSON e o passaporte SHA-256, fechamos a venda externa sem atraso.",
    author: "Fernanda Oliveira",
    role: "Gestora de Exportação",
    region: "Sul de Minas",
  },
  {
    quote:
      "O módulo de frota mostrou que duas máquinas custavam 40% mais por hora trabalhada. Com a manutenção preventiva integrada, reduzimos paradas em 60%.",
    author: "Ricardo Borges",
    role: "Gerente de Operações",
    region: "Goiás",
  },
  {
    quote:
      "A captura de assinaturas offline resolveu o passivo das fichas de EPI. Na última auditoria Fairtrade, passamos sem nenhuma não conformidade.",
    author: "Ana Beatriz Lima",
    role: "Coordenadora de Qualidade",
    region: "Bahia",
  },
];

export const pricingRules: PricingRuleItem[] = [
  {
    title: "Todos os módulos liberados",
    description:
      "Do pacote Familiar ao Grupo, todos os assinantes recebem acesso integral a toda a plataforma, sem cobrança por módulo bloqueado.",
  },
  {
    title: "Hectares Equivalentes (HEq)",
    description:
      "Medimos apenas a área produtiva real (lavoura e pecuária), isentando APP e Reserva Legal e sem cobrar em dobro por safra + safrinha. Preço justo do pequeno ao grande produtor.",
  },
  {
    title: "App Campo sem custo por usuário",
    description:
      "Cadastre toda a equipe de campo sem limites. A assinatura considera apenas acessos simultâneos no painel web.",
  },
  {
    title: "Duplo desconto no plano anual",
    description:
      "Na contratação anual você garante 2 meses grátis no pacote base e 20% de desconto nas licenças extras simultâneas.",
  },
];

export const faqItems: FaqItem[] = [
  {
    question: "Posso testar a plataforma grátis?",
    answer:
      "Sim. Os planos publicados podem oferecer período de teste conforme a configuração comercial vigente. Você pode simular o valor pela sua área e começar sem compromisso.",
  },
  {
    question: "Como funciona o isolamento de dados por produtor?",
    answer:
      "Cada produtor possui dados isolados matematicamente via Row Level Security. Um mesmo gestor pode alternar entre múltiplas propriedades com controle granular de permissões.",
  },
  {
    question: "O aplicativo de campo funciona sem internet?",
    answer:
      "Sim. O PWA de Campo foi construído para operar offline-first. Sua equipe aponta operações, registra evidências e coleta assinaturas sem sinal, com sincronização automática posterior.",
  },
  {
    question: "Como o DeepFarms atende à conformidade EUDR?",
    answer:
      "A plataforma armazena os polígonos GeoJSON dos talhões, cruza dados satelitais e gera passaportes criptográficos SHA-256 vinculando cada lote à sua origem livre de desmatamento.",
  },
  {
    question: "Consigo migrar meus dados de planilhas ou ERP?",
    answer:
      "Sim. Disponibilizamos importadores guiados para planilhas e gateways nativos para integração contínua com ERPs como Sankhya, além de implantação assistida.",
  },
  {
    question: "Quais culturas e perfis de fazenda são atendidos?",
    answer:
      "Atendemos agricultura (soja, milho, café, algodão e culturas perenes), pecuária de corte e leite e operações mistas, com templates operacionais adaptados a cada ciclo.",
  },
];
