"use client";

import { useState } from "react";
import Link from "next/link";
import { BarChart2, DollarSign, SlidersHorizontal, TrendingUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface SafraCenarioBaseData {
  id: string;
  nome: string;
  receita_bruta_total: number | null;
  custo_total: number | null;
  margem_contribuicao_total: number | null;
  resultado_liquido_total: number | null;
  ponto_equilibrio_sc_ha: number | null;
}

export interface SafraFinanceiroResumoData {
  custo_operacoes_total: number;
  custo_por_ha: number;
  total_sacas: number;
  despesa_total: number;
  receita_total: number;
  lucro_bruto: number;
}

interface SafraSaudeProjecaoProps {
  safraId: string;
  areaTotalHa: number;
  metaTotalSacas: number;
  cenarioBase: SafraCenarioBaseData | null;
  financeiro: SafraFinanceiroResumoData | null;
  orcamentoTotal?: number | null;
}

function fmtBRL(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
}

export function SafraSaudeProjecao({
  safraId,
  areaTotalHa,
  metaTotalSacas,
  cenarioBase,
  financeiro,
  orcamentoTotal,
}: SafraSaudeProjecaoProps) {
  const jaGastei =
    (financeiro?.despesa_total ?? 0) > 0
      ? financeiro!.despesa_total
      : financeiro?.custo_operacoes_total ?? 0;

  const custoPrevisto =
    cenarioBase?.custo_total ??
    (orcamentoTotal && orcamentoTotal > 0 ? orcamentoTotal : null);

  const receitaBase =
    cenarioBase?.receita_bruta_total ??
    ((financeiro?.receita_total ?? 0) > 0 ? financeiro!.receita_total : null);

  const defaultProdScHa =
    areaTotalHa > 0 && metaTotalSacas > 0
      ? Math.round(metaTotalSacas / areaTotalHa)
      : 60;

  const defaultPrecoSc =
    receitaBase && metaTotalSacas > 0
      ? Math.round(receitaBase / metaTotalSacas)
      : 120;

  const [showSimulator, setShowSimulator] = useState(false);
  const [simProdScHa, setSimProdScHa] = useState<number>(defaultProdScHa);
  const [simPrecoSc, setSimPrecoSc] = useState<number>(defaultPrecoSc);

  const custoReferencia = custoPrevisto ?? (jaGastei > 0 ? jaGastei : 0);

  const receitaExibida = showSimulator && areaTotalHa > 0
    ? areaTotalHa * simProdScHa * simPrecoSc
    : receitaBase;

  const resultadoProjetado = showSimulator
    ? (receitaExibida ?? 0) - custoReferencia
    : cenarioBase?.resultado_liquido_total ??
      (receitaBase !== null ? receitaBase - jaGastei : null);

  const resultadoPositivo = (resultadoProjetado ?? 0) >= 0;

  const pontoEquilibrioScHa = showSimulator
    ? areaTotalHa > 0 && simPrecoSc > 0 && custoReferencia > 0
      ? custoReferencia / (areaTotalHa * simPrecoSc)
      : null
    : cenarioBase?.ponto_equilibrio_sc_ha ??
      (areaTotalHa > 0 && defaultPrecoSc > 0 && custoReferencia > 0
        ? custoReferencia / (areaTotalHa * defaultPrecoSc)
        : null);

  const margemPct =
    receitaExibida && receitaExibida > 0 && resultadoProjetado !== null
      ? (resultadoProjetado / receitaExibida) * 100
      : null;

  const orcamentoPct =
    custoPrevisto && custoPrevisto > 0
      ? Math.min(140, Math.round((jaGastei / custoPrevisto) * 100))
      : null;

  const prodRef = showSimulator ? simProdScHa : defaultProdScHa;
  const breakEvenRatio =
    pontoEquilibrioScHa && prodRef > 0
      ? Math.min(100, Math.max(4, Math.round((pontoEquilibrioScHa / prodRef) * 100)))
      : null;

  return (
    <section
      aria-label="Saúde e projeção financeira da safra"
      className="rounded-sm border border-border bg-card overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-border/70 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Saúde e projeção da safra
          </h2>
          <p className="text-[13px] text-muted-foreground">
            {showSimulator
              ? "Modo simulação ativo — ajuste produtividade e preço para testar o resultado."
              : "Acompanhamento automático do quanto você já gastou e da projeção de resultado."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowSimulator((prev) => !prev)}
            className={cn(
              "rounded-sm transition-colors duration-150",
              showSimulator && "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
            )}
          >
            <SlidersHorizontal className="mr-1.5 size-3.5" />
            {showSimulator ? "Fechar simulador" : "Simular e se..."}
          </Button>
          <Button asChild size="sm" variant="outline" className="rounded-sm">
            <Link href={`/agricola/safras/${safraId}/financeiro`}>
              <DollarSign className="mr-1.5 size-3.5" />
              DRE e Financeiro
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="rounded-sm">
            <Link href={`/agricola/safras/${safraId}/cenarios`}>
              <BarChart2 className="mr-1.5 size-3.5" />
              Cenários completos
            </Link>
          </Button>
        </div>
      </div>

      {/* Simulador Rápido Interativo */}
      {showSimulator && (
        <div className="px-5 py-4 bg-emerald-500/[0.04] border-b border-border/70 grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="sim-prod" className="text-[13px] font-medium">
                Produtividade esperada (sc/ha)
              </Label>
              <Input
                id="sim-prod"
                type="number"
                min={1}
                max={300}
                value={simProdScHa}
                onChange={(e) => setSimProdScHa(Math.max(1, Number(e.target.value) || 1))}
                className="h-7 w-24 text-right text-sm tabular-nums rounded-sm"
              />
            </div>
            <input
              type="range"
              aria-label="Ajustar produtividade esperada"
              min={10}
              max={160}
              value={Math.min(160, Math.max(10, simProdScHa))}
              onChange={(e) => setSimProdScHa(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="sim-preco" className="text-[13px] font-medium">
                Preço de venda da saca (R$/sc)
              </Label>
              <Input
                id="sim-preco"
                type="number"
                min={1}
                max={5000}
                value={simPrecoSc}
                onChange={(e) => setSimPrecoSc(Math.max(1, Number(e.target.value) || 1))}
                className="h-7 w-24 text-right text-sm tabular-nums rounded-sm"
              />
            </div>
            <input
              type="range"
              aria-label="Ajustar preço esperado da saca"
              min={30}
              max={2000}
              step={5}
              value={Math.min(2000, Math.max(30, simPrecoSc))}
              onChange={(e) => setSimPrecoSc(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* 4 Colunas divididas por linhas 1px */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
        <div className="p-5 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Já gastei (realizado)
          </p>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {fmtBRL(jaGastei)}
          </p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {areaTotalHa > 0
              ? `${fmtBRL(jaGastei / areaTotalHa)} / ha`
              : "Sem área definida"}
          </p>
          {orcamentoPct !== null && (
            <div className="pt-1 space-y-1">
              <div className="h-1.5 w-full rounded-sm bg-muted overflow-hidden">
                <div
                  className={cn(
                    "h-full transition-[width] duration-200",
                    orcamentoPct > 100
                      ? "bg-rose-600"
                      : orcamentoPct > 85
                        ? "bg-amber-500"
                        : "bg-emerald-600",
                  )}
                  style={{ width: `${Math.min(100, orcamentoPct)}%` }}
                />
              </div>
              <p className="text-[13px] text-muted-foreground tabular-nums">
                {orcamentoPct}% do previsto
              </p>
            </div>
          )}
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Previsto gastar (orçado)
          </p>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {fmtBRL(custoPrevisto)}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {custoPrevisto !== null
              ? cenarioBase
                ? "Baseado no cenário ativo"
                : "Baseado no orçamento"
              : "Orçamento ainda não definido"}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Receita projetada
          </p>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {fmtBRL(receitaExibida)}
          </p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {showSimulator
              ? `${simProdScHa} sc/ha × ${fmtBRL(simPrecoSc)}/sc`
              : (financeiro?.total_sacas ?? 0) > 0
                ? `${financeiro!.total_sacas.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} sc colhidas`
                : metaTotalSacas > 0
                  ? `Meta: ${metaTotalSacas.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} sc`
                  : "Use o simulador acima"}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-[13px] font-medium text-muted-foreground">
            Resultado projetado
          </p>
          <div className="flex items-baseline gap-2">
            <p
              className={cn(
                "text-2xl font-semibold tracking-tight tabular-nums",
                resultadoProjetado === null
                  ? "text-foreground"
                  : resultadoPositivo
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400",
              )}
            >
              {fmtBRL(resultadoProjetado)}
            </p>
            {margemPct !== null && (
              <span
                className={cn(
                  "text-[13px] font-medium tabular-nums",
                  resultadoPositivo
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400",
                )}
              >
                ({margemPct.toFixed(1)}%)
              </span>
            )}
          </div>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {areaTotalHa > 0 && resultadoProjetado !== null
              ? `${fmtBRL(resultadoProjetado / areaTotalHa)} / ha`
              : "Aguardando estimativa"}
          </p>
        </div>
      </div>

      {/* Termômetro de Ponto de Equilíbrio */}
      {pontoEquilibrioScHa !== null && (
        <div className="px-5 py-3.5 border-t border-border/70 bg-muted/20 space-y-2">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between text-[13px]">
            <span className="font-medium text-foreground">
              Ponto de equilíbrio:{" "}
              <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {pontoEquilibrioScHa.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} sc/ha
              </span>{" "}
              para pagar os custos
            </span>
            {prodRef > 0 && (
              <span className="text-muted-foreground tabular-nums">
                Meta atual: {prodRef} sc/ha
              </span>
            )}
          </div>
          {breakEvenRatio !== null && (
            <div className="h-2 w-full rounded-sm bg-emerald-500/20 overflow-hidden flex">
              <div
                className="h-full bg-amber-500/80"
                style={{ width: `${breakEvenRatio}%` }}
                title="Volume necessário para cobrir custos"
              />
            </div>
          )}
        </div>
      )}

      {/* Orientação contextual quando ainda não tem cenário salvo */}
      {!cenarioBase && !showSimulator && pontoEquilibrioScHa === null && (
        <div className="px-5 py-3 border-t border-border/70 bg-muted/20 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <TrendingUp className="size-4 text-emerald-600 shrink-0" />
            <span>
              Clique em <strong>Simular e se...</strong> acima para testar produtividade e preço, ou preencha seu orçamento.
            </span>
          </div>
          <Button asChild size="sm" variant="outline" className="w-fit rounded-sm">
            <Link href={`/agricola/safras/${safraId}/orcamento`}>
              Estimar orçamento
            </Link>
          </Button>
        </div>
      )}
    </section>
  );
}
