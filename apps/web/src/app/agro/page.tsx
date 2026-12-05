import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingAnimations } from "@/components/landing/LandingAnimations";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { AgroFeatureExplorer } from "@/components/landing/AgroFeatureExplorer";
import {
  agroDevices,
  agroFeatures,
  agroHighlights,
  type AgroDeviceItem,
} from "@/components/landing/agro-data";

export const metadata: Metadata = {
  title: "DeepFarms Agro | Ferramentas gratuitas para o produtor rural",
  description:
    "Acompanhe clima e indicadores do agro, consulte referências de mercado e use calculadoras rurais no celular, inclusive sem internet.",
  alternates: { canonical: "/agro" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "https://app.deepfarms.com.br/agro",
    siteName: "DeepFarms",
    title: "DeepFarms Agro | Ferramentas gratuitas para o produtor rural",
    description:
      "Clima, mercado e calculadoras rurais gratuitas, disponíveis no celular e preparados para uso offline.",
    images: [
      {
        url: "/images/agro/agro-hero.jpg",
        width: 1200,
        height: 675,
        alt: "DeepFarms Agro — Agricultura, pecuária e tecnologia de campo integradas",
      },
    ],
  },
};

function DeviceShowcaseItem({ device }: { device: AgroDeviceItem }) {
  const isMobile = device.kind === "mobile";
  const isTablet = device.kind === "tablet";

  return (
    <figure className="flex flex-col justify-between border-t border-white/18 pt-6">
      <div className="flex min-h-[290px] items-center justify-center py-4">
        {isMobile && (
          <div className="relative aspect-[337/756] w-full max-w-[155px] overflow-hidden rounded-[1.85rem] border-[4px] border-white/15 bg-black p-1 shadow-xl">
            <div className="relative size-full overflow-hidden rounded-[1.45rem] bg-black">
              <Image
                src={device.image}
                alt={`Captura real do DeepFarms Agro em ${device.title.toLowerCase()}`}
                fill
                sizes="155px"
                className="object-cover"
              />
            </div>
          </div>
        )}
        {isTablet && (
          <div className="relative aspect-[572/769] w-full max-w-[215px] overflow-hidden rounded-[1rem] border-[4px] border-white/15 bg-black p-1 shadow-xl">
            <div className="relative size-full overflow-hidden rounded-[0.7rem] bg-black">
              <Image
                src={device.image}
                alt={`Captura real do DeepFarms Agro em ${device.title.toLowerCase()}`}
                fill
                sizes="215px"
                className="object-cover"
              />
            </div>
          </div>
        )}
        {!isMobile && !isTablet && (
          <div className="relative aspect-[1250/949] w-full max-w-[340px] overflow-hidden rounded-sm border-[4px] border-white/15 bg-black shadow-xl">
            <div className="relative size-full overflow-hidden bg-black">
              <Image
                src={device.image}
                alt={`Captura real do DeepFarms Agro em ${device.title.toLowerCase()}`}
                fill
                sizes="340px"
                className="object-cover"
              />
            </div>
          </div>
        )}
      </div>

      <figcaption className="mt-4 space-y-1.5">
        <h3 className="text-base font-semibold text-white">{device.title}</h3>
        <p className="text-sm leading-6 text-[#C9DBD2]">{device.description}</p>
      </figcaption>
    </figure>
  );
}

