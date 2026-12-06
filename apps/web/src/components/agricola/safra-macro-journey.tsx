"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  History,
  Leaf,
  Bug,
  Satellite,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  MACRO_STAGES,
  type MacroStageKey,
  getMacroStageForPhase,
} from "@/lib/safra-journey";
import { cn } from "@/lib/utils";

export interface SafraJourneyMetrics {
  cultivosCount: number;
  areaTotalHa: number;
  tarefasAbertas: number;
  operacoesCount: number;
  romaneiosCount: number;
  sacasColhidas: number;
  despesaTotal: number;
  receitaTotal: number;
  temCenarioBase: boolean;
}

interface SafraMacroJourneyProps {
  safraId: string;
  statusAtual: string;
  initialStageParam?: string | null;
  metrics: SafraJourneyMetrics;
}

function getMicroStepSummary(
  stepId: string,
  metrics: SafraJourneyMetrics,
): { summary: string; done: boolean } | null {
  switch (stepId) {
    case "cultivos-areas":
      return metrics.cultivosCount > 0
        ? {
            summary: `${metrics.cultivosCount} cultivo(s) · ${metrics.areaTotalHa.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ha`,
            done: true,
          }
        : { summary: "Nenhum cultivo vinculado", done: false };
    case "registrar-plantio":
    case "operacoes-manejo":
      return metrics.operacoesCount > 0
        ? { summary: `${metrics.operacoesCount} operação(ões) lançada(s)`, done: true }
        : { summary: "Nenhuma operação lançada", done: false };
    case "despesas-safra":
      return metrics.despesaTotal > 0
        ? {
            summary: `${metrics.despesaTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })} em despesas`,
            done: true,
          }
        : { summary: "Nenhuma despesa vinculada", done: false };
    case "tarefas-campo":
      return {
        summary:
          metrics.tarefasAbertas > 0
            ? `${metrics.tarefasAbertas} tarefa(s) em aberto`
            : "Sem tarefas pendentes",
        done: metrics.tarefasAbertas === 0 && metrics.operacoesCount > 0,
      };
    case "romaneios-colheita":
      return metrics.romaneiosCount > 0
        ? {
            summary: `${metrics.romaneiosCount} romaneio(s) · ${metrics.sacasColhidas.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} sc`,
            done: true,
          }
        : { summary: "Nenhuma carga registrada", done: false };
    case "vendas-receitas":
      return metrics.receitaTotal > 0
        ? {
            summary: `${metrics.receitaTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })} em receitas`,
            done: true,
          }
        : { summary: "Nenhuma venda lançada", done: false };
    case "cenarios-equilibrio":
      return metrics.temCenarioBase
        ? { summary: "Cenário base ativo", done: true }
        : { summary: "Sem cenário simulado", done: false };
    default:
      return null;
  }
}

