export type MacroStageKey =
  | "PLANEJAR"
  | "PLANTAR"
  | "MANEJAR"
  | "COLHER"
  | "FECHAR";

export interface MicroStepDefinition {
  id: string;
  title: string;
  whyNow: string;
  whatYouNeed: string;
  actionLabel: string;
  href: (safraId: string) => string;
  optional?: boolean;
}

export interface MacroStageDefinition {
  key: MacroStageKey;
  order: number;
  title: string;
  shortTitle: string;
  producerSummary: string;
  nextStepHint: string;
  technicalPhases: readonly string[];
  microSteps: readonly MicroStepDefinition[];
}

export const MACRO_STAGES: readonly MacroStageDefinition[] = [
  {
    key: "PLANEJAR",
    order: 1,
    title: "Planejar e Orçar",
    shortTitle: "Planejar",
    producerSummary: "Defina áreas, metas e uma estimativa simples de custo para começar com clareza.",
    nextStepHint: "Revisar áreas, solo e estimativa de custo",
    technicalPhases: ["PLANEJADA"],
    microSteps: [
      {
        id: "cultivos-areas",
        title: "Confirmar talhões e meta de colheita",
        whyNow: "Define quantos hectares serão cultivados e quantas sacas por hectare você espera colher.",
        whatYouNeed: "Talhões selecionados e meta aproximada em sc/ha.",
        actionLabel: "Revisar cultivos e áreas",
        href: (id) => `/agricola/safras/${id}/production-units`,
      },
      {
        id: "analise-solo",
        title: "Anexar análise de solo",
        whyNow: "Ajuda a acertar a dose de calcário e adubo sem gastar além do necessário.",
        whatYouNeed: "Laudo laboratorial (opcional para quem já tem recomendação).",
        actionLabel: "Ver análises de solo",
        href: (id) => `/agricola/safras/${id}/analises-solo`,
        optional: true,
      },
      {
        id: "orcamento-safra",
        title: "Estimar orçamento da safra",
        whyNow: "Cria sua referência de quanto pretende gastar para comparar com o custo real durante a safra.",
        whatYouNeed: "Estimativa de insumos/ha ou importação de um template.",
        actionLabel: "Abrir orçamento",
        href: (id) => `/agricola/safras/${id}/orcamento`,
        optional: true,
      },
      {
        id: "planejamento-insumos",
        title: "Planejar operações e insumos",
        whyNow: "Lista tarefas, sementes, fertilizantes e defensivos antes do plantio para evitar compras de última hora.",
        whatYouNeed: "Lista básica de operações e insumos por hectare.",
        actionLabel: "Planejamento operacional",
        href: (id) => `/agricola/safras/${id}/planejamento-operacional`,
        optional: true,
      },
    ],
  },
  {
    key: "PLANTAR",
    order: 2,
    title: "Plantar e Comprar",
    shortTitle: "Plantar",
    producerSummary: "Compre os insumos da safra, prepare o solo e registre o plantio nos talhões.",
    nextStepHint: "Registrar compras de insumos e operações de plantio",
    technicalPhases: ["PREPARO_SOLO", "PLANTIO"],
    microSteps: [
      {
        id: "comprar-insumos",
        title: "Solicitar compras para a safra",
        whyNow: "Solicita ao estoque os insumos necessários para a safra; o custo entra na lavoura quando aplicados no campo.",
        whatYouNeed: "Produto, depósito de destino e quantidade estimada.",
        actionLabel: "Solicitar compra para a safra",
        href: (id) => `/suprimentos/compras/solicitacoes?origem_tipo=SAFRA&origem_id=${id}&novo=1`,
      },
      {
        id: "registrar-plantio",
        title: "Registrar preparo de solo e plantio",
        whyNow: "Marca o início real da lavoura no campo e consolida o custo operacional inicial.",
        whatYouNeed: "Data, talhão, operação realizada e insumos utilizados.",
        actionLabel: "Lançar operação",
        href: (id) => `/agricola/safras/${id}/operacoes`,
      },
      {
        id: "conferir-estoque",
        title: "Conferir saída de estoque aplicada",
        whyNow: "Garante que o insumo usado no plantio foi baixado do almoxarifado e entrou no custo.",
        whatYouNeed: "Saldo de sementes e fertilizantes no estoque.",
        actionLabel: "Ver estoque da safra",
        href: (id) => `/agricola/safras/${id}/estoque`,
      },
    ],
  },
  {
    key: "MANEJAR",
    order: 3,
    title: "Manejar e Controlar",
    shortTitle: "Manejar",
    producerSummary: "Acompanhe tratos culturais, despesas do dia a dia e sanidade da lavoura.",
    nextStepHint: "Registrar tratos culturais e despesas da safra",
    technicalPhases: ["DESENVOLVIMENTO"],
    microSteps: [
      {
        id: "operacoes-manejo",
        title: "Lançar pulverizações e adubações",
        whyNow: "Mantém o caderno de campo em dia e evita surpresas no custo por hectare.",
        whatYouNeed: "Produto aplicado, dose, área e data.",
        actionLabel: "Registrar manejo",
        href: (id) => `/agricola/safras/${id}/operacoes`,
      },
      {
        id: "despesas-safra",
        title: "Lançar despesas vinculadas à safra",
        whyNow: "Combustível, mão de obra e serviços terceirizados precisam entrar na conta da safra.",
        whatYouNeed: "Valor, vencimento e descrição da despesa.",
        actionLabel: "Lançar no financeiro",
        href: (id) => `/dashboard/financeiro/despesas?safra_id=${id}`,
      },
      {
        id: "tarefas-campo",
        title: "Acompanhar tarefas e pragas",
        whyNow: "Ajuda a equipe de campo a executar as aplicações na janela certa.",
        whatYouNeed: "Pendências abertas ou vistorias de campo.",
        actionLabel: "Ver tarefas",
        href: (id) => `/agricola/safras/${id}/tarefas`,
      },
    ],
  },
  {
    key: "COLHER",
    order: 4,
    title: "Colher e Comercializar",
    shortTitle: "Colher",
    producerSummary: "Registre as cargas colhidas, acompanhe a produtividade real e a venda da produção.",
    nextStepHint: "Registrar romaneios de colheita e entregas",
    technicalPhases: ["COLHEITA", "POS_COLHEITA"],
    microSteps: [
      {
        id: "romaneios-colheita",
        title: "Lançar romaneios de colheita",
        whyNow: "Transforma peso de carga em sacas colhidas e mostra sua produtividade real por talhão.",
        whatYouNeed: "Peso líquido, umidade, talhão e destino da carga.",
        actionLabel: "Registrar romaneio",
        href: (id) => `/agricola/safras/${id}/romaneios`,
      },
      {
        id: "beneficiamento-armazenagem",
        title: "Controlar beneficiamento e armazenagem",
        whyNow: "Acompanha descontos de secagem/impureza e o saldo disponível para venda.",
        whatYouNeed: "Romaneios lançados ou lotes colhidos.",
        actionLabel: "Ver beneficiamento",
        href: (id) => `/agricola/safras/${id}/beneficiamento`,
        optional: true,
      },
      {
        id: "vendas-receitas",
        title: "Registrar vendas e recebimentos",
        whyNow: "Substitui a projeção por receita real conforme você fixa preço e entrega os grãos.",
        whatYouNeed: "Quantidade vendida, preço por saca e comprador.",
        actionLabel: "Lançar receita",
        href: (id) => `/dashboard/financeiro/receitas?safra_id=${id}`,
      },
    ],
  },
  {
    key: "FECHAR",
    order: 5,
    title: "Fechar e Lucro",
    shortTitle: "Fechar",
    producerSummary: "Compare o previsto com o realizado, analise o DRE da safra e encerre o ciclo.",
    nextStepHint: "Analisar DRE e concluir encerramento da safra",
    technicalPhases: ["ENCERRADA"],
    microSteps: [
      {
        id: "dre-safra",
        title: "Conferir resultado econômico e DRE",
        whyNow: "Mostra o lucro líquido real por hectare e por saca, incluindo custos indiretos.",
        whatYouNeed: "Despesas e receitas da safra conciliadas.",
        actionLabel: "Ver financeiro e DRE",
        href: (id) => `/agricola/safras/${id}/financeiro`,
      },
      {
        id: "cenarios-equilibrio",
        title: "Simular cenários e ponto de equilíbrio",
        whyNow: "Ajuda a decidir o melhor momento de venda ou ajustar custos para a próxima safra.",
        whatYouNeed: "Cenário base ativo ou preço de referência.",
        actionLabel: "Abrir simulador",
        href: (id) => `/agricola/safras/${id}/cenarios`,
      },
    ],
  },
] as const;