export default function AgroLandingPage() {
  return (
    <main className="min-h-dvh overflow-x-clip bg-background text-foreground">
      <LandingHeader variant="agro" />

      {/* ═══════════ 1. FULL-BLEED HERO ═══════════ */}
      <section className="relative flex min-h-[92dvh] items-end overflow-hidden bg-[#062116] text-white">
        <Image
          src="/images/agro/agro-hero.jpg"
          alt="Produtor rural usando DeepFarms Agro no celular em fazenda integrada com lavoura, pecuária Nelore, trator e drone"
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

        {/* Lower-left clearing gradient preserving golden morning light */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(15deg,rgba(4,20,13,0.92)_0%,rgba(4,20,13,0.68)_38%,rgba(4,20,13,0.14)_70%,transparent_100%)]"
        />

        <div className="relative mx-auto w-full max-w-7xl px-5 pb-16 pt-32 sm:px-6 sm:pb-20 lg:px-10 lg:pb-24">
          <div className="max-w-4xl space-y-6">
            <h1 className="landing-hero-reveal landing-hero-title font-[family-name:var(--font-outfit)] text-[clamp(2.6rem,6vw,5.25rem)] font-semibold leading-[0.98] tracking-[-0.03em] text-white text-balance">
              O campo pede respostas. Tenha ferramentas à mão.
            </h1>

            <p className="landing-hero-reveal landing-hero-copy max-w-[54ch] text-base leading-7 text-white/88 sm:text-lg sm:leading-8">
              Clima local, referências de mercado e cinco calculadoras rurais em um aplicativo gratuito pronto para operar sem internet.
            </p>

            <div className="landing-hero-reveal landing-hero-actions pt-2">
              <Button
                asChild
                size="lg"
                variant="default"
                className="h-11 rounded-sm border-white/20 bg-white px-6 text-sm font-semibold text-[#062116] hover:bg-white/92 hover:text-[#062116]"
              >
                <a
                  href="https://agro.deepfarms.com.br"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Abrir aplicativo
                  <ExternalLink className="ml-2 size-4" />
                </a>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════ 2. RECURSOS INTERATIVOS ═══════════ */}
      <section id="recursos" className="border-b border-border/70 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-14">
          <div className="grid gap-8 lg:grid-cols-[0.46fr_0.54fr] lg:items-end">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
              O essencial para consultar, calcular e seguir a rotina.
            </h2>
            <p className="max-w-[60ch] text-base leading-7 text-muted-foreground">
              Explore cada ferramenta do DeepFarms Agro nas abas abaixo. Todas as capturas mostram o aplicativo real disponível gratuitamente no navegador e como PWA instalável.
            </p>
          </div>

          <AgroFeatureExplorer features={agroFeatures} />
        </div>
      </section>

      {/* ═══════════ 3. MULTIPLAS TELAS (DARK FOREST BAND) ═══════════ */}
      <section id="telas" className="bg-[#062116] px-5 py-20 text-[#F4F7F5] sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-14">
          <div className="max-w-2xl space-y-4">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-white sm:text-4xl text-balance">
              Use no celular, tablet ou computador.
            </h2>
            <p className="max-w-[58ch] text-base leading-7 text-[#C9DBD2]">
              A interface adapta a navegação e a disposição dos painéis ao tamanho da tela, mantendo acesso imediato no campo ou no escritório da fazenda.
            </p>
          </div>

          <div className="grid gap-10 lg:grid-cols-3" data-animate-stagger>
            {agroDevices.map((device) => (
              <DeviceShowcaseItem key={device.kind} device={device} />
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════ 4. ACESSO FLEXÍVEL ═══════════ */}
      <section id="acesso" className="border-b border-border/70 px-5 py-20 sm:px-6 lg:px-10 lg:py-28" data-animate>
        <div className="mx-auto max-w-7xl space-y-14">
          <div className="grid gap-8 lg:grid-cols-[0.44fr_0.56fr] lg:items-end">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
              Comece a usar do seu jeito, sem barreiras.
            </h2>
            <p className="max-w-[60ch] text-base leading-7 text-muted-foreground">
              Pensado para a realidade de conectividade do produtor brasileiro: consultas rápidas, zero burocracia de cadastro e funcionamento confiável no aparelho.
            </p>
          </div>

          <div className="grid gap-8 border-t border-border/80 pt-10 sm:grid-cols-2 lg:grid-cols-4" data-animate-stagger>
            {agroHighlights.map((item) => (
              <div key={item.title} className="space-y-2">
                <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm leading-6 text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════ 5. COMUNIDADE NO HORIZONTE ═══════════ */}
      <section id="comunidade" className="border-b border-border/70 bg-muted/40 px-5 py-20 sm:px-6 lg:px-10 lg:py-24" data-animate>
        <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[0.44fr_0.56fr] lg:items-center">
          <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-foreground sm:text-4xl text-balance">
            Uma comunidade de produtores também está no horizonte.
          </h2>
          <div className="space-y-4">
            <p className="max-w-[60ch] text-base leading-7 text-muted-foreground">
              A área de Comunidade prevê diretório regional, grupos por cultura e troca consentida de contatos entre produtores. O recurso segue em planejamento e será liberado em etapas futuras.
            </p>
            <p className="text-sm text-muted-foreground">
              Precisa de gestão completa de safra, estoque, frota e DRE?{" "}
              <Link href="/" className="font-semibold text-primary transition-colors duration-200 hover:underline">
                Conheça o DeepFarms Gestão
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {/* ═══════════ 6. CTA FINAL ═══════════ */}
      <section className="px-5 py-20 sm:px-6 lg:px-10 lg:py-24" data-animate>
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 rounded-sm bg-[#062116] p-8 text-white sm:p-12 lg:flex-row lg:items-center lg:p-16">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-[family-name:var(--font-outfit)] text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-white sm:text-4xl text-balance">
              Leve ferramentas úteis para o seu dia no campo.
            </h2>
            <p className="text-base leading-7 text-[#C9DBD2]">
              Gratuito para produtores. Acesse direto no navegador ou instale no seu celular sem cadastro obrigatório.
            </p>
          </div>

          <Button
            asChild
            size="lg"
            variant="default"
            className="h-11 shrink-0 rounded-sm border-white/20 bg-white px-6 text-sm font-semibold text-[#062116] hover:bg-white/92 hover:text-[#062116]"
          >
            <a
              href="https://agro.deepfarms.com.br"
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir aplicativo
              <ArrowRight className="ml-2 size-4" />
            </a>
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
                  DeepFarms Agro
                </span>
              </div>
              <p className="max-w-[30ch] text-sm leading-6 text-muted-foreground">
                Ferramentas gratuitas de clima, mercado e calculadoras rurais para o dia a dia no campo.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Aplicativo</h3>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <a
                    href="https://agro.deepfarms.com.br"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors duration-200 hover:text-primary"
                  >
                    Abrir DeepFarms Agro
                  </a>
                </li>
                <li>
                  <a href="#recursos" className="transition-colors duration-200 hover:text-primary">
                    Recursos e calculadoras
                  </a>
                </li>
                <li>
                  <a href="#telas" className="transition-colors duration-200 hover:text-primary">
                    Celular, tablet e desktop
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Plataforma</h3>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                <li>
                  <Link href="/" className="transition-colors duration-200 hover:text-primary">
                    DeepFarms Gestão Rural
                  </Link>
                </li>
                <li>
                  <Link href="/frota" className="transition-colors duration-200 hover:text-primary">
                    Gestão de frota
                  </Link>
                </li>
                <li>
                  <Link href="/demonstracao" className="transition-colors duration-200 hover:text-primary">
                    Agendar demonstração
                  </Link>
                </li>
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
            <div>Uso público gratuito · Calculadoras offline · PWA instalável</div>
            <div>© {new Date().getFullYear()} DeepFarms. Todos os direitos reservados.</div>
          </div>
        </div>
      </footer>

      <LandingAnimations />
    </main>
  );
}
