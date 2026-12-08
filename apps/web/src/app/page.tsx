import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingTracker } from "@/components/landing/ScrollTracker";
import { LandingAnimations } from "@/components/landing/LandingAnimations";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { PlatformWorkbench } from "@/components/landing/PlatformWorkbench";
import {
  ModuleCatalogExplorer,
  type CatalogCategoryGroup,
  type CatalogModuleItem,
} from "@/components/landing/ModuleCatalogExplorer";
import { LandingCarousel } from "@/components/landing/LandingCarousel";
import { LandingFAQ } from "@/components/landing/LandingFAQ";
import {
  complianceItems,
  engineeringPillars,
  faqItems,
  integrationFlow,
  integrationGuarantees,
  painPoints,
  pricingRules,
  testimonials,
} from "@/components/landing/landing-data";
import { apiFetchServer } from "@/lib/api-server";
import {
  ModuloMetadata,
  Modulos,
  ModulosPorCategoria,
  normalizeModuleId,
  type ModuloId,
} from "@/lib/constants/modulos";

/* ─────────────────── SEO ─────────────────── */
export const metadata: Metadata = {
  title: "DeepFarms | Plataforma de Gestão Rural Integrada",
  description:
    "Campo, estoque e financeiro em uma única plataforma. Conformidade EUDR, rastreabilidade SHA-256, IA financeira e gestão por safra. Comece grátis.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "https://app.deepfarms.com.br/",
    siteName: "DeepFarms",
    title: "DeepFarms | Plataforma de Gestão Rural Integrada",
    description:
      "Campo, estoque e financeiro em uma única plataforma. Conformidade EUDR, rastreabilidade SHA-256, IA financeira e gestão por safra.",
    images: [
      {
        url: "/images/deepfarms-hero.webp",
        width: 1200,
        height: 630,
        alt: "DeepFarms — Agricultura, pecuária e tecnologia de ponta integradas",
      },
    ],
  },
};

/* ─────────────────── Billing plans ─────────────────── */
interface LandingPlan {
  id: string;
  nome: string;
  descricao?: string | null;
  descricao_marketing?: string | null;
  modulos_inclusos: string[];
  preco_mensal: number;
  preco_anual: number;
  plan_tier: string;
  tem_trial: boolean;
  dias_trial: number;
  is_free: boolean;
  destaque: boolean;
  ordem: number;
}

async function getLandingPlans(): Promise<LandingPlan[]> {
  try {
    return await apiFetchServer<LandingPlan[]>("/billing/plans/landing");
  } catch {
    return [];
  }
}

function formatPlanPrice(plan: LandingPlan): { value: string; period: string } {
  if (plan.is_free || plan.preco_mensal === 0) return { value: "Grátis", period: "" };
  if (!plan.preco_mensal) return { value: "Sob consulta", period: "" };
  return {
    value: new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 0,
    }).format(plan.preco_mensal),
    period: "/mês",
  };
}

function getPlanFeatures(plan: LandingPlan): string[] {
  const names = plan.modulos_inclusos
    .map((moduleId) => ModuloMetadata[normalizeModuleId(moduleId)]?.nome)
    .filter((name): name is string => Boolean(name));
  const visible = names.slice(0, 6);
  const remaining = names.length - visible.length;
  return remaining > 0 ? [...visible, `+ ${remaining} módulos incluídos`] : visible;
}