export function mapTechnicalPhaseToMacroKey(technicalPhase: string): MacroStageKey {
  switch (technicalPhase) {
    case "PLANEJADA":
      return "PLANEJAR";
    case "PREPARO_SOLO":
    case "PLANTIO":
      return "PLANTAR";
    case "DESENVOLVIMENTO":
      return "MANEJAR";
    case "COLHEITA":
    case "POS_COLHEITA":
      return "COLHER";
    case "ENCERRADA":
      return "FECHAR";
    default:
      return "PLANEJAR";
  }
}

export function getMacroStageForPhase(technicalPhase: string): MacroStageDefinition {
  const key = mapTechnicalPhaseToMacroKey(technicalPhase);
  return MACRO_STAGES.find((stage) => stage.key === key) ?? MACRO_STAGES[0];
}

export function getNextTechnicalPhase(currentPhase: string): string | null {
  const map: Record<string, string> = {
    PLANEJADA: "PREPARO_SOLO",
    PREPARO_SOLO: "PLANTIO",
    PLANTIO: "DESENVOLVIMENTO",
    DESENVOLVIMENTO: "COLHEITA",
    COLHEITA: "POS_COLHEITA",
    POS_COLHEITA: "ENCERRADA",
  };
  return map[currentPhase] ?? null;
}
