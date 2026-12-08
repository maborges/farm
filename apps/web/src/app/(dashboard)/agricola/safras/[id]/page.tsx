"use client";

import { useState, useMemo, use } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SafraTimeline } from "@/components/agricola/safra-timeline";
import { SafraChecklist } from "@/components/agricola/safra-checklist";
import { SafraCreateDialog } from "@/components/agricola/safra-create-dialog";
import { SafraMacroJourney } from "@/components/agricola/safra-macro-journey";
import { SafraSaudeProjecao } from "@/components/agricola/safra-saude-projecao";
import {
    ClipboardList, Pencil, AlertTriangle,
} from "lucide-react";
import { getSafraLabel } from "@/lib/safra-label";
import { useEstoqueMovimentacoes, useEstoqueSaldo } from "@/hooks/use-estoque";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Safra {
    id: string;
    tenant_id: string;
    ano_safra: string;
    cultura: string | null;
    status: string;
    observacoes: string | null;
    created_at: string;
    updated_at: string;
}

interface CultivoArea {
    id: string;
    area_id: string;
    area_ha: number;
    area_nome?: string;
    analise_solo_id?: string | null;
    analise_status?: string;
    regiao_analise?: string | null;
}

interface Cultivo {
    id: string;
    cultura: string;
    cultivar_id?: string | null;
    cultivar_nome: string | null;
    areas: CultivoArea[];
    sistema_plantio?: string | null;
    produtividade_meta_sc_ha?: number | null;
    consorciado: boolean;
    data_inicio: string | null;
    data_fim: string | null;
    status?: string;
}

interface AreaRural {
    id: string;
    nome: string;
    area_hectares: number | null;
    area_hectares_manual?: number | null;
}

