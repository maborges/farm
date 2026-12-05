"use client";

import { useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgroFeatureItem } from "@/components/landing/agro-data";

interface AgroFeatureExplorerProps {
  features: AgroFeatureItem[];
}

/**
 * Explorador interativo dos recursos do DeepFarms Agro com abas segmentadas
 * e exibição das capturas reais do aplicativo em moldura limpa.
 */
export function AgroFeatureExplorer({ features }: AgroFeatureExplorerProps) {
  const [selectedId, setSelectedId] = useState<string>(features[0]?.id ?? "");
  const active = features.find((item) => item.id === selectedId) ?? features[0];

  if (!active) return null;

  return (
    <div className="rounded-sm border border-border/80 bg-card text-card-foreground">
      {/* Connected segmented tab bar */}
      <div
        role="tablist"
        aria-label="Recursos do DeepFarms Agro"
        className="grid grid-cols-3 border-b border-border/80 bg-muted/40 sm:grid-cols-6"
      >
        {features.map((feature) => {
          const isSelected = feature.id === active.id;
          return (
            <button
              key={feature.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedId(feature.id)}
              className={cn(
                "border-b-2 px-3 py-3.5 text-center text-sm font-medium transition-[color,background-color,border-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                isSelected
                  ? "border-primary bg-card font-semibold text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              {feature.tabLabel}
            </button>
          );
        })}
      </div>

      {/* Active feature panel */}
      <div className="grid items-center gap-10 p-6 sm:p-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-foreground">
              {active.title}
            </h3>
            <p className="max-w-[56ch] text-base leading-7 text-muted-foreground">
              {active.description}
            </p>
          </div>

          <ul className="space-y-3 border-t border-border/70 pt-6">
            {active.points.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-base leading-7 text-foreground/90">
                <Check className="mt-1.5 size-4 shrink-0 text-primary" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex justify-center">
          <div className="w-full max-w-[260px] sm:max-w-[280px]">
            <div className="relative rounded-[2.25rem] border-[5px] border-[#1b2b22] bg-[#0c1610] p-1.5 shadow-xl shadow-black/25">
              <div
                aria-hidden="true"
                className="absolute left-1/2 top-3 z-10 h-1 w-12 -translate-x-1/2 rounded-full bg-black/60"
              />
              <div className="relative aspect-[340/760] w-full overflow-hidden rounded-[1.85rem] bg-black">
                <Image
                  key={active.imageFile}
                  src={active.imageFile}
                  alt={active.imageLabel}
                  fill
                  sizes="(max-width: 640px) 260px, 280px"
                  className="object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
