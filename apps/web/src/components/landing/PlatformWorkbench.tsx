"use client";

import { useState } from "react";
import { Check, ShieldCheck, Sprout, TrendingUp, Warehouse } from "lucide-react";
import { cn } from "@/lib/utils";

type WorkbenchTabId = "safra" | "estoque" | "dre" | "copiloto";

interface WorkbenchTab {
  id: WorkbenchTabId;
  label: string;
  heading: string;
  summary: string;
}

const tabs: WorkbenchTab[] = [
  {
    id: "safra",
    label: "Safra e talhões",
    heading: "Acompanhamento operacional por talhão",
    summary:
      "Cada aplicação, dose e hora-máquina nasce vinculada ao polígono georreferenciado da safra.",
  },
  {
    id: "estoque",
    label: "Estoque e campo",
    heading: "Saldo físico conferido com assinatura",
    summary:
      "Nenhuma baixa acontece por estimativa. Requisições e devoluções mantêm o almoxarifado auditável.",
  },
  {
    id: "dre",
    label: "DRE e margem",
    heading: "Resultado financeiro consolidado por hectare",
    summary:
      "Custos diretos, maquinário e despesas administrativas fecham em tempo real contra contratos de venda.",
  },
  {
    id: "copiloto",
    label: "Copiloto IA",
    heading: "Simulação de risco antes de comprometer a margem",
    summary:
      "Estresse o preço dos insumos e visualize imediatamente o impacto no ponto de equilíbrio da safra.",
  },
];

const plotRows = [
  { talhao: "Talhão Norte 04", cultura: "Soja Intacta", area: "420 ha", custoHa: "R$ 4.820", status: "GeoJSON EUDR validado" },
  { talhao: "Talhão Chapada 02", cultura: "Milho 2ª Safra", area: "310 ha", custoHa: "R$ 3.690", status: "Aplicação em andamento" },
  { talhao: "Talhão Serra Alta", cultura: "Café Arábica", area: "185 ha", custoHa: "R$ 11.450", status: "Passaporte SHA-256 ativo" },
];

const stockRows = [
  { insumo: "MAP 11-52-00", planejado: "48,0 t", retirado: "46,5 t", devolvido: "1,5 t", responsavel: "Assinado offline" },
  { insumo: "Glifosato 540", planejado: "1.200 L", retirado: "1.140 L", devolvido: "60 L", responsavel: "Assinado offline" },
  { insumo: "Semente Soja M6410", planejado: "540 sc", retirado: "540 sc", devolvido: "0 sc", responsavel: "Conferido no lote" },
];

const dreRows = [
  { conta: "Receita bruta contratada", valor: "R$ 9.480.000", perHa: "R$ 10.360/ha" },
  { conta: "Insumos aplicados (origem real)", valor: "R$ 3.910.000", perHa: "R$ 4.273/ha" },
  { conta: "Frota, diesel e manutenção", valor: "R$ 1.125.000", perHa: "R$ 1.230/ha" },
  { conta: "Margem operacional líquida", valor: "R$ 3.615.000", perHa: "R$ 3.951/ha" },
];

/**
 * Painel interativo de demonstração operacional da plataforma DeepFarms.
 * Utiliza abas conectadas e simulação interativa de sensibilidade de margem.
 */
