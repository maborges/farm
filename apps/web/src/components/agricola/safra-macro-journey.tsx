"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  History,
  Leaf,
  Lock,
  MinusCircle,
  RotateCcw,
  Satellite,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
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
  analisesSoloCount: number;
  orcamentoTotal: number | null;
  planosOperacionaisCount: number;
  estoqueProdutosAtivos: number;
  estoqueEntradasCount: number;
  estoqueSaidasCount: number;
  tarefasTotal: number;
  tarefasAbertas: number;
  operacoesCount: number;
  romaneiosCount: number;
  sacasColhidas: number;
  beneficiamentosCount: number;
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

interface MicroStepStatus {
  summary: string;
  done: boolean;
}

function formatCurrencyCompact(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
}

function getMicroStepSummary(
  stepId: string,
  metrics: SafraJourneyMetrics,
  statusAtual: string,
): MicroStepStatus {
  switch (stepId) {
    case "cultivos-areas":
      return metrics.cultivosCount > 0
        ? {
            summary: `${metrics.cultivosCount} cultivo(s) · ${metrics.areaTotalHa.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ha`,
            done: true,
          }
        : { summary: "Nenhum cultivo vinculado", done: false };
    case "analise-solo":
      return metrics.analisesSoloCount > 0
        ? {
            summary: `${metrics.analisesSoloCount} análise(s) de solo vinculada(s)`,
            done: true,
          }
        : { summary: "Nenhuma análise de solo vinculada", done: false };
    case "orcamento-safra":
      return metrics.orcamentoTotal !== null && metrics.orcamentoTotal > 0
        ? {
            summary: `Orçamento estimado de ${formatCurrencyCompact(metrics.orcamentoTotal)}`,
            done: true,
          }
        : { summary: "Orçamento ainda não estimado", done: false };
    case "planejamento-insumos":
      return metrics.planosOperacionaisCount > 0
        ? {
            summary: `${metrics.planosOperacionaisCount} plano(s) operacional(is) criado(s)`,
            done: true,
          }
        : { summary: "Nenhum plano operacional criado", done: false };
    case "comprar-insumos":
      if (metrics.estoqueEntradasCount > 0 || metrics.estoqueProdutosAtivos > 0) {
        return {
          summary: `${metrics.estoqueProdutosAtivos} produto(s) no estoque da safra`,
          done: true,
        };
      }
      if (metrics.despesaTotal > 0) {
        return {
          summary: `${formatCurrencyCompact(metrics.despesaTotal)} em despesas registradas`,
          done: true,
        };
      }
      return { summary: "Nenhuma compra ou entrada de insumo registrada", done: false };
    case "registrar-plantio":
      return metrics.operacoesCount > 0
        ? { summary: `${metrics.operacoesCount} operação(ões) lançada(s)`, done: true }
        : { summary: "Nenhuma operação de preparo/plantio lançada", done: false };
    case "conferir-estoque":
      return metrics.estoqueSaidasCount > 0
        ? {
            summary: `${metrics.estoqueSaidasCount} baixa(s) de estoque aplicada(s)`,
            done: true,
          }
        : { summary: "Nenhuma baixa de estoque registrada", done: false };
    case "operacoes-manejo":
      return metrics.operacoesCount > 0
        ? { summary: `${metrics.operacoesCount} operação(ões) lançada(s)`, done: true }
        : { summary: "Nenhuma operação de manejo lançada", done: false };
    case "despesas-safra":
      return metrics.despesaTotal > 0
        ? {
            summary: `${formatCurrencyCompact(metrics.despesaTotal)} em despesas`,
            done: true,
          }
        : { summary: "Nenhuma despesa vinculada", done: false };
    case "tarefas-campo":
      if (metrics.tarefasAbertas > 0) {
        return {
          summary: `${metrics.tarefasAbertas} tarefa(s) em aberto`,
          done: false,
        };
      }
      if (metrics.tarefasTotal > 0 || metrics.operacoesCount > 0) {
        return {
          summary:
            metrics.tarefasTotal > 0
              ? `${metrics.tarefasTotal} tarefa(s) concluída(s)`
              : "Sem tarefas pendentes",
          done: true,
        };
      }
      return {
        summary: "Nenhuma tarefa ou vistoria registrada",
        done: false,
      };
    case "romaneios-colheita":
      return metrics.romaneiosCount > 0
        ? {
            summary: `${metrics.romaneiosCount} romaneio(s) · ${metrics.sacasColhidas.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} sc`,
            done: true,
          }
        : { summary: "Nenhuma carga registrada", done: false };
    case "beneficiamento-armazenagem":
      return metrics.beneficiamentosCount > 0
        ? {
            summary: `${metrics.beneficiamentosCount} lote(s) beneficiado(s)`,
            done: true,
          }
        : { summary: "Nenhum beneficiamento registrado", done: false };
    case "vendas-receitas":
      return metrics.receitaTotal > 0
        ? {
            summary: `${formatCurrencyCompact(metrics.receitaTotal)} em receitas`,
            done: true,
          }
        : { summary: "Nenhuma venda lançada", done: false };
    case "dre-safra":
      if (statusAtual === "ENCERRADA") {
        return { summary: "Safra encerrada · DRE consolidado", done: true };
      }
      if (metrics.despesaTotal > 0 && metrics.receitaTotal > 0) {
        return { summary: "Despesas e receitas conciliadas no DRE", done: true };
      }
      if (metrics.despesaTotal > 0 || metrics.receitaTotal > 0) {
        return {
          summary: "Parcial: aguardando conciliar despesas e receitas",
          done: false,
        };
      }
      return { summary: "Aguardando despesas e receitas da safra", done: false };
    case "cenarios-equilibrio":
      return metrics.temCenarioBase
        ? { summary: "Cenário base ativo", done: true }
        : { summary: "Sem cenário simulado", done: false };
    default:
      return { summary: "Aguardando registro", done: false };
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
  const [dispensedIds, setDispensedIds] = useState<Set<string>>(() => new Set());

  const storageKey = `safra-journey-dispensados:${safraId}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) {
        setDispensedIds(new Set());
        return;
      }
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setDispensedIds(new Set(parsed.filter((item): item is string => typeof item === "string")));
      }
    } catch {
      setDispensedIds(new Set());
    }
  }, [storageKey]);

  const toggleDispensed = (stepId: string) => {
    setDispensedIds((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const selectedKey = manualKey ?? validParam ?? currentMacro.key;

  const stageSummaryMap = new Map(
    MACRO_STAGES.map((stage) => {
      const statuses = stage.microSteps.map((step) => {
        const status = getMicroStepSummary(step.id, metrics, statusAtual);
        const isDispensed = Boolean(step.optional && !status.done && dispensedIds.has(step.id));
        const isResolved = status.done || isDispensed;
        return { step, status, isDispensed, isResolved };
      });
      const resolvedCount = statuses.filter((item) => item.isResolved).length;
      const doneCount = statuses.filter((item) => item.status.done).length;
      const dispensedCount = statuses.filter((item) => item.isDispensed).length;
      const pendingCount = statuses.length - resolvedCount;
      return [
        stage.key,
        { statuses, resolvedCount, doneCount, dispensedCount, pendingCount },
      ];
    }),
  );

  const candidateStage =
    MACRO_STAGES.find((s) => s.key === selectedKey) ?? currentMacro;
  const activeStage =
    candidateStage.order > currentMacro.order ? currentMacro : candidateStage;
  const activeStageData = stageSummaryMap.get(activeStage.key)!;

  const firstPendingIndex = activeStageData.statuses.findIndex(
    (item) => !item.isResolved,
  );
  const stageProgressPct =
    activeStage.microSteps.length > 0
      ? Math.round(
          (activeStageData.resolvedCount / activeStage.microSteps.length) * 100,
        )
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
            Acompanhe o que já foi concluído, o que está pendente e dispense etapas opcionais que não se aplicam.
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
          const isCompletedStage = stage.order < currentMacro.order;
          const isCurrent = stage.order === currentMacro.order;
          const isLocked = stage.order > currentMacro.order;
          const isSelected = stage.key === activeStage.key;
          const summary = stageSummaryMap.get(stage.key)!;
          const allStepsResolved = summary.pendingCount === 0;

          return (
            <button
              key={stage.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              disabled={isLocked}
              title={isLocked ? "Avance a fase da safra para desbloquear esta etapa" : undefined}
              onClick={() => !isLocked && setManualKey(stage.key)}
              className={cn(
                "flex items-center gap-2.5 px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isLocked
                  ? "cursor-not-allowed opacity-50 text-muted-foreground"
                  : isSelected
                    ? "bg-card text-foreground border-b-2 border-b-emerald-600"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-sm text-[13px] font-semibold tabular-nums",
                  isCurrent
                    ? "bg-emerald-600 text-white"
                    : !isLocked && (isCompletedStage || allStepsResolved)
                      ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {isLocked ? (
                  <Lock className="size-3" />
                ) : isCompletedStage || allStepsResolved ? (
                  <Check className="size-3.5" />
                ) : (
                  stage.order
                )}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{stage.shortTitle}</p>
                <p
                  className={cn(
                    "text-[12px] truncate tabular-nums",
                    !isLocked && allStepsResolved
                      ? "text-emerald-700 dark:text-emerald-400"
                      : isCurrent
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-muted-foreground",
                  )}
                >
                  {isLocked
                    ? "Aguardando fase"
                    : `${summary.resolvedCount}/${stage.microSteps.length} ${
                        summary.pendingCount > 0
                          ? `· ${summary.pendingCount} pendente(s)`
                          : "· concluída"
                      }`}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Micro-Passos da Macro-Etapa selecionada */}
      <div className="p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">
              {activeStage.order}. {activeStage.title}
            </h3>
            <p className="text-sm text-muted-foreground max-w-2xl">
              {activeStage.producerSummary}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                {activeStageData.doneCount} concluído(s)
              </span>
              {activeStageData.dispensedCount > 0 && (
                <span className="text-muted-foreground font-medium">
                  · {activeStageData.dispensedCount} opcional(is) dispensado(s)
                </span>
              )}
              <span
                className={cn(
                  "font-medium",
                  activeStageData.pendingCount > 0
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-emerald-700 dark:text-emerald-400",
                )}
              >
                ·{" "}
                {activeStageData.pendingCount > 0
                  ? `${activeStageData.pendingCount} pendente(s)`
                  : "Todos os passos resolvidos"}
              </span>
            </div>
          </div>
          <div className="w-full sm:w-44 space-y-1 shrink-0">
            <div className="flex justify-between text-[13px] text-muted-foreground tabular-nums">
              <span>Progresso da etapa</span>
              <span className="font-medium text-foreground">
                {activeStageData.resolvedCount}/{activeStage.microSteps.length}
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
          {activeStageData.statuses.map(
            ({ step, status, isDispensed, isResolved }, idx) => {
              const isRecommendedNext = idx === firstPendingIndex;

              return (
                <div
                  key={step.id}
                  className={cn(
                    "p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between bg-card",
                    isRecommendedNext &&
                      "border-l-2 border-l-emerald-600 bg-emerald-500/[0.03]",
                    isDispensed && "bg-muted/20",
                  )}
                >
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold tabular-nums text-muted-foreground">
                        {activeStage.order}.{idx + 1}
                      </span>
                      <span
                        className={cn(
                          "text-sm font-medium",
                          isDispensed
                            ? "text-muted-foreground"
                            : "text-foreground",
                        )}
                      >
                        {step.title}
                      </span>

                      {status.done ? (
                        <Badge
                          variant="outline"
                          className="rounded-sm border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 gap-1 font-medium"
                        >
                          <CheckCircle2 className="size-3" />
                          Concluído
                        </Badge>
                      ) : isDispensed ? (
                        <Badge
                          variant="outline"
                          className="rounded-sm border-border bg-muted text-muted-foreground gap-1 font-medium"
                        >
                          <MinusCircle className="size-3" />
                          Dispensado (opcional)
                        </Badge>
                      ) : step.optional ? (
                        <Badge
                          variant="outline"
                          className="rounded-sm border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 gap-1 font-medium"
                        >
                          <Clock className="size-3" />
                          Opcional · Pendente
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="rounded-sm border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 gap-1 font-medium"
                        >
                          <Clock className="size-3" />
                          Pendente
                        </Badge>
                      )}

                      {isRecommendedNext && !isResolved && (
                        <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400">
                          · Recomendado agora
                        </span>
                      )}
                    </div>

                    <p
                      className={cn(
                        "text-[13px] font-medium",
                        status.done
                          ? "text-emerald-700 dark:text-emerald-400"
                          : isDispensed
                            ? "text-muted-foreground"
                            : "text-amber-700 dark:text-amber-400",
                      )}
                    >
                      {isDispensed
                        ? "Etapa opcional marcada como não aplicável pelo produtor"
                        : status.summary}
                    </p>

                    <p className="text-[13px] text-muted-foreground">
                      <span className="font-medium text-foreground/85">
                        Por quê:
                      </span>{" "}
                      {step.whyNow}
                    </p>
                    <p className="text-[13px] text-muted-foreground">
                      <span className="font-medium text-foreground/85">
                        O que precisa:
                      </span>{" "}
                      {step.whatYouNeed}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {step.optional && !status.done && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => toggleDispensed(step.id)}
                        className="rounded-sm text-muted-foreground"
                      >
                        {isDispensed ? (
                          <>
                            <RotateCcw className="mr-1.5 size-3.5" />
                            Reativar
                          </>
                        ) : (
                          <>
                            <MinusCircle className="mr-1.5 size-3.5" />
                            Dispensar (opcional)
                          </>
                        )}
                      </Button>
                    )}

                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className={cn(
                        "w-fit shrink-0 rounded-sm",
                        isRecommendedNext &&
                          !isResolved &&
                          "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white",
                      )}
                    >
                      <Link href={step.href(safraId)}>
                        <span>{step.actionLabel}</span>
                        <ArrowRight className="ml-1.5 size-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            },
          )}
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
            <span>
              Ferramentas técnicas da safra (Fenologia, NDVI, Caderno, Histórico)
            </span>
          </button>

          {showTechTools && (
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2 pt-3 border-t border-border/70">
              <Button
                asChild
                size="sm"
                variant="outline"
                className="justify-start rounded-sm"
              >
                <Link href={`/agricola/safras/${safraId}/caderno`}>
                  <BookOpen className="mr-1.5 size-3.5" />
                  Caderno
                </Link>
              </Button>
              <Button
                asChild
                size="sm"
                variant="outline"
                className="justify-start rounded-sm"
              >
                <Link href={`/agricola/safras/${safraId}/fenologia`}>
                  <Leaf className="mr-1.5 size-3.5" />
                  Fenologia
                </Link>
              </Button>
              <Button
                asChild
                size="sm"
                variant="outline"
                className="justify-start rounded-sm"
              >
                <Link href={`/agricola/safras/${safraId}/monitoramento`}>
                  <Bug className="mr-1.5 size-3.5" />
                  Pragas
                </Link>
              </Button>
              <Button
                asChild
                size="sm"
                variant="outline"
                className="justify-start rounded-sm"
              >
                <Link href={`/agricola/safras/${safraId}/ndvi`}>
                  <Satellite className="mr-1.5 size-3.5" />
                  NDVI
                </Link>
              </Button>
              <Button
                asChild
                size="sm"
                variant="outline"
                className="justify-start rounded-sm"
              >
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