/* ─────────────────── Module catalog builder ─────────────────── */
const categoryDescriptions: Record<string, { label: string; summary: string }> = {
  AGRICOLA: {
    label: "Agricultura",
    summary:
      "Do planejamento de safra à taxa variável e colheita, com apontamentos offline no campo e controle agronômico por talhão.",
  },
  PECUARIA: {
    label: "Pecuária",
    summary:
      "Rastreabilidade individual, ganho médio diário, genética reprodutiva, confinamento e gestão leiteira em base temporal.",
  },
  FINANCEIRO: {
    label: "Financeiro",
    summary:
      "Tesouraria, custeio ABC, obrigações fiscais e proteção de margem via hedge conectados diretamente à execução da fazenda.",
  },
  OPERACIONAL: {
    label: "Operação e frota",
    summary:
      "Maquinário, almoxarifado multi-unidades, compras inteligentes e integração com balança sem ruptura de saldo.",
  },
  IMOVEIS: {
    label: "Imóveis rurais",
    summary:
      "Gestão fundiária completa com CAR, NIRF, contratos de arrendamento e acompanhamento patrimonial da propriedade.",
  },
  PESSOAS_AMBIENTAL: {
    label: "Pessoas e ambiental",
    summary:
      "Remuneração de safra, fichas digitais de EPI, licenciamento ambiental e inventário de carbono prontos para auditoria.",
  },
  EXTENSAO: {
    label: "Extensões e IA",
    summary:
      "Copiloto financeiro, telemetria direta de sensores IoT, núcleo multi-fazendas e pontes nativas para ERPs corporativos.",
  },
};

function mapModuleIds(ids: ModuloId[]): CatalogModuleItem[] {
  const result: CatalogModuleItem[] = [];
  for (const id of ids) {
    const info = ModuloMetadata[id];
    if (!info) continue;
    result.push({
      id,
      nome: info.nome,
      descricao: info.descricao,
      href: id === Modulos.OPERACIONAL_FROTA ? "/frota" : undefined,
    });
  }
  return result;
}

function buildModuleCatalog(): CatalogCategoryGroup[] {
  const groups: Array<{ key: string; ids: ModuloId[] }> = [
    { key: "AGRICOLA", ids: ModulosPorCategoria.AGRICOLA ?? [] },
    { key: "PECUARIA", ids: ModulosPorCategoria.PECUARIA ?? [] },
    { key: "FINANCEIRO", ids: ModulosPorCategoria.FINANCEIRO ?? [] },
    { key: "OPERACIONAL", ids: ModulosPorCategoria.OPERACIONAL ?? [] },
    { key: "IMOVEIS", ids: ModulosPorCategoria.IMOVEIS ?? [] },
    {
      key: "PESSOAS_AMBIENTAL",
      ids: [...(ModulosPorCategoria.RH ?? []), ...(ModulosPorCategoria.AMBIENTAL ?? [])],
    },
    {
      key: "EXTENSAO",
      ids: [Modulos.CORE, ...(ModulosPorCategoria.EXTENSAO ?? [])],
    },
  ];

  const catalog: CatalogCategoryGroup[] = [];
  for (const { key, ids } of groups) {
    const meta = categoryDescriptions[key];
    const items = mapModuleIds(ids);
    if (!meta || items.length === 0) continue;
    catalog.push({
      key,
      label: meta.label,
      summary: meta.summary,
      items,
    });
  }
  return catalog;
}

/* ═══════════════════════════════════════════════════════
   Page (RSC)
   ═══════════════════════════════════════════════════════ */
