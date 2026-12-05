"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ExternalLink, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/landing/ThemeToggle";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  isRoute?: boolean;
}

const gestaoNavLinks: NavItem[] = [
  { href: "#plataforma", label: "Plataforma" },
  { href: "#fluxo", label: "Fluxo operacional" },
  { href: "#modulos", label: "Módulos" },
  { href: "#conformidade", label: "Conformidade" },
  { href: "#planos", label: "Planos" },
  { href: "/agro", label: "Agro Ferramentas", isRoute: true },
];

const agroNavLinks: NavItem[] = [
  { href: "#recursos", label: "Recursos" },
  { href: "#telas", label: "Telas" },
  { href: "#acesso", label: "Acesso flexível" },
  { href: "#comunidade", label: "Comunidade" },
  { href: "/", label: "Gestão Rural", isRoute: true },
];

interface LandingHeaderProps {
  variant?: "gestao" | "agro";
}

/**
 * Cabeçalho fixo em linha única compartilhado pelas landing pages (Gestão e Agro).
 * Inicia transparente sobre o hero e ganha superfície sólida limpa ao rolar.
 */
export function LandingHeader({ variant = "gestao" }: LandingHeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAgro = variant === "agro";
  const navLinks = isAgro ? agroNavLinks : gestaoNavLinks;

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 36);
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-40 border-b transition-[background-color,border-color,color,backdrop-filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
        scrolled || mobileOpen
          ? "border-border/70 bg-background/94 text-foreground backdrop-blur-md"
          : "border-transparent bg-transparent text-white"
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-6 lg:px-10">
        {/* Brand wordmark */}
        <Link
          href={isAgro ? "/agro" : "/"}
          className="flex shrink-0 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="flex size-8 items-center justify-center">
            <Image
              src={scrolled || mobileOpen ? "/logos/deepfarms-mark.svg" : "/logos/deepfarms-mark-negative.svg"}
              alt={isAgro ? "DeepFarms Agro" : "DeepFarms"}
              width={32}
              height={32}
              className="size-full object-contain"
              priority
            />
          </span>
          <span
            className={cn(
              "font-[family-name:var(--font-outfit)] text-xl font-semibold tracking-[-0.02em] transition-colors duration-200",
              scrolled || mobileOpen ? "text-foreground" : "text-white"
            )}
          >
            {isAgro ? "DeepFarms Agro" : "DeepFarms"}
          </span>
        </Link>

        {/* Desktop navigation */}
        <nav
          aria-label="Navegação principal"
          className="hidden items-center gap-7 lg:flex"
        >
          {navLinks.map((item) =>
            item.isRoute ? (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "text-sm font-medium transition-colors duration-200",
                  scrolled
                    ? "text-muted-foreground hover:text-foreground"
                    : "text-white/85 hover:text-white"
                )}
              >
                {item.label}
              </Link>
            ) : (
              <a
                key={item.href}
                href={item.href}
                className={cn(
                  "text-sm font-medium transition-colors duration-200",
                  scrolled
                    ? "text-muted-foreground hover:text-foreground"
                    : "text-white/85 hover:text-white"
                )}
              >
                {item.label}
              </a>
            )
          )}
        </nav>

        {/* Desktop actions */}
        <div className="hidden items-center gap-2.5 lg:flex">
          <div className={cn(!scrolled && "[&_button]:border-white/25 [&_button]:bg-white/10 [&_button]:text-white [&_button]:hover:bg-white/20 [&_button]:hover:text-white")}>
            <ThemeToggle />
          </div>
          {!isAgro && (
            <Link
              href="/login"
              className={cn(
                "px-3 py-1.5 text-sm font-medium transition-colors duration-200",
                scrolled
                  ? "text-foreground/85 hover:text-primary"
                  : "text-white/90 hover:text-white"
              )}
            >
              Entrar
            </Link>
          )}
          <Button
            asChild
            size="sm"
            variant={scrolled ? "default" : "outline"}
            className={cn(
              "h-9 rounded-sm px-4 text-sm font-medium",
              !scrolled &&
                "border-white/35 bg-white text-[#062116] hover:border-white hover:bg-white/90 hover:text-[#062116]"
            )}
          >
            {isAgro ? (
              <a
                href="https://agro.deepfarms.com.br"
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir aplicativo
                <ExternalLink className="ml-1.5 size-3.5" />
              </a>
            ) : (
              <Link href="/register" data-track-event="nav_register_click">
                Começar grátis
                <ArrowRight className="ml-1.5 size-3.5" />
              </Link>
            )}
          </Button>
        </div>

        {/* Mobile controls */}
        <div className="flex items-center gap-2 lg:hidden">
          <div className={cn(!(scrolled || mobileOpen) && "[&_button]:border-white/25 [&_button]:bg-white/10 [&_button]:text-white")}>
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Fechar menu" : "Abrir menu"}
            className={cn(
              "inline-flex size-9 items-center justify-center rounded-sm border transition-colors duration-200",
              scrolled || mobileOpen
                ? "border-border bg-background text-foreground"
                : "border-white/25 bg-white/10 text-white"
            )}
          >
            {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="border-t border-border/70 bg-background px-5 py-5 text-foreground lg:hidden">
          <nav aria-label="Menu móvel" className="flex flex-col gap-3">
            {navLinks.map((item) =>
              item.isRoute ? (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="py-1.5 text-base font-medium text-foreground/90 transition-colors duration-200 hover:text-primary"
                >
                  {item.label}
                </Link>
              ) : (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="py-1.5 text-base font-medium text-foreground/90 transition-colors duration-200 hover:text-primary"
                >
                  {item.label}
                </a>
              )
            )}
            <div className="mt-3 flex flex-col gap-2.5 border-t border-border/70 pt-4">
              {!isAgro && (
                <Button asChild variant="outline" size="sm" className="h-10 w-full rounded-sm text-sm">
                  <Link href="/login" onClick={() => setMobileOpen(false)}>
                    Entrar
                  </Link>
                </Button>
              )}
              <Button asChild variant="default" size="sm" className="h-10 w-full rounded-sm text-sm font-medium">
                {isAgro ? (
                  <a
                    href="https://agro.deepfarms.com.br"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMobileOpen(false)}
                  >
                    Abrir aplicativo
                    <ExternalLink className="ml-1.5 size-3.5" />
                  </a>
                ) : (
                  <Link href="/register" onClick={() => setMobileOpen(false)} data-track-event="nav_register_click">
                    Começar grátis
                    <ArrowRight className="ml-1.5 size-3.5" />
                  </Link>
                )}
              </Button>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
