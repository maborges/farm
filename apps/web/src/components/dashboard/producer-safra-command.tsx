"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Plus, Sprout } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { getSafraLabel } from "@/lib/safra-label";
import {
  MACRO_STAGES,
  getMacroStageForPhase,
} from "@/lib/safra-journey";
import { cn } from "@/lib/utils";

interface SafraListItem {
  id: string;
  ano_safra: string;
  cultura: string | null;
  status: string;
  updated_at: string;
}

interface SafraResumoFinanceiro {
  id: string;
  financeiro: {
    total_operacoes: number;
    custo_operacoes_total: number;
    custo_por_ha: number;
    total_romaneios: number;
    total_sacas: number;
    despesa_total: number;
    receita_total: number;
    lucro_bruto: number;
  };
}

interface CenarioResumo {
  id: string;
  nome: string;
  eh_base: boolean;
  status: string;
  receita_bruta_total: number | null;
  custo_total: number | null;
  resultado_liquido_total: number | null;
  ponto_equilibrio_sc_ha: number | null;
}

interface ProducerSafraCommandProps {
  isReady: boolean;
  canViewSafras: boolean;
  hasAgriculture: boolean;
  hasFinance: boolean;
  caixaAtual: number | null;
  aReceber: number | null;
  aPagar: number | null;
  onCreateSafra?: () => void;
}

function formatBRL(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
}

