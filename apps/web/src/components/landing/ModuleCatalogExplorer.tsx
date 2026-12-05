"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CatalogModuleItem {
  id: string;
  nome: string;
  descricao: string;
  href?: string;
}

export interface CatalogCategoryGroup {
  key: string;
  label: string;
  summary: string;
  items: CatalogModuleItem[];
}

interface ModuleCatalogExplorerProps {
  categories: CatalogCategoryGroup[];
}

/**
 * Explorador interativo de módulos por categoria operacional.
 * Substitui muros extensos de cards repetitivos por navegação limpa em abas.
 */
export function ModuleCatalogExplorer({ categories }: ModuleCatalogExplorerProps) {
  const [selectedKey, setSelectedKey] = useState<string>(categories[0]?.key ?? "");
  const activeCategory = categories.find((cat) => cat.key === selectedKey) ?? categories[0];

  if (!activeCategory) return null;

  return (
    <div className="space-y-8">
      {/* Horizontal category selector */}
      <div
        role="tablist"
        aria-label="Categorias de módulos DeepFarms"
        className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border/80"
      >
        {categories.map((category) => {
          const isSelected = category.key === activeCategory.key;
          return (
            <button
              key={category.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedKey(category.key)}
              className={cn(
                "-mb-px border-b-2 pb-3 text-sm font-medium transition-[color,border-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                isSelected
                  ? "border-primary font-semibold text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {category.label}
            </button>
          );
        })}
      </div>

      {/* Active category header + module list */}
      <div className="grid gap-8 lg:grid-cols-[0.38fr_0.62fr] lg:items-start">
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-foreground">{activeCategory.label}</h3>
          <p className="max-w-[42ch] text-base leading-7 text-muted-foreground">
            {activeCategory.summary}
          </p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {activeCategory.items.length}{" "}
            {activeCategory.items.length === 1 ? "módulo incluído" : "módulos incluídos"} em todos os pacotes.
          </p>
        </div>

        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {activeCategory.items.map((mod) => (
            <div
              key={mod.id}
              className="border-t border-border/70 pt-4"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="text-base font-semibold text-foreground">{mod.nome}</h4>
                {mod.href && (
                  <Link
                    href={mod.href}
                    className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary transition-colors duration-200 hover:underline"
                  >
                    Ver módulo
                    <ArrowRight className="size-3.5" />
                  </Link>
                )}
              </div>
              <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{mod.descricao}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