interface CenarioListItem {
    id: string;
    nome: string;
    tipo: string;
    eh_base: boolean;
    status: string;
    area_total_ha: number | null;
    receita_bruta_total: number | null;
    custo_total: number | null;
    margem_contribuicao_total: number | null;
    resultado_liquido_total: number | null;
    ponto_equilibrio_sc_ha: number | null;
    calculado_em: string | null;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TAREFA_STATUS_ABERTOS = new Set(["PENDENTE_APROVACAO", "APROVADA", "EM_EXECUCAO"]);

const FASE_LABEL: Record<string, string> = {
    PLANEJADA: "Planejamento",
    PREPARO_SOLO: "Preparo Solo",
    PLANTIO: "Plantio",
    DESENVOLVIMENTO: "Desenvolvimento",
    COLHEITA: "Colheita",
    POS_COLHEITA: "Pós-Colheita",
    ENCERRADA: "Encerrada",
    CANCELADA: "Cancelada",
};

const FASE_COLOR: Record<string, string> = {
    PLANEJADA: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20",
    PREPARO_SOLO: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    PLANTIO: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    DESENVOLVIMENTO: "bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20",
    COLHEITA: "bg-yellow-500/10 text-yellow-700 dark:text-yellow-400 border-yellow-500/20",
    POS_COLHEITA: "bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/20",
    ENCERRADA: "bg-muted text-muted-foreground border-border",
    CANCELADA: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SafraDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const searchParams = useSearchParams();
    const initialStageParam = searchParams.get("etapa");
    const queryKey = ["safra", id];
    const [isEditOpen, setIsEditOpen] = useState(false);

    const { data: safra, isLoading } = useQuery<Safra>({
        queryKey,
        queryFn: () => apiFetch(`/safras/${id}`),
    });

    const { data: cultivos = [], isLoading: isLoadingCultivos } = useQuery<Cultivo[]>({
        queryKey: ["safra-cultivos", id],
        queryFn: () => apiFetch(`/safras/${id}/cultivos`),
        enabled: !!safra,
    });

    const { data: todasAreas = [] } = useQuery<AreaRural[]>({
        queryKey: ["areas-rurais-talhoes"],
        queryFn: () => apiFetch("/cadastros/areas-rurais?tipo=TALHAO"),
    });
    const areaRuralMap = useMemo(
        () => new Map(todasAreas.map((area) => [area.id, area])),
        [todasAreas],
    );

    const { data: tarefasSafra = [] } = useQuery<{ cultivo_area_id: string | null; origem: string; status: string }[]>({
        queryKey: ["safras", id, "tarefas"],
        queryFn: () => apiFetch(`/safras/${id}/tarefas`),
        enabled: !!safra,
    });
    const tarefasAbertas = tarefasSafra.filter((t) => TAREFA_STATUS_ABERTOS.has(t.status)).length;

    const { data: cenarios = [] } = useQuery<CenarioListItem[]>({
        queryKey: ["safra-cenarios-strip", id],
        queryFn: () => apiFetch(`/safras/${id}/cenarios`),
        enabled: !!safra && !["CANCELADA"].includes(safra.status),
        staleTime: 2 * 60 * 1000, // 2 min
    });

    const cenarioBase = cenarios.find((c) => c.eh_base && c.status === "ATIVO") ?? null;

    const { data: resumoFinanceiro } = useQuery<{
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
    }>({
        queryKey: ["safra-resumo-financeiro", id],
        queryFn: () => apiFetch(`/agricola/dashboard/safras/${id}/resumo-financeiro`),
        enabled: !!safra,
        retry: false,
    });

    const { data: orcamentoResumo } = useQuery<{
        previsto?: { custo_total?: number } | null;
        itens?: unknown[];
        total_planejado?: number;
        custo_total_planejado?: number;
    }>({
        queryKey: ["safra-orcamento-resumo", id],
        queryFn: () => apiFetch(`/agricola/planejamento/safras/${id}/orcamento`),
        enabled: !!safra,
        retry: false,
    });

    const { data: analisesSolo = [] } = useQuery<{ id: string; talhao_id: string }[]>({
        queryKey: ["analises-solo-safra-journey", id],
        queryFn: async () => {
            try {
                return await apiFetch<{ id: string; talhao_id: string }[]>("/analises-solo/", {
                    suppressErrorLog: true,
                });
            } catch {
                return [];
            }
        },
        enabled: !!safra,
        retry: false,
    });

    const { data: planosOperacionais = [] } = useQuery<{ status?: string }[]>({
        queryKey: ["safra-planos-operacionais-journey", id],
        queryFn: async () => {
            try {
                return await apiFetch<{ status?: string }[]>(`/agricola/planejamento-operacional/?safra_id=${id}`, {
                    suppressErrorLog: true,
                });
            } catch {
                return [];
            }
        },
        enabled: !!safra,
        retry: false,
    });

    const { data: beneficiamentos = [] } = useQuery<unknown[]>({
        queryKey: ["safra-beneficiamentos-journey", id],
        queryFn: async () => {
            try {
                return await apiFetch<unknown[]>(`/beneficiamento?safra_id=${id}`, {
                    suppressErrorLog: true,
                });
            } catch {
                return [];
            }
        },
        enabled: !!safra,
        retry: false,
    });

    const estoqueSaldo = useEstoqueSaldo(id);
    const estoqueMovimentacoes = useEstoqueMovimentacoes(id, { limit: 100, offset: 0 });

    const initialCultivos = useMemo(() => {
        return (cultivos ?? []).map(c => ({
            id: c.id,
            cultura: c.cultura,
            cultivar_id: c.cultivar_id ?? null,
            cultivar_nome: c.cultivar_nome,
            consorciado: c.consorciado ?? false,
            data_inicio: c.data_inicio,
            data_fim: c.data_fim,
            produtividade_meta_sc_ha: c.produtividade_meta_sc_ha ?? null,
            areas: c.areas
                .map((a) => ({
                    id: a.id,
                    area_id: a.area_id,
                    area_ha: a.area_ha,
                    analise_solo_id: a.analise_solo_id ?? null,
                    analise_status: a.analise_status ?? "NAO_SELECIONADA",
                    regiao_analise: a.regiao_analise ?? null,
                })),
        }));
    }, [cultivos]);

    const talhaoIdsDaSafra = useMemo(
        () => new Set(initialCultivos.flatMap((c) => c.areas.map((a) => a.area_id))),
        [initialCultivos],
    );

    if (isLoading || !safra) {
        return (
            <div className="p-6 space-y-6">
                <Skeleton className="h-10 w-72" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-48 w-full" />
            </div>
        );
    }

    const culturaAtual = initialCultivos[0]?.cultura ?? safra.cultura ?? null;
    const temCafe = initialCultivos.some(c => c.cultura?.toLowerCase().includes("caf")) ||
        safra.cultura?.toLowerCase().includes("caf");
    const areaTotal = initialCultivos.reduce((sum, c) =>
        sum + c.areas.reduce((s, a) => {
            const areaRural = areaRuralMap.get(a.area_id);
            return s + (areaRural?.area_hectares ?? areaRural?.area_hectares_manual ?? a.area_ha ?? 0);
        }, 0), 0);

    const metaTotalSacas = initialCultivos.reduce((sum, c) => {
        const areaCultivo = c.areas.reduce((s, a) => {
            const areaRural = areaRuralMap.get(a.area_id);
            return s + (areaRural?.area_hectares ?? areaRural?.area_hectares_manual ?? a.area_ha ?? 0);
        }, 0);
        return sum + areaCultivo * (c.produtividade_meta_sc_ha ?? 0);
    }, 0);

    const titulo = initialCultivos.length === 1
        ? `${initialCultivos[0].cultura} — Safra ${safra.ano_safra}`
        : initialCultivos.length > 1
            ? `Multi-cultivo — Safra ${safra.ano_safra}`
            : `Safra ${safra.ano_safra}`;

    const faseColorClass = FASE_COLOR[safra.status] ?? "bg-muted text-muted-foreground border-border";
    const fin = resumoFinanceiro?.financeiro ?? null;
    const orcamentoTotal =
        orcamentoResumo?.previsto?.custo_total ??
        orcamentoResumo?.total_planejado ??
        orcamentoResumo?.custo_total_planejado ??
        null;

    const analisesVinculadasCultivo = initialCultivos
        .flatMap((c) => c.areas)
        .filter((a) => Boolean(a.analise_solo_id) || (a.analise_status && a.analise_status !== "NAO_SELECIONADA"))
        .length;
    const analisesLista = Array.isArray(analisesSolo) ? analisesSolo : [];
    const analisesNosTalhoes = analisesLista.filter((a) => talhaoIdsDaSafra.has(a.talhao_id)).length;
    const analisesSoloCount = Math.max(analisesVinculadasCultivo, analisesNosTalhoes);
    const planosOperacionaisCount = Array.isArray(planosOperacionais)
        ? planosOperacionais.filter((p) => p?.status !== "CANCELADO").length
        : 0;
    const beneficiamentosCount = Array.isArray(beneficiamentos) ? beneficiamentos.length : 0;

    const movsEstoque = estoqueMovimentacoes.data?.movimentacoes ?? [];
    const estoqueEntradasCount = movsEstoque.filter((m) => m.tipo === "ENTRADA").length;
    const estoqueSaidasCount = movsEstoque.filter((m) => m.tipo === "SAIDA").length;
    const estoqueProdutosAtivos = estoqueSaldo.data?.total_produtos_ativos ?? 0;

    return (
        <div className="p-6 space-y-6">
            {/* Header */}
            <PageHeader
                title={titulo}
                icon={<ClipboardList className="text-primary" size={22} />}
                description={
                    initialCultivos.length === 1
                        ? `${initialCultivos[0].cultivar_nome ? initialCultivos[0].cultivar_nome + " · " : ""}${areaTotal > 0 ? areaTotal.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " ha" : ""}`
                        : initialCultivos.length > 1
                            ? `${initialCultivos.length} cultivos · ${areaTotal.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ha`
                            : "Nenhum cultivo cadastrado"
                }
                actions={
                    <div className="flex items-center gap-2 flex-wrap justify-end">
                        <span className={cn("text-xs font-medium px-2.5 py-1 rounded-sm border", faseColorClass)}>
                            {FASE_LABEL[safra.status] ?? safra.status}
                        </span>
                        {safra.status === "PLANEJADA" && (
                            <Button size="sm" variant="outline" onClick={() => setIsEditOpen(true)} disabled={isLoadingCultivos}>
                                <Pencil className="size-3.5 mr-1.5" /> Editar
                            </Button>
                        )}
                    </div>
                }
            />

            {/* Saúde e Projeção da Safra */}
            <SafraSaudeProjecao
                safraId={id}
                areaTotalHa={areaTotal}
                metaTotalSacas={metaTotalSacas}
                cenarioBase={cenarioBase}
                financeiro={fin}
                orcamentoTotal={orcamentoTotal}
            />

            {/* Sequência Operacional Guiada (5 Macro-Etapas → Micro-Passos) */}
            <SafraMacroJourney
                safraId={id}
                statusAtual={safra.status}
                initialStageParam={initialStageParam}
                metrics={{
                    cultivosCount: initialCultivos.length,
                    areaTotalHa: areaTotal,
                    analisesSoloCount,
                    orcamentoTotal,
                    planosOperacionaisCount,
                    estoqueProdutosAtivos,
                    estoqueEntradasCount,
                    estoqueSaidasCount,
                    tarefasTotal: tarefasSafra.length,
                    tarefasAbertas,
                    operacoesCount: fin?.total_operacoes ?? 0,
                    romaneiosCount: fin?.total_romaneios ?? 0,
                    sacasColhidas: fin?.total_sacas ?? 0,
                    beneficiamentosCount,
                    despesaTotal: fin?.despesa_total ?? 0,
                    receitaTotal: fin?.receita_total ?? 0,
                    temCenarioBase: Boolean(cenarioBase),
                }}
            />

            {/* Controle de Avanço de Fase (Timeline Técnica) */}
            <SafraTimeline
                safraId={id}
                statusAtual={safra.status}
                queryKey={queryKey}
            />

            <div className="flex flex-col gap-6 mt-2">
                {/* Checklist da fase atual */}
                {!["ENCERRADA", "CANCELADA"].includes(safra.status) && culturaAtual && (
                    <Card className="border-alert-warning-border shadow-sm">
                        <CardHeader className="pb-0 pt-4 px-4">
                            <CardTitle className="text-sm font-medium flex items-center gap-2 text-alert-warning-icon">
                                <AlertTriangle className="size-4" />
                                Precisa de atenção
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="px-4 pb-4 pt-4">
                            <SafraChecklist
                                safraId={id}
                                cultura={culturaAtual}
                                fase={safra.status}
                            />
                        </CardContent>
                    </Card>
                )}

            </div>

            {/* Observações */}
            {safra.observacoes && (
                <Card className="mt-6 rounded-sm shadow-xs border border-border/70">
                    <CardContent className="p-4">
                        <p className="text-xs font-medium text-muted-foreground mb-1.5">Observações</p>
                        <p className="text-sm">{safra.observacoes}</p>
                    </CardContent>
                </Card>
            )}

            {isEditOpen && (
                <SafraCreateDialog
                    open={isEditOpen}
                    onOpenChange={setIsEditOpen}
                    safraId={id}
                    initialSafra={{ ano_safra: safra.ano_safra }}
                    initialCultivos={initialCultivos}
                />
            )}
        </div>
    );
}