export function ProducerSafraCommand({
  isReady,
  canViewSafras,
  hasAgriculture,
  hasFinance,
  caixaAtual,
  aReceber,
  aPagar,
  onCreateSafra,
}: ProducerSafraCommandProps) {
  const [selectedSafraId, setSelectedSafraId] = useState<string | null>(null);

  const safrasQuery = useQuery<SafraListItem[]>({
    queryKey: ["dashboard-producer-safras"],
    queryFn: () => apiFetch<SafraListItem[]>("/safras/"),
    enabled: isReady && hasAgriculture && canViewSafras,
    staleTime: 60_000,
  });

  const activeSafras = useMemo(() => {
    const list = safrasQuery.data ?? [];
    return list.filter(
      (s) => s.status !== "ENCERRADA" && s.status !== "CANCELADA",
    );
  }, [safrasQuery.data]);

  const currentSafra = useMemo(() => {
    if (activeSafras.length === 0) return null;
    if (selectedSafraId) {
      const found = activeSafras.find((s) => s.id === selectedSafraId);
      if (found) return found;
    }
    return activeSafras[0];
  }, [activeSafras, selectedSafraId]);

  const resumoQuery = useQuery<SafraResumoFinanceiro>({
    queryKey: ["dashboard-safra-resumo", currentSafra?.id],
    queryFn: () =>
      apiFetch<SafraResumoFinanceiro>(
        `/agricola/dashboard/safras/${currentSafra!.id}/resumo-financeiro`,
      ),
    enabled: Boolean(currentSafra?.id),
    staleTime: 60_000,
    retry: false,
  });

  const cenariosQuery = useQuery<CenarioResumo[]>({
    queryKey: ["dashboard-safra-cenarios", currentSafra?.id],
    queryFn: () =>
      apiFetch<CenarioResumo[]>(`/safras/${currentSafra!.id}/cenarios`),
    enabled: Boolean(currentSafra?.id),
    staleTime: 120_000,
    retry: false,
  });

  if (!hasAgriculture || !canViewSafras) {
    return null;
  }

  if (safrasQuery.isLoading) {
    return (
      <section className="rounded-sm border border-border bg-card p-6 space-y-5">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-20 w-full" />
      </section>
    );
  }

  if (!currentSafra) {
    return (
      <section className="rounded-sm border border-border bg-card p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5 max-w-xl">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Comece sua primeira safra guiada
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              O sistema acompanha você em cinco etapas simples, do planejamento e compra de insumos até a colheita e o resultado financeiro da lavoura.
            </p>
          </div>
          {onCreateSafra ? (
            <Button
              size="sm"
              variant="outline"
              onClick={onCreateSafra}
              className="w-fit rounded-sm border-emerald-600/40 bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/20 dark:text-emerald-300"
            >
              <Plus className="mr-1.5 size-4" />
              Iniciar primeira safra
            </Button>
          ) : (
            <Button
              asChild
              size="sm"
              variant="outline"
              className="w-fit rounded-sm border-emerald-600/40 bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/20 dark:text-emerald-300"
            >
              <Link href="/agricola/safras">
                <Plus className="mr-1.5 size-4" />
                Iniciar primeira safra
              </Link>
            </Button>
          )}
        </div>
      </section>
    );
  }

  const currentMacro = getMacroStageForPhase(currentSafra.status);
  const cenarioBase =
    cenariosQuery.data?.find((c) => c.eh_base && c.status === "ATIVO") ?? null;
  const fin = resumoQuery.data?.financeiro;

  const custoRealizado =
    (fin?.despesa_total ?? 0) > 0
      ? fin!.despesa_total
      : fin?.custo_operacoes_total ?? 0;
  const custoPrevisto = cenarioBase?.custo_total ?? null;
  const custoPct =
    custoPrevisto !== null && custoPrevisto > 0
      ? Math.min(140, Math.round((custoRealizado / custoPrevisto) * 100))
      : null;

  const resultadoProjetado =
    cenarioBase?.resultado_liquido_total !== null &&
    cenarioBase?.resultado_liquido_total !== undefined
      ? cenarioBase.resultado_liquido_total
      : fin
        ? fin.receita_total - custoRealizado
        : null;

  const fonteResultado =
    cenarioBase?.resultado_liquido_total !== null &&
    cenarioBase?.resultado_liquido_total !== undefined
      ? "Projeção do cenário base"
      : "Parcial realizado (receita menos custo)";

  const primeiroMicro = currentMacro.microSteps[0];

  return (
    <section
      aria-label="Comando da safra ativa"
      className="rounded-sm border border-border bg-card overflow-hidden"
    >
      {/* Topo: Safra ativa + seletor + CTA único */}
      <div className="p-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-border/70">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <Sprout className="size-5 text-emerald-600 shrink-0" aria-hidden="true" />
            <h2 className="text-xl font-semibold tracking-tight text-foreground truncate">
              {getSafraLabel(currentSafra)}
            </h2>
            {activeSafras.length > 1 && (
              <Select
                value={currentSafra.id}
                onValueChange={setSelectedSafraId}
              >
                <SelectTrigger className="h-8 w-56 rounded-sm text-sm">
                  <SelectValue placeholder="Trocar safra ativa" />
                </SelectTrigger>
                <SelectContent>
                  {activeSafras.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {getSafraLabel(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            <span className="font-medium text-foreground">
              Etapa {currentMacro.order} de 5 — {currentMacro.title}:
            </span>{" "}
            {currentMacro.producerSummary}
          </p>
        </div>

        <Button
          asChild
          size="sm"
          variant="outline"
          className="w-fit shrink-0 rounded-sm border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
        >
          <Link href={`/agricola/safras/${currentSafra.id}`}>
            <span>Continuar safra: {currentMacro.shortTitle}</span>
            <ArrowRight className="ml-1.5 size-4" />
          </Link>
        </Button>
      </div>

      {/* Trilha das 5 Macro-Etapas */}
      <div className="px-6 py-4 bg-muted/25 border-b border-border/70">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {MACRO_STAGES.map((stage) => {
            const isCompleted = stage.order < currentMacro.order;
            const isCurrent = stage.order === currentMacro.order;
            return (
              <Link
                key={stage.key}
                href={`/agricola/safras/${currentSafra.id}?etapa=${stage.key}`}
                className={cn(
                  "group flex items-center gap-2.5 rounded-sm px-3 py-2 text-sm transition-colors duration-150",
                  isCurrent
                    ? "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 font-medium border border-emerald-500/30"
                    : isCompleted
                      ? "text-foreground/85 hover:bg-muted/60"
                      : "text-muted-foreground hover:bg-muted/50",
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
                <span className="truncate">{stage.shortTitle}</span>
              </Link>
            );
          })}
        </div>
        {primeiroMicro && (
          <p className="mt-3 text-[13px] text-muted-foreground">
            Próximo passo sugerido:{" "}
            <Link
              href={primeiroMicro.href(currentSafra.id)}
              className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-emerald-600"
            >
              {primeiroMicro.title}
            </Link>{" "}
            — {primeiroMicro.whyNow}
          </p>
        )}
      </div>

      {/* 3 Números Vitais do Negócio (divididos por linhas 1px, zero card-in-card) */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border/70">
        <div className="p-5 space-y-1">
          <p className="text-[13px] font-medium text-muted-foreground">
            Caixa atual da fazenda
          </p>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {hasFinance ? formatBRL(caixaAtual) : "Módulo não ativo"}
          </p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {hasFinance
              ? `${formatBRL(aReceber)} a receber · ${formatBRL(aPagar)} a pagar`
              : "Ative o financeiro para acompanhar o caixa"}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Custo da safra até agora
          </p>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {resumoQuery.isLoading ? "..." : formatBRL(custoRealizado)}
          </p>
          {custoPct !== null ? (
            <div className="space-y-1 pt-0.5">
              <div className="h-1.5 w-full rounded-sm bg-muted overflow-hidden">
                <div
                  className={cn(
                    "h-full transition-[width] duration-200",
                    custoPct > 100
                      ? "bg-rose-600"
                      : custoPct > 85
                        ? "bg-amber-500"
                        : "bg-emerald-600",
                  )}
                  style={{ width: `${Math.min(100, custoPct)}%` }}
                />
              </div>
              <p className="text-[13px] text-muted-foreground tabular-nums">
                {custoPct}% do previsto ({formatBRL(custoPrevisto)})
              </p>
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground tabular-nums">
              {fin?.total_operacoes ?? 0} operações registradas
            </p>
          )}
        </div>

        <div className="p-5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-muted-foreground">
              Resultado projetado da safra
            </p>
            <Link
              href={`/agricola/safras/${currentSafra.id}/financeiro`}
              className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Ver DRE
            </Link>
          </div>
          <p
            className={cn(
              "text-2xl font-semibold tracking-tight tabular-nums",
              resultadoProjetado === null
                ? "text-foreground"
                : resultadoProjetado >= 0
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400",
            )}
          >
            {resumoQuery.isLoading || cenariosQuery.isLoading
              ? "..."
              : formatBRL(resultadoProjetado)}
          </p>
          <p className="text-[13px] text-muted-foreground">{fonteResultado}</p>
        </div>
      </div>
    </section>
  );
}