export function SafraMacroJourney({
  safraId,
  statusAtual,
  initialStageParam,
  metrics,
}: SafraMacroJourneyProps) {
  const currentMacro = getMacroStageForPhase(statusAtual);
  const validParam = MACRO_STAGES.find((s) => s.key === initialStageParam)?.key ?? null;

  const [manualKey, setManualKey] = useState<MacroStageKey | null>(null);
  const [showTechTools, setShowTechTools] = useState(false);

  const selectedKey = manualKey ?? validParam ?? currentMacro.key;

  const activeStage =
    MACRO_STAGES.find((s) => s.key === selectedKey) ?? currentMacro;

  const stepStatuses = activeStage.microSteps.map((step) =>
    getMicroStepSummary(step.id, metrics),
  );
  const firstPendingIndex = stepStatuses.findIndex((s) => !s || !s.done);
  const completedCount = stepStatuses.filter((s) => s?.done).length;
  const stageProgressPct =
    activeStage.microSteps.length > 0
      ? Math.round((completedCount / activeStage.microSteps.length) * 100)
      : 0;

  return (
    <section
      aria-label="Jornada operacional da safra"
      className="rounded-sm border border-border bg-card overflow-hidden"
    >
      {/* Cabeçalho da jornada */}
      <div className="px-5 py-4 border-b border-border/70 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Sequência operacional da safra
          </h2>
          <p className="text-[13px] text-muted-foreground">
            Clique em qualquer etapa para ver o passo a passo do que fazer e por quê.
          </p>
        </div>
        <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400">
          Etapa atual: {currentMacro.order} de 5 ({currentMacro.shortTitle})
        </span>
      </div>

      {/* Seletor das 5 Macro-Etapas */}
      <div
        role="tablist"
        aria-label="Macro-etapas da safra"
        className="grid grid-cols-2 sm:grid-cols-5 border-b border-border/70 bg-muted/20 divide-y sm:divide-y-0 sm:divide-x divide-border/70"
      >
        {MACRO_STAGES.map((stage) => {
          const isCompleted = stage.order < currentMacro.order;
          const isCurrent = stage.order === currentMacro.order;
          const isSelected = stage.key === activeStage.key;

          return (
            <button
              key={stage.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setManualKey(stage.key)}
              className={cn(
                "flex items-center gap-2.5 px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isSelected
                  ? "bg-card text-foreground border-b-2 border-b-emerald-600"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-sm text-[13px] font-semibold tabular-nums",
                  isCurrent
                    ? "bg-emerald-600 text-white"
                    : isCompleted
                      ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {isCompleted ? <Check className="size-3.5" /> : stage.order}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{stage.shortTitle}</p>
                {isCurrent && (
                  <p className="text-[13px] text-emerald-700 dark:text-emerald-400 truncate">
                    Em andamento
                  </p>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Micro-Passos da Macro-Etapa selecionada */}
      <div className="p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">
              {activeStage.order}. {activeStage.title}
            </h3>
            <p className="text-sm text-muted-foreground max-w-2xl">
              {activeStage.producerSummary}
            </p>
          </div>
          <div className="w-full sm:w-44 space-y-1 shrink-0">
            <div className="flex justify-between text-[13px] text-muted-foreground tabular-nums">
              <span>Progresso da etapa</span>
              <span className="font-medium text-foreground">
                {completedCount}/{activeStage.microSteps.length}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-sm bg-muted overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-[width] duration-200"
                style={{ width: `${stageProgressPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="divide-y divide-border/70 border border-border/70 rounded-sm overflow-hidden">
          {activeStage.microSteps.map((step, idx) => {
            const status = stepStatuses[idx];
            const isRecommendedNext = idx === firstPendingIndex;
            return (
              <div
                key={step.id}
                className={cn(
                  "p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between bg-card",
                  isRecommendedNext &&
                    "border-l-2 border-l-emerald-600 bg-emerald-500/[0.03]",
                )}
              >
                <div className="space-y-1 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold tabular-nums text-muted-foreground">
                      {activeStage.order}.{idx + 1}
                    </span>
                    <span className="text-sm font-medium text-foreground">
                      {step.title}
                    </span>
                    {isRecommendedNext && (
                      <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400">
                        · Recomendado agora
                      </span>
                    )}
                    {step.optional && (
                      <span className="text-[13px] text-muted-foreground">
                        (opcional)
                      </span>
                    )}
                    {status && (
                      <span
                        className={cn(
                          "text-[13px] font-medium",
                          status.done
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-amber-700 dark:text-amber-400",
                        )}
                      >
                        · {status.summary}
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    <span className="font-medium text-foreground/85">Por quê:</span>{" "}
                    {step.whyNow}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    <span className="font-medium text-foreground/85">O que precisa:</span>{" "}
                    {step.whatYouNeed}
                  </p>
                </div>

                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className={cn(
                    "w-fit shrink-0 rounded-sm",
                    isRecommendedNext &&
                      "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white",
                  )}
                >
                  <Link href={step.href(safraId)}>
                    <span>{step.actionLabel}</span>
                    <ArrowRight className="ml-1.5 size-3.5" />
                  </Link>
                </Button>
              </div>
            );
          })}
        </div>

        {/* Progressive Disclosure: Ferramentas Técnicas */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowTechTools((prev) => !prev)}
            className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground transition-colors duration-150"
          >
            <ChevronDown
              className={cn(
                "size-4 transition-transform duration-150",
                showTechTools && "rotate-180",
              )}
            />
            <span>Ferramentas técnicas da safra (Fenologia, NDVI, Caderno, Histórico)</span>
          </button>

          {showTechTools && (
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 pt-3 border-t border-border/70">
              <Button asChild size="sm" variant="outline" className="justify-start rounded-sm">
                <Link href={`/agricola/safras/${safraId}/caderno`}>
                  <BookOpen className="mr-1.5 size-3.5" />
                  Caderno
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="justify-start rounded-sm">
                <Link href={`/agricola/safras/${safraId}/fenologia`}>
                  <Leaf className="mr-1.5 size-3.5" />
                  Fenologia
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="justify-start rounded-sm">
                <Link href={`/agricola/safras/${safraId}/monitoramento`}>
                  <Bug className="mr-1.5 size-3.5" />
                  Pragas
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="justify-start rounded-sm">
                <Link href={`/agricola/safras/${safraId}/ndvi`}>
                  <Satellite className="mr-1.5 size-3.5" />
                  NDVI
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="justify-start rounded-sm">
                <Link href={`/agricola/safras/${safraId}/historico`}>
                  <History className="mr-1.5 size-3.5" />
                  Histórico
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