export function PlatformWorkbench() {
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>("safra");
  const [fertilizerShock, setFertilizerShock] = useState<number>(15);

  const currentTab = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  const baseMarginPerHa = 3951;
  const impactPerHa = Math.round(fertilizerShock * 42);
  const simulatedMargin = baseMarginPerHa - impactPerHa;
  const breakEvenBags = (52 + fertilizerShock * 0.45).toFixed(1).replace(".", ",");

  return (
    <div className="rounded-sm border border-border/80 bg-card text-card-foreground">
      {/* Connected segmented tab bar */}
      <div
        role="tablist"
        aria-label="Visões da plataforma DeepFarms"
        className="grid grid-cols-2 border-b border-border/80 bg-muted/40 sm:grid-cols-4"
      >
        {tabs.map((tab) => {
          const isSelected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "border-b-2 px-4 py-3.5 text-left text-sm font-medium transition-[color,background-color,border-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:text-center",
                isSelected
                  ? "border-primary bg-card text-foreground font-semibold"
                  : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="p-6 sm:p-8">
        <div className="mb-6 flex flex-col gap-1 border-b border-border/70 pb-5">
          <h3 className="text-base font-semibold text-foreground">{currentTab.heading}</h3>
          <p className="text-sm leading-6 text-muted-foreground">{currentTab.summary}</p>
        </div>

        {activeTab === "safra" && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4 border-b border-border/70 pb-5 tabular-nums">
              <div>
                <div className="text-sm text-muted-foreground">Área monitorada</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-foreground sm:text-3xl">
                  915 ha
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Saldo confiável</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-primary sm:text-3xl">
                  98,7%
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Operações na safra</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-foreground sm:text-3xl">
                  1.248
                </div>
              </div>
            </div>

            <div className="divide-y divide-border/70">
              {plotRows.map((row) => (
                <div
                  key={row.talhao}
                  className="grid grid-cols-1 gap-2 py-3.5 text-sm sm:grid-cols-[1.4fr_1fr_0.8fr_1.3fr] sm:items-center tabular-nums"
                >
                  <div>
                    <div className="font-semibold text-foreground">{row.talhao}</div>
                    <div className="text-muted-foreground">{row.cultura}</div>
                  </div>
                  <div className="text-foreground">{row.area}</div>
                  <div className="font-semibold text-foreground">{row.custoHa}</div>
                  <div className="flex items-center gap-1.5 text-primary">
                    <ShieldCheck className="size-4 shrink-0" />
                    <span>{row.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "estoque" && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4 border-b border-border/70 pb-5 tabular-nums">
              <div>
                <div className="text-sm text-muted-foreground">Baixas auditadas</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-foreground sm:text-3xl">
                  100%
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Sobras devolvidas</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-primary sm:text-3xl">
                  R$ 48.200
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Divergência física</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-foreground sm:text-3xl">
                  0,2%
                </div>
              </div>
            </div>

            <div className="divide-y divide-border/70">
              {stockRows.map((row) => (
                <div
                  key={row.insumo}
                  className="grid grid-cols-1 gap-2 py-3.5 text-sm sm:grid-cols-[1.4fr_0.9fr_0.9fr_1.2fr] sm:items-center tabular-nums"
                >
                  <div className="flex items-center gap-2 font-semibold text-foreground">
                    <Warehouse className="size-4 shrink-0 text-primary" />
                    <span>{row.insumo}</span>
                  </div>
                  <div className="text-muted-foreground">Previsto: {row.planejado}</div>
                  <div className="text-foreground">Retirado: {row.retirado}</div>
                  <div className="flex items-center gap-1.5 text-primary">
                    <Check className="size-4 shrink-0" />
                    <span>{row.responsavel}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "dre" && (
          <div className="space-y-5">
            <div className="divide-y divide-border/70">
              {dreRows.map((row, index) => {
                const isLast = index === dreRows.length - 1;
                return (
                  <div
                    key={row.conta}
                    className={cn(
                      "flex flex-col justify-between gap-1 py-3.5 text-sm sm:flex-row sm:items-center tabular-nums",
                      isLast && "pt-4 font-semibold text-primary"
                    )}
                  >
                    <span className={cn(isLast ? "text-foreground font-semibold" : "text-muted-foreground")}>
                      {row.conta}
                    </span>
                    <div className="flex items-baseline gap-4">
                      <span className={cn("font-semibold", isLast ? "text-primary text-base" : "text-foreground")}>
                        {row.valor}
                      </span>
                      <span className="w-28 text-right text-muted-foreground">{row.perHa}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-2.5 border-t border-border/70 pt-4 text-sm text-muted-foreground">
              <TrendingUp className="size-4 shrink-0 text-primary" />
              <span>Rateio automático por centro de custo e safra, pronto para fechamento contábil.</span>
            </div>
          </div>
        )}

        {activeTab === "copiloto" && (
          <div className="space-y-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 text-sm">
                <label htmlFor="fertilizer-shock" className="font-semibold text-foreground">
                  Variação simulada no preço de fertilizantes
                </label>
                <span className="font-semibold text-primary tabular-nums">+{fertilizerShock}%</span>
              </div>
              <input
                id="fertilizer-shock"
                type="range"
                min={0}
                max={35}
                step={5}
                value={fertilizerShock}
                onChange={(e) => setFertilizerShock(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-primary"
              />
              <div className="flex justify-between text-sm text-muted-foreground tabular-nums">
                <span>Cenário base (0%)</span>
                <span>Estresse moderado (+15%)</span>
                <span>Estresse alto (+35%)</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-border/70 pt-5 sm:grid-cols-3 tabular-nums">
              <div>
                <div className="text-sm text-muted-foreground">Impacto estimado</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-foreground">
                  -R$ {impactPerHa}/ha
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Margem projetada</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-primary">
                  R$ {simulatedMargin.toLocaleString("pt-BR")}/ha
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Ponto de equilíbrio</div>
                <div className="mt-1 font-[family-name:var(--font-outfit)] text-2xl font-semibold text-foreground">
                  {breakEvenBags} sc/ha
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 border-t border-border/70 pt-4 text-sm text-muted-foreground">
              <Sprout className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                Recomendação do Copiloto: antecipar trava parcial de 30% do volume de MAP e revisar taxa variável nos talhões de maior resposta.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
