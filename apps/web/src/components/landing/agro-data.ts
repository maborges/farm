export interface AgroFeatureItem {
  id: string;
  tabLabel: string;
  title: string;
  description: string;
  points: string[];
  imageLabel: string;
  imageFile: string;
}

export interface AgroHighlightItem {
  title: string;
  description: string;
}

export interface AgroDeviceItem {
  kind: "mobile" | "tablet" | "desktop";
  title: string;
  description: string;
  image: string;
}

export const agroHighlights: AgroHighlightItem[] = [
  {
    title: "Gratuito para produtores",
    description:
      "Todas as consultas de clima, referências de mercado e calculadoras rurais são abertas sem custo.",
  },
  {
    title: "Sem cadastro obrigatório",
    description:
      "Abra no navegador e comece a usar na hora. A conta individual é opcional e separada da gestão empresarial.",
  },
  {
    title: "Pronto para operar offline",
    description:
      "As cinco calculadoras rodam diretamente no aparelho e conteúdos carregados continuam acessíveis sem sinal.",
  },
  {
    title: "Instalável como aplicativo",
    description:
      "Adicione o PWA à tela inicial do celular, tablet ou computador para abrir com um toque.",
  },
];

export const agroFeatures: AgroFeatureItem[] = [
  {
    id: "inicio",
    tabLabel: "Início",
    title: "Uma central simples para começar",
    description:
      "A tela inicial reúne atalhos diretos para Clima, Mercado, Calculadoras e Conta, com navegação adaptada ao dispositivo e indicação clara do estado da conexão.",
    points: [
      "Atalhos rápidos para os recursos principais",
      "Navegação adaptada para celular, tablet e computador",
      "Sugestão guiada de instalação no celular",
    ],
    imageLabel: "Tela inicial do DeepFarms Agro com atalhos e navegação",
    imageFile: "/images/agro/agro-inicio.png",
  },
  {
    id: "clima",
    tabLabel: "Clima",
    title: "Clima para decisões do dia a dia",
    description:
      "Consulte condições atuais e previsões horárias e diárias para localidades rurais. Selecione municípios ou utilize sua localização para acompanhar a sua região.",
    points: [
      "Condições meteorológicas atuais da localidade",
      "Previsões detalhadas por hora e por dia",
      "Avisos agrometeorológicos para janelas de campo",
    ],
    imageLabel: "Tela Clima do DeepFarms Agro com condições e previsões",
    imageFile: "/images/agro/agro-clima.png",
  },
  {
    id: "mercado",
    tabLabel: "Mercado",
    title: "Mercado e indicadores do agro",
    description:
      "Acesse referências de commodities e indicadores econômicos com origem identificada. Cada dado exibe fonte, unidade e período de referência.",
    points: [
      "Referências de DERAL/SEAB-PR, CONAB, CEPEA/ESALQ, B3 e IRGA",
      "Dólar PTAX e indicadores do Banco Central",
      "Estatísticas de produção agrícola do IBGE",
    ],
    imageLabel: "Tela Mercado do DeepFarms Agro com commodities e PTAX",
    imageFile: "/images/agro/agro-mercado.png",
  },
  {
    id: "calculadoras",
    tabLabel: "Calculadoras",
    title: "Cinco calculadoras rurais offline",
    description:
      "Converta medidas, estime frete e calcule custo por hectare direto no campo. Todos os cálculos acontecem no próprio aparelho, mesmo sem internet.",
    points: [
      "Sacas, quilos e toneladas",
      "Hectares, metros quadrados e alqueires regionais",
      "Estimativa de frete por saca ou tonelada",
      "Custo por hectare e ponto de equilíbrio",
      "Conversor de massa, área, volume e comprimento",
    ],
    imageLabel: "Tela Calculadoras do DeepFarms Agro",
    imageFile: "/images/agro/agro-calculadoras.png",
  },
  {
    id: "offline",
    tabLabel: "Offline",
    title: "Aplicativo instalável para a conexão rural",
    description:
      "Instale o DeepFarms Agro como um aplicativo no celular. Quando a conexão oscila no campo, as calculadoras e os conteúdos previamente carregados seguem disponíveis.",
    points: [
      "Instalação direta como PWA sem loja de aplicativos",
      "Calculadoras funcionando integralmente sem sinal",
      "Cache inteligente e aviso discreto de conexão",
    ],
    imageLabel: "Tela do DeepFarms Agro instalado e em modo sem conexão",
    imageFile: "/images/agro/agro-offline.png",
  },
  {
    id: "conta",
    tabLabel: "Conta",
    title: "Conta individual sob seu controle",
    description:
      "As consultas e calculadoras não exigem cadastro. Caso queira salvar preferências, a conta individual é opcional e totalmente separada do DeepFarms Gestão.",
    points: [
      "Uso público e imediato de todas as ferramentas",
      "Conta individual opcional para o produtor",
      "Controles claros de privacidade e sessão",
    ],
    imageLabel: "Tela Conta do DeepFarms Agro com acesso individual",
    imageFile: "/images/agro/agro-conta.png",
  },
];

export const agroDevices: AgroDeviceItem[] = [
  {
    kind: "mobile",
    title: "Celular",
    description:
      "Navegação compacta, atalhos principais e barra inferior para consulta rápida com uma mão no campo.",
    image: "/images/agro/agro-inicio.png",
  },
  {
    kind: "tablet",
    title: "Tablet",
    description:
      "Interface ampliada com navegação lateral enxuta e mais espaço para acompanhar clima e indicadores.",
    image: "/images/agro/agro-tablet.png",
  },
  {
    kind: "desktop",
    title: "Computador",
    description:
      "Tela ampla com menu lateral e painéis organizados para consulta confortável no escritório da fazenda.",
    image: "/images/agro/agro-desktop.png",
  },
];