export default async function Home() {
  const landingPlans = await getLandingPlans();
  const trialPlan = landingPlans.find((plan) => plan.tem_trial && plan.dias_trial > 0);
  const moduleCatalog = buildModuleCatalog();

  return (
    <main className="min-h-dvh overflow-x-clip bg-background text-foreground">
      <LandingHeader />

      {/* ═══════════ 1. FULL-BLEED HERO ═══════════ */}
      <section className="relative flex min-h-[92dvh] items-end overflow-hidden bg-[#062116] text-white">
        <Image
          src="/images/deepfarms-hero.webp"
          alt="Fazenda moderna integrando agricultura, pecuária e tecnologia de ponta DeepFarms"
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />

        {/* Top atmospheric fade for crisp single-line header contrast */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#04160e]/75 via-[#04160e]/30 to-transparent"
        />

        {/* Lower-left clearing gradient preserving golden sunlit ridges */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(15deg,rgba(4,20,13,0.92)_0%,rgba(4,20,13,0.68)_36%,rgba(4,20,13,0.14)_68%,transparent_100%)]"
        />

        <div className="relative mx-auto w-full max-w-7xl px-5 pb-16 pt-32 sm:px-6 sm:pb-20 lg:px-10 lg:pb-24">
          <div className="max-w-4xl space-y-6">
            <h1 className="landing-hero-reveal landing-hero-title font-[family-name:var(--font-outfit)] text-[clamp(2.6rem,6vw,5.25rem)] font-semibold leading-[0.98] tracking-[-0.03em] text-white text-balance">
              Campo, estoque e financeiro na mesma safra.
            </h1>

            <p className="landing-hero-reveal landing-hero-copy max-w-[54ch] text-base leading-7 text-white/88 sm:text-lg sm:leading-8">
              Controle operacional offline, rastreabilidade auditável e DRE por talhão em uma única plataforma para o agronegócio.
            </p>

            <div className="landing-hero-reveal landing-hero-actions pt-2">
              <Button
                asChild
                size="lg"
                variant="default"
                className="h-11 rounded-sm border-white/20 bg-white px-6 text-sm font-semibold text-[#062116] hover:bg-white/92 hover:text-[#062116]"
              >
                <Link href="/register" data-track-event="cta_test_click">
                  Começar grátis
                  <ArrowRight className="ml-2 size-4" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════ 2. PLATAFORMA & INTERACTIVE WORKBENCH ═══════════ */}
      <section id="plataforma" className="border-b border-border/70 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-14">
          <div className="grid gap-8 lg:grid-cols-[0.44fr_0.56fr] lg:items-end">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
              Quando o dado não fecha, a decisão vira aposta.
            </h2>
            <p className="max-w-[60ch] text-base leading-7 text-muted-foreground">
              A DeepFarms substitui planilhas paralelas por uma base operacional única. Cada ordem executada no campo atualiza automaticamente o almoxarifado, o custo por hectare e a documentação exigida em auditorias.
            </p>
          </div>

          <div className="grid gap-12 lg:grid-cols-[0.38fr_0.62fr] lg:items-start">
            <div className="divide-y divide-border/70 border-y border-border/70">
              {painPoints.map((pain) => (
                <div key={pain.title} className="py-5">
                  <h3 className="text-base font-semibold text-foreground">{pain.title}</h3>
                  <p className="mt-1.5 text-base leading-7 text-muted-foreground">{pain.description}</p>
                </div>
              ))}
            </div>

            <PlatformWorkbench />
          </div>
        </div>
      </section>

      {/* ═══════════ 3. FLUXO OPERACIONAL ═══════════ */}
      <section id="fluxo" className="border-b border-border/70 bg-muted/40 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-14">
          <div className="max-w-2xl space-y-4">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
              Do planejamento ao almoxarifado, sem ruptura de dados.
            </h2>
            <p className="max-w-[60ch] text-base leading-7 text-muted-foreground">
              Cada etapa da operação alimenta a próxima automaticamente. O insumo só sai do estoque quando é fisicamente conferido e assinado no campo.
            </p>
          </div>

          <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-5" data-animate-stagger>
            {integrationFlow.map((stage) => (
              <li key={stage.step} className="border-t-2 border-primary/30 pt-5">
                <div className="text-sm font-semibold text-primary tabular-nums">
                  Etapa {stage.step}
                </div>
                <h3 className="mt-2 text-base font-semibold text-foreground">{stage.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{stage.description}</p>
              </li>
            ))}
          </ol>

          <div className="grid gap-8 border-t border-border/80 pt-10 md:grid-cols-3">
            {integrationGuarantees.map((item) => (
              <div key={item.title} className="space-y-1.5">
                <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════ 4. SUÍTE COMPLETA DE MÓDULOS ═══════════ */}
      <section id="modulos" className="border-b border-border/70 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-12">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl space-y-4">
              <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
                A suíte completa para gestão rural em uma só plataforma.
              </h2>
              <p className="max-w-[60ch] text-base leading-7 text-muted-foreground">
                Explore os módulos por frente operacional. Todos os pacotes liberam a plataforma integral, sem cobrança por recurso bloqueado.
              </p>
            </div>
            <Link
              href="/demonstracao"
              data-track-event="cta_demo_click"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary transition-colors duration-200 hover:underline"
            >
              Agendar demonstração guiada
              <ArrowRight className="size-4" />
            </Link>
          </div>

          <ModuleCatalogExplorer categories={moduleCatalog} />

          {/* Pondaxis embedded highlight */}
          <div className="rounded-sm border border-primary/30 bg-muted/40 p-6 sm:p-8">
            <div className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Image
                    src="/pondaxis/logo.png"
                    alt="Logo Pondaxis"
                    width={48}
                    height={48}
                    className="size-12 shrink-0 rounded-sm object-contain"
                  />
                  <span className="inline-flex items-center rounded-sm border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                    Integração embarcada • Sem custo adicional
                  </span>
                </div>
                <h3 className="font-[family-name:var(--font-outfit)] text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground">
                  Plataforma de Balança Pondaxis já integrada à sua fazenda.
                </h3>
                <p className="text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
                  A <strong className="font-semibold text-foreground">Pondaxis</strong> é uma plataforma dedicada à gestão de pesagens rodoviárias (colheita, insumos e vendas) e de curral (manejo de rebanho). Ela conecta direto ao indicador da balança, funciona mesmo sem internet e envia cada pesagem automaticamente para o DeepFarms — já embarcada, sem nenhum custo adicional.
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {[
                  "Leitura direta do indicador físico, sem digitação manual.",
                  "Estação offline-first: pesa caminhões e animais mesmo sem internet.",
                  "Alimenta romaneios, estoque, compras e pecuária em tempo real.",
                  "100% inclusa na assinatura, sem cobrança extra por integração.",
                ].map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 rounded-sm border border-border/80 bg-card p-3.5 text-sm leading-5 text-foreground"
                  >
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════ 5. CONFORMIDADE & ENGENHARIA (DARK FOREST BAND) ═══════════ */}
      <section id="conformidade" className="bg-[#062116] px-5 py-20 text-[#F4F7F5] sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-16">
          <div className="grid gap-12 lg:grid-cols-[0.52fr_0.48fr] lg:items-center">
            <div className="space-y-6">
              <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-white sm:text-4xl text-balance">
                Preparado para o que o mercado e as auditorias já exigem.
              </h2>
              <p className="max-w-[58ch] text-base leading-7 text-[#C9DBD2]">
                Exportação europeia, auditorias trabalhistas e governança de dados nascem integradas à rotina da fazenda, sustentadas por arquitetura de nível corporativo.
              </p>

              <div className="grid gap-6 pt-4 sm:grid-cols-2">
                {complianceItems.map((item) => (
                  <div key={item.code} className="border-t border-white/18 pt-4">
                    <div className="text-sm font-semibold text-[#7CE3AD]">{item.code}</div>
                    <h3 className="mt-1 text-base font-semibold text-white">{item.title}</h3>
                    <p className="mt-1.5 text-sm leading-6 text-[#C9DBD2]">{item.description}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative aspect-[3/2] w-full overflow-hidden rounded-sm border border-white/15">
              <Image
                src="/images/landing-field-precision.jpg"
                alt="Agrônoma brasileira realizando inspeção técnica em lavoura com tablet de campo"
                fill
                sizes="(max-width: 1024px) 100vw, 48vw"
                className="object-cover object-center"
              />
            </div>
          </div>

          {/* Engineering pillars */}
          <div className="grid gap-8 border-t border-white/15 pt-12 sm:grid-cols-2 lg:grid-cols-4">
            {engineeringPillars.map((pillar) => (
              <div key={pillar.title} className="space-y-2">
                <h3 className="text-base font-semibold text-white">{pillar.title}</h3>
                <p className="text-sm leading-6 text-[#C9DBD2]">{pillar.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════ 6. DEPOIMENTOS ═══════════ */}
      <section className="border-b border-border/70 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-12">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl">
              Quem opera com dados confiáveis não volta para as planilhas.
            </h2>
            <p className="text-base leading-7 text-muted-foreground">
              Relatos de produtores, gestores de exportação e equipes operacionais que unificaram sua gestão.
            </p>
          </div>

          <LandingCarousel slides={testimonials} />
        </div>
      </section>

      {/* ═══════════ 7. PLANOS TRANSPARENTES ═══════════ */}
      <section id="planos" className="border-b border-border/70 bg-muted/40 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-14">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl space-y-4">
              <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
                Todos os pacotes com 100% dos módulos liberados.
              </h2>
              <p className="max-w-[64ch] text-base leading-7 text-muted-foreground">
                Não importa o tamanho da propriedade: todo produtor acessa 100% dos módulos sem restrições. Para tornar a cobrança justa, trabalhamos com <strong className="font-semibold text-foreground">Hectares Equivalentes (HEq)</strong> — uma métrica que considera apenas a área produtiva equivalente (lavoura, pecuária ou mista), isentando APP, Reserva Legal e evitando cobrança dupla em safrinha — somada aos acessos simultâneos no painel web.
              </p>
            </div>
            <Button asChild size="sm" variant="outline" className="h-10 w-fit rounded-sm px-4 text-sm font-medium">
              <Link href="/register">
                Simular valor da minha fazenda
                <ArrowRight className="ml-1.5 size-4" />
              </Link>
            </Button>
          </div>

          {/* Transparent calculation rules */}
          <div className="grid gap-8 border-y border-border/80 py-8 sm:grid-cols-2 lg:grid-cols-4">
            {pricingRules.map((rule) => (
              <div key={rule.title} className="space-y-1.5">
                <h3 className="text-base font-semibold text-foreground">{rule.title}</h3>
                <p className="text-sm leading-6 text-muted-foreground">{rule.description}</p>
              </div>
            ))}
          </div>

          {/* Dynamic plans from server */}
          {landingPlans.length === 0 ? (
            <div className="flex flex-col items-start justify-between gap-6 rounded-sm border border-border/80 bg-card p-8 sm:flex-row sm:items-center">
              <div className="max-w-xl space-y-2">
                <h3 className="text-base font-semibold text-foreground">
                  Planos comerciais em atualização
                </h3>
                <p className="text-base leading-7 text-muted-foreground">
                  Nossa equipe está preparando a tabela atualizada para publicação. Fale com um especialista para simular a sua operação agora.
                </p>
              </div>
              <Button asChild size="sm" variant="default" className="h-10 shrink-0 rounded-sm px-5 text-sm font-medium">
                <Link href="/demonstracao">
                  Falar com especialista
                  <ArrowRight className="ml-1.5 size-4" />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-3" data-animate-stagger>
              {landingPlans.map((plan) => {
                const price = formatPlanPrice(plan);
                const features = getPlanFeatures(plan);
                const highlightNote = plan.destaque
                  ? "Mais escolhido"
                  : plan.tem_trial && plan.dias_trial > 0
                    ? `${plan.dias_trial} dias grátis`
                    : plan.plan_tier;

                return (
                  <div
                    key={plan.id}
                    className={
                      plan.destaque
                        ? "flex flex-col justify-between rounded-sm border-2 border-primary bg-card p-7"
                        : "flex flex-col justify-between rounded-sm border border-border/80 bg-card p-7"
                    }
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="text-base font-semibold text-foreground">{plan.nome}</h3>
                        <span className="text-sm font-medium text-primary">{highlightNote}</span>
                      </div>

                      <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        {plan.descricao_marketing ||
                          plan.descricao ||
                          "Estruture sua operação rural com dados confiáveis."}
                      </p>

                      <div className="mt-6 flex items-baseline gap-1 border-b border-border/70 pb-6 tabular-nums">
                        <span className="font-[family-name:var(--font-outfit)] text-3xl font-semibold text-foreground sm:text-4xl">
                          {price.value}
                        </span>
                        {price.period && (
                          <span className="text-sm text-muted-foreground">{price.period}</span>
                        )}
                      </div>

                      <ul className="mt-6 space-y-3">
                        {features.map((feature) => (
                          <li key={feature} className="flex items-start gap-2.5 text-sm leading-6 text-muted-foreground">
                            <Check className="mt-1 size-4 shrink-0 text-primary" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-8">
                      <Button
                        asChild
                        className="h-10 w-full rounded-sm text-sm font-medium"
                        variant={plan.destaque ? "default" : "outline"}
                        size="sm"
                      >
                        <Link
                          href="/register"
                          data-track-event="plan_select"
                          data-track-plan={plan.nome}
                        >
                          {plan.tem_trial ? "Começar agora" : "Escolher plano"}
                          <ArrowRight className="ml-1.5 size-4" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ═══════════ 8. PERGUNTAS FREQUENTES ═══════════ */}
      <section className="border-b border-border/70 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.38fr_0.62fr] lg:items-start">
          <div className="space-y-3">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl">
              Perguntas frequentes
            </h2>
            <p className="max-w-[38ch] text-base leading-7 text-muted-foreground">
              Respostas diretas sobre implantação, operação offline, conformidade EUDR e modelo comercial.
            </p>
          </div>

          <LandingFAQ items={faqItems} />
        </div>
      </section>

      {/* ═══════════ 9. CTA FINAL ═══════════ */}
      <section className="px-5 py-20 sm:px-6 lg:px-10 lg:py-24" data-animate>
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 rounded-sm bg-[#062116] p-8 text-white sm:p-12 lg:flex-row lg:items-center lg:p-16">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-white sm:text-4xl text-balance">
              Troque retrabalho por operação integrada.
            </h2>
            <p className="text-base leading-7 text-[#C9DBD2]">
              {trialPlan
                ? `${trialPlan.dias_trial} dias grátis no plano ${trialPlan.nome}, sem compromisso.`
                : "Simule o valor para a sua área produtiva e inicie sua operação com dados confiáveis."}
            </p>
          </div>

          <Button
            asChild
            size="lg"
            variant="default"
            className="h-11 shrink-0 rounded-sm border-white/20 bg-white px-6 text-sm font-semibold text-[#062116] hover:bg-white/92 hover:text-[#062116]"
          >
            <Link href="/register" data-track-event="cta_test_click">
              Começar grátis
              <ArrowRight className="ml-2 size-4" />
            </Link>
          </Button>
        </div>
      </section>

      {/* ═══════════ FOOTER ═══════════ */}
      <footer className="border-t border-border/80 bg-muted/30 px-5 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-7xl py-14">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <Image
                  src="/logos/deepfarms-mark.svg"
                  alt="DeepFarms"
                  width={28}
                  height={28}
                  className="size-7 object-contain"
                />
                <span className="font-[family-name:var(--font-outfit)] text-lg font-semibold tracking-[-0.02em] text-foreground">
                  DeepFarms
                </span>
              </div>
              <p className="max-w-[30ch] text-sm leading-6 text-muted-foreground">
                Plataforma de gestão rural integrada. Campo, estoque e financeiro na mesma safra.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Produto</h3>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <Link href="/agro" className="transition-colors duration-200 hover:text-primary">
                    DeepFarms Agro
                  </Link>
                </li>
                <li>
                  <Link href="/frota" className="transition-colors duration-200 hover:text-primary">
                    Gestão de frota
                  </Link>
                </li>
                <li>
                  <Link href="/demonstracao" className="transition-colors duration-200 hover:text-primary">
                    Demonstração
                  </Link>
                </li>
                <li>
                  <Link href="/register" className="transition-colors duration-200 hover:text-primary">
                    Começar grátis
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Conformidade</h3>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                <li>EUDR Desmatamento Zero</li>
                <li>Fairtrade e EPI Digital</li>
                <li>LGPD e Row Level Security</li>
                <li>Passaporte SHA-256</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Contato</h3>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                <li>contato@deepfarms.com.br</li>
                <li>+55 (11) 9 9999-0000</li>
                <li>Segunda a sexta, 8h às 18h</li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-border/70 pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center">
            <div>Dados criptografados · 99,9% de disponibilidade · Padrão ISO 27001</div>
            <div>© {new Date().getFullYear()} DeepFarms. Todos os direitos reservados.</div>
          </div>
        </div>
      </footer>

      <LandingTracker />
      <LandingAnimations />
    </main>
  );
}
