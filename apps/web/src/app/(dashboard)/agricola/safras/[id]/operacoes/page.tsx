"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogBody } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useForm, Controller, useFieldArray } from "react-hook-form";
import { toast } from "sonner";
import { Plus, DollarSign, Layers, BarChart2, Activity, CheckCircle2, XCircle, Pencil, ClipboardList, Sprout, Trash2, HelpCircle, RotateCcw, Lock } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { getSafraLabel } from "@/lib/safra-label";

const FASES = [
    { key: "PLANEJADA",       label: "Planejamento" },
    { key: "PREPARO_SOLO",    label: "Preparo Solo" },
    { key: "PLANTIO",         label: "Plantio" },
    { key: "DESENVOLVIMENTO", label: "Desenvolvimento" },
    { key: "COLHEITA",        label: "Colheita" },
    { key: "POS_COLHEITA",    label: "Pós-Colheita" },
    { key: "ENCERRADA",       label: "Encerrada" },
];

interface Cultivo {
    id: string;
    cultura: string | null;
    cultivar_nome: string | null;
    areas?: Array<{ area_id: string }>;
}

interface TipoOperacao {
    id: string;
    tipo_operacao: string;
    fases_permitidas: string[];
    descricao?: string | null;
}

interface FaseKPI {
    fase: string;
    total_operacoes: number;
    custo_total: number;
    custo_por_ha: number;
    area_total_ha: number;
}

interface ResumoFase {
    safra_id: string;
    fases: FaseKPI[];
    custo_total_safra: number;
}

interface Operacao {
    id: string;
    talhao_id: string;
    tipo: string;
    subtipo: string | null;
    descricao: string;
    fase_safra: string | null;
    data_realizada: string;
    area_aplicada_ha: number | null;
    custo_total: number;
    custo_por_ha: number;
    status: string;
    insumos: Array<{
        id: string;
        produto_id: string;
        dose_por_ha: number;
        unidade: string;
    }>;
}

interface OperacaoUpdateForm {
    tipo: string;
    descricao: string;
    data_realizada: string;
    fase_safra: string;
    area_aplicada_ha: string;
    custo_total: string;
    insumos: InsumoCreateForm[];
}

interface Safra {
    id: string;
    cultura: string | null;
    ano_safra: string;
    status: string;
}

interface AreaRural {
    id: string;
    nome: string;
    unidade_produtiva_id: string;
    area_hectares: number | null;
    area_hectares_manual?: number | null;
}

interface PessoaRelacionamento {
    id: string;
    unidade_produtiva_id: string | null;
    ativo_desde?: string | null;
    ativo_ate?: string | null;
    tipo: {
        id: string;
        codigo: string;
        nome: string;
    };
}

interface Pessoa {
    id: string;
    tipo: "PF" | "PJ";
    nome_exibicao: string;
    relacionamentos: PessoaRelacionamento[];
}

interface Equipamento {
    id: string;
    nome: string;
    tipo: string;
    marca?: string;
    modelo?: string;
    status: string;
}

interface Produto {
    id: string;
    nome: string;
    unidade_medida?: string | null;
}

interface InsumoCreateForm {
    produto_id: string;
    dose_por_ha: number;
    unidade: string;
}

interface OperacaoCreateForm {
    talhao_id: string;
    tipo: string;
    descricao: string;
    data_realizada: string;
    fase_safra: string;
    area_aplicada_ha: string;
    custo_total: string;
    cultivo_id: string;
    hora_inicio: string;
    hora_fim: string;
    maquina_id: string;
    implemento: string;
    operador_id: string;
    observacoes: string;
    status: "REALIZADA" | "PLANEJADA" | "ESTORNADA";
    insumos: InsumoCreateForm[];
}

interface PreviewLote {
    lote_id: string;
    numero_lote: string;
    quantidade_consumida: number;
    custo_unitario: number;
    custo_total: number;
}

interface PreviewInsumo {
    produto_id: string;
    produto_nome: string;
    unidade: string;
    quantidade_necessaria: number;
    saldo_disponivel: number;
    saldo_apos_baixa: number;
    estoque_suficiente: boolean;
    custo_estimado: number;
    lotes: PreviewLote[];
}

interface PreviewExecucao {
    area_aplicada_ha: number;
    custo_insumos_estimado: number;
    custo_adicional: number;
    custo_total_estimado: number;
    custo_por_ha_estimado: number;
    estoque_suficiente: boolean;
    insumos: PreviewInsumo[];
}

function FieldHelp({ text }: { text: string }) {
    return (
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        className="inline-flex items-center text-muted-foreground hover:text-foreground focus:outline-none"
                        aria-label="Ajuda"
                    >
                        <HelpCircle className="size-3.5" />
                    </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-xs">
                    <p>{text}</p>
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}

function fmt(d: string) {
    return format(new Date(d + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR });
}

function moeda(v: number) {
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function getTalhaoAreaLabel(area: AreaRural) {
    const tamanho = area.area_hectares ?? area.area_hectares_manual;
    return tamanho != null ? `${area.nome} (${tamanho} ha)` : area.nome;
}

function getTalhaoAreaLimite(area: AreaRural | null | undefined) {
    return area?.area_hectares ?? area?.area_hectares_manual ?? null;
}

function emptyToNull<T>(value: T | ""): T | null {
    return value === "" ? null : value;
}

function isRelacionamentoAtivoHoje(relacionamento: PessoaRelacionamento) {
    const hoje = new Date();
    const inicio = relacionamento.ativo_desde ? new Date(`${relacionamento.ativo_desde}T00:00:00`) : null;
    const fim = relacionamento.ativo_ate ? new Date(`${relacionamento.ativo_ate}T23:59:59`) : null;

    if (inicio && inicio > hoje) return false;
    if (fim && fim < hoje) return false;
    return true;
}

const FASE_LABEL: Record<string, string> = Object.fromEntries(FASES.map(f => [f.key, f.label]));

const buildColunas = (
    onEdit: (operacao: Operacao) => void,
    onConcluir: (operacao: Operacao) => void,
    onEstornar: (operacao: Operacao) => void,
    getTipoLabel: (tipo: string) => string,
): ColumnDef<Operacao>[] => [
    {
        id: "data",
        header: "Data",
        accessorFn: (r) => fmt(r.data_realizada),
        sortable: true,
        cell: (v: string) => <span className="tabular-nums text-sm">{v}</span>,
    },
    {
        id: "tipo",
        header: "Tipo",
        accessorKey: "tipo",
        sortable: true,
        filterable: true,
        cell: (v: string) => <Badge variant="outline" className="text-xs">{getTipoLabel(v)}</Badge>,
    },
    {
        id: "descricao",
        header: "Descrição",
        accessorKey: "descricao",
        sortable: false,
        cell: (v: string) => <span className="text-sm line-clamp-1">{v}</span>,
    },
    {
        id: "area",
        header: "Área (ha)",
        accessorFn: (r) => r.area_aplicada_ha ? `${r.area_aplicada_ha} ha` : "—",
        sortable: true,
        cell: (v: string) => <span className="tabular-nums text-sm">{v}</span>,
    },
    {
        id: "custo",
        header: "Custo Total",
        accessorFn: (r) => moeda(r.custo_total),
        sortable: true,
        cell: (v: string) => <span className="tabular-nums text-sm font-medium">{v}</span>,
    },
    {
        id: "custo_ha",
        header: "R$/ha",
        accessorFn: (r) => r.custo_por_ha > 0 ? moeda(r.custo_por_ha) : "—",
        sortable: true,
        cell: (v: string) => <span className="tabular-nums text-xs text-muted-foreground">{v}</span>,
    },
    {
        id: "insumos",
        header: "Insumos",
        sortable: false,
        filterable: false,
        cell: (_: unknown, row: Operacao) => (
            <div className="flex flex-wrap gap-1">
                {row.insumos?.length > 0 ? (
                    row.insumos.map((insumo) => (
                        <Badge
                            key={insumo.id}
                            variant="outline"
                            className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                        >
                            {insumo.dose_por_ha.toFixed(1)} {insumo.unidade}/ha
                        </Badge>
                    ))
                ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                )}
            </div>
        ),
    },
    {
        id: "status",
        header: "Situação",
        accessorKey: "status",
        sortable: true,
        cell: (v: string) => {
            const label =
                v === "REALIZADA"
                    ? "Realizada"
                    : v === "PLANEJADA"
                      ? "Planejada"
                      : v === "ESTORNADA"
                        ? "Estornada"
                        : v;
            const cls =
                v === "REALIZADA"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : v === "PLANEJADA"
                      ? "border-amber-200 bg-amber-50 text-amber-700"
                      : v === "ESTORNADA"
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-slate-50 text-slate-700";
            return (
                <Badge variant="outline" className={`text-[10px] font-bold uppercase ${cls}`}>
                    {label}
                </Badge>
            );
        },
    },
    {
        id: "acoes",
        header: "",
        sortable: false,
        filterable: false,
        cell: (_: unknown, row: Operacao) => (
            <div className="flex justify-end gap-0">
                {row.status === "PLANEJADA" && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-emerald-600 hover:text-emerald-700"
                        onClick={() => onConcluir(row)}
                        title="Concluir / Apontar Execução"
                        aria-label="Concluir execução"
                    >
                        <CheckCircle2 className="size-3.5" />
                    </Button>
                )}
                {row.status !== "ESTORNADA" && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => onEdit(row)}
                        title={row.status === "REALIZADA" ? "Editar descrição" : "Editar OS"}
                        aria-label="Editar operação"
                    >
                        <Pencil className="size-3.5" />
                    </Button>
                )}
                {row.status === "REALIZADA" && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-rose-600 hover:text-rose-700"
                        onClick={() => onEstornar(row)}
                        title="Estornar Execução"
                        aria-label="Estornar execução"
                    >
                        <RotateCcw className="size-3.5" />
                    </Button>
                )}
            </div>
        ),
    },
];

export default function OperacoesPorFasePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const queryClient = useQueryClient();
    const [faseSelecionada, setFaseSelecionada] = useState<string | null>(null);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [editOperacao, setEditOperacao] = useState<Operacao | null>(null);
    const [concluirOperacao, setConcluirOperacao] = useState<Operacao | null>(null);
    const [estornarOperacao, setEstornarOperacao] = useState<Operacao | null>(null);
    const [motivoEstorno, setMotivoEstorno] = useState("");
    const [previewCreate, setPreviewCreate] = useState<PreviewExecucao | null>(null);
    const [pendingCreateData, setPendingCreateData] = useState<OperacaoCreateForm | null>(null);

    const { data: safra } = useQuery<Safra>({
        queryKey: ["safra", id],
        queryFn: () => apiFetch(`/safras/${id}`),
    });
    const safraLabel = safra ? getSafraLabel(safra) : "";
    const indiceFaseSafra = FASES.findIndex((f) => f.key === safra?.status);
    const faseAtiva =
        faseSelecionada ??
        (indiceFaseSafra >= 0 ? FASES[indiceFaseSafra].key : "PLANEJADA");

    const { data: resumo, isLoading: loadingResumo } = useQuery<ResumoFase>({
        queryKey: ["operacoes-por-fase", id],
        queryFn: () => apiFetch(`/operacoes/safra/${id}/por-fase`),
    });

    const { data: operacoesFase, isLoading: loadingOps } = useQuery<Operacao[]>({
        queryKey: ["operacoes-fase", id, faseAtiva],
        queryFn: () => apiFetch(`/operacoes/safra/${id}/fase/${faseAtiva}`),
    });

    const { data: cultivos = [] } = useQuery<Cultivo[]>({
        queryKey: ["cultivos", id],
        queryFn: () => apiFetch(`/safras/${id}/cultivos`),
        enabled: !!id,
    });

    const { data: tiposOperacao = [] } = useQuery<TipoOperacao[]>({
        queryKey: ["operacoes-tipos"],
        queryFn: () => apiFetch("/operacoes/tipos"),
        staleTime: 5 * 60 * 1000,
    });

    const { data: todasAreas = [] } = useQuery<AreaRural[]>({
        queryKey: ["areas-rurais-talhoes"],
        queryFn: () => apiFetch("/cadastros/areas-rurais?tipo=TALHAO"),
    });
    const { data: pessoas = [] } = useQuery<Pessoa[]>({
        queryKey: ["cadastros-pessoas-ativas"],
        queryFn: () => apiFetch("/cadastros/pessoas"),
    });
    const { data: equipamentos = [] } = useQuery<Equipamento[]>({
        queryKey: ["cadastros-equipamentos-ativos"],
        queryFn: () => apiFetch("/cadastros/equipamentos?status=ATIVO"),
    });
    const { data: produtos = [] } = useQuery<Produto[]>({
        queryKey: ["produtos-insumos"],
        queryFn: () => apiFetch("/cadastros/produtos?ativo=true"),
        staleTime: 5 * 60 * 1000,
    });

    const talhaoIdsDaSafra = new Set(
        cultivos.flatMap((c) => (c.areas ?? []).map((a) => a.area_id)),
    );
    const talhoesDisponiveis =
        talhaoIdsDaSafra.size > 0
            ? todasAreas.filter((a) => talhaoIdsDaSafra.has(a.id))
            : todasAreas;

    const getTipoLabel = (tipo: string) =>
        tiposOperacao.find((item) => item.tipo_operacao === tipo)?.descricao || tipo;

    const {
        register,
        handleSubmit,
        control,
        reset,
        setValue,
        watch,
        formState: { errors },
    } = useForm<OperacaoCreateForm>({
        defaultValues: {
            talhao_id: "",
            tipo: "",
            descricao: "",
            data_realizada: new Date().toISOString().split("T")[0],
            fase_safra: safra?.status ?? "",
            area_aplicada_ha: "",
            custo_total: "0",
            cultivo_id: "",
            hora_inicio: "",
            hora_fim: "",
            maquina_id: "",
            implemento: "",
            operador_id: "",
            observacoes: "",
            status: "REALIZADA",
            insumos: [],
        },
    });
    const { fields: insumosFields, append: appendInsumo, remove: removeInsumo } = useFieldArray({
        control,
        name: "insumos",
    });

    const {
        register: registerEdit,
        handleSubmit: handleSubmitEdit,
        control: controlEdit,
        reset: resetEdit,
        watch: watchEdit,
        formState: { errors: editErrors },
    } = useForm<OperacaoUpdateForm>({
        defaultValues: {
            tipo: "",
            descricao: "",
            data_realizada: "",
            fase_safra: "",
            area_aplicada_ha: "",
            custo_total: "0",
            insumos: [],
        },
    });
    const {
        fields: editInsumosFields,
        append: appendEditInsumo,
        remove: removeEditInsumo,
        replace: replaceEditInsumos,
    } = useFieldArray({
        control: controlEdit,
        name: "insumos",
    });
    const tipoEditValue = watchEdit("tipo");
    const faseEditValue = watchEdit("fase_safra");
    const talhaoCreateId = watch("talhao_id");
    const areaAplicadaCreate = watch("area_aplicada_ha");
    const insumosCreateValues = watch("insumos") ?? [];
    const tipoEditSelecionado = tiposOperacao.find((item) => item.tipo_operacao === tipoEditValue);
    const faseEditSelecionada = FASES.find((item) => item.key === faseEditValue);
    const talhaoSelecionado = todasAreas.find((area) => area.id === talhaoCreateId);
    const limiteAreaCreate = getTalhaoAreaLimite(talhaoSelecionado);
    const talhaoEdicao = todasAreas.find((area) => area.id === editOperacao?.talhao_id);
    const limiteAreaEdit = getTalhaoAreaLimite(talhaoEdicao);
    const operadoresDisponiveis = pessoas.filter((pessoa) =>
        pessoa.tipo === "PF" &&
        !!talhaoSelecionado?.unidade_produtiva_id &&
        pessoa.relacionamentos.some((relacionamento) =>
            relacionamento.unidade_produtiva_id === talhaoSelecionado.unidade_produtiva_id &&
            isRelacionamentoAtivoHoje(relacionamento)
        )
    );
    const mostrarAvisoOperadores = !!talhaoSelecionado && operadoresDisponiveis.length === 0;

    useEffect(() => {
        if (!editOperacao) return;

        resetEdit({
            tipo: editOperacao.tipo,
            descricao: editOperacao.descricao,
            data_realizada: editOperacao.data_realizada,
            fase_safra: editOperacao.fase_safra ?? safra?.status ?? "",
            area_aplicada_ha: editOperacao.area_aplicada_ha != null ? String(editOperacao.area_aplicada_ha) : "",
            custo_total: String(editOperacao.custo_total ?? 0),
            insumos: editOperacao.insumos?.map((insumo) => ({
                produto_id: insumo.produto_id,
                dose_por_ha: Number(insumo.dose_por_ha),
                unidade: insumo.unidade,
            })) ?? [],
        });
    }, [editOperacao, resetEdit, safra?.status]);

    const criarMutation = useMutation({
        mutationFn: (data: any) => apiFetch("/operacoes/", {
            method: "POST",
            body: JSON.stringify({
                ...data,
                safra_id: id,
                cultivo_id: emptyToNull(data.cultivo_id),
                hora_inicio: emptyToNull(data.hora_inicio),
                hora_fim: emptyToNull(data.hora_fim),
                maquina_id: emptyToNull(data.maquina_id),
                implemento: emptyToNull(data.implemento),
                operador_id: emptyToNull(data.operador_id),
                observacoes: emptyToNull(data.observacoes),
                area_aplicada_ha: Number(data.area_aplicada_ha),
                custo_total: data.custo_total ? Number(data.custo_total) : 0,
                insumos: (data.insumos ?? []).map((insumo: InsumoCreateForm) => ({
                    produto_id: insumo.produto_id,
                    dose_por_ha: Number(insumo.dose_por_ha),
                    unidade: insumo.unidade,
                })),
            }),
        }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["operacoes-por-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["operacoes-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["safra-resumo-financeiro", id] });
            queryClient.invalidateQueries({ queryKey: ["estoque"] });
            toast.success("Operação desta safra registrada!");
            setIsAddOpen(false);
            reset();
        },
        onError: (e: any) => toast.error(e?.message ?? "Erro ao registrar operação"),
    });

    const aoFalharValidacaoCriacao = (formErrors: typeof errors) => {
        const mensagens = [
            formErrors.talhao_id?.message,
            formErrors.data_realizada?.message,
            formErrors.tipo?.message,
            formErrors.descricao?.message,
            formErrors.area_aplicada_ha?.message,
            ...(formErrors.insumos ?? []).flatMap((erro) => [
                erro?.produto_id?.message,
                erro?.dose_por_ha?.message,
                erro?.unidade?.message,
            ]),
        ];
        const primeiraMensagem = mensagens.find(
            (mensagem): mensagem is string => typeof mensagem === "string" && mensagem.length > 0,
        );
        toast.error(primeiraMensagem ?? "Revise os campos destacados antes de registrar a operação.");
    };

    const editarMutation = useMutation({
        mutationFn: ({ operacaoId, data, apenasMetadados }: { operacaoId: string; data: OperacaoUpdateForm; apenasMetadados: boolean }) =>
            apiFetch(`/operacoes/${operacaoId}`, {
                method: "PATCH",
                body: JSON.stringify(
                    apenasMetadados
                        ? { descricao: data.descricao }
                        : {
                              tipo: data.tipo,
                              descricao: data.descricao,
                              data_realizada: data.data_realizada,
                              fase_safra: data.fase_safra,
                              area_aplicada_ha: data.area_aplicada_ha ? Number(data.area_aplicada_ha) : null,
                              custo_total: data.custo_total ? Number(data.custo_total) : 0,
                              insumos: (data.insumos ?? []).map((insumo) => ({
                                  produto_id: insumo.produto_id,
                                  dose_por_ha: Number(insumo.dose_por_ha),
                                  unidade: insumo.unidade,
                              })),
                          },
                ),
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["operacoes-por-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["operacoes-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["safra-resumo-financeiro", id] });
            queryClient.invalidateQueries({ queryKey: ["estoque"] });
            toast.success("Operação atualizada!");
            setEditOperacao(null);
        },
        onError: (e: Error) => toast.error(e.message || "Erro ao atualizar operação"),
    });

    const previewCreateMutation = useMutation({
        mutationFn: (data: OperacaoCreateForm) =>
            apiFetch<PreviewExecucao>("/operacoes/preview-execucao", {
                method: "POST",
                body: JSON.stringify({
                    talhao_id: data.talhao_id,
                    area_aplicada_ha: Number(data.area_aplicada_ha),
                    custo_adicional: data.custo_total ? Number(data.custo_total) : 0,
                    insumos: (data.insumos ?? []).map((insumo) => ({
                        produto_id: insumo.produto_id,
                        dose_por_ha: Number(insumo.dose_por_ha),
                        unidade: insumo.unidade,
                    })),
                }),
            }),
        onSuccess: (preview, data) => {
            setPreviewCreate(preview);
            setPendingCreateData(data);
        },
        onError: (e: Error) => toast.error(e.message || "Erro ao simular impacto da operação"),
    });

    const { data: previewConcluir, isLoading: loadingPreviewConcluir } = useQuery<PreviewExecucao>({
        queryKey: ["operacao-preview-concluir", concluirOperacao?.id],
        queryFn: () =>
            apiFetch<PreviewExecucao>("/operacoes/preview-execucao", {
                method: "POST",
                body: JSON.stringify({
                    talhao_id: concluirOperacao!.talhao_id,
                    area_aplicada_ha: Number(concluirOperacao!.area_aplicada_ha ?? 1),
                    custo_adicional: Number(concluirOperacao!.custo_total ?? 0),
                    insumos: (concluirOperacao!.insumos ?? []).map((insumo) => ({
                        produto_id: insumo.produto_id,
                        dose_por_ha: Number(insumo.dose_por_ha),
                        unidade: insumo.unidade,
                    })),
                }),
            }),
        enabled: !!concluirOperacao,
    });

    const concluirMutation = useMutation({
        mutationFn: (operacaoId: string) =>
            apiFetch(`/operacoes/${operacaoId}/concluir`, {
                method: "POST",
                body: JSON.stringify({}),
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["operacoes-por-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["operacoes-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["safra-resumo-financeiro", id] });
            queryClient.invalidateQueries({ queryKey: ["estoque"] });
            toast.success("Execução confirmada e estoque baixado!");
            setConcluirOperacao(null);
        },
        onError: (e: Error) => toast.error(e.message || "Erro ao concluir execução"),
    });

    const estornarMutation = useMutation({
        mutationFn: ({ operacaoId, motivo }: { operacaoId: string; motivo: string }) =>
            apiFetch(`/operacoes/${operacaoId}/estornar`, {
                method: "POST",
                body: JSON.stringify({ motivo }),
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["operacoes-por-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["operacoes-fase", id] });
            queryClient.invalidateQueries({ queryKey: ["safra-resumo-financeiro", id] });
            queryClient.invalidateQueries({ queryKey: ["estoque"] });
            toast.success("Execução estornada e estoque devolvido!");
            setEstornarOperacao(null);
            setMotivoEstorno("");
        },
        onError: (e: Error) => toast.error(e.message || "Erro ao estornar execução"),
    });

    const fasesComDados = new Set(resumo?.fases.map(f => f.fase) ?? []);
    const isFaseHabilitada = (faseKey: string, idx: number) => {
        if (fasesComDados.has(faseKey)) return true;
        if (indiceFaseSafra < 0) return idx === 0;
        return idx <= indiceFaseSafra;
    };

    const abrirNovaOperacao = () => {
        const talhaoUnico = talhoesDisponiveis.length === 1 ? talhoesDisponiveis[0] : null;
        const areaInicial = talhaoUnico ? getTalhaoAreaLimite(talhaoUnico) : null;
        reset({
            talhao_id: talhaoUnico?.id ?? "",
            tipo: "",
            descricao: "",
            data_realizada: new Date().toISOString().split("T")[0],
            fase_safra: faseAtiva,
            area_aplicada_ha: areaInicial != null ? String(areaInicial) : "",
            custo_total: "0",
            cultivo_id: cultivos.length === 1 ? cultivos[0].id : "",
            hora_inicio: "",
            hora_fim: "",
            maquina_id: "",
            implemento: "",
            operador_id: "",
            observacoes: "",
            status: "REALIZADA",
            insumos: [],
        });
        setPreviewCreate(null);
        setPendingCreateData(null);
        setIsAddOpen(true);
    };

    if (loadingResumo) {
        return (
            <div className="space-y-6 p-6">
                <Skeleton className="h-10 w-72" />
                <div className="grid grid-cols-4 gap-4">{[1,2,3,4].map(i => <Skeleton key={i} className="h-24" />)}</div>
                <Skeleton className="h-64 w-full" />
            </div>
        );
    }

    return (
        <div className="space-y-6 p-6">
            <PageHeader
                title={safraLabel ? `Execução por Fase — ${safraLabel}` : "Execução por Fase"}
                icon={<ClipboardList className="text-blue-600" size={22} />}
                description={safraLabel}
                actions={
                    <Button size="sm" variant="outline" onClick={abrirNovaOperacao} className="rounded-sm h-8 group">
                        <Plus className="size-3.5 mr-1.5 transition-transform group-hover:scale-110" /> Nova Operação desta Safra
                    </Button>
                }
            />

            {/* KPIs gerais */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Card className="shadow-sm">
                    <CardContent className="p-4 flex gap-3 items-start">
                        <DollarSign className="size-5 text-muted-foreground mt-0.5" />
                        <div>
                            <p className="text-xs text-muted-foreground">Custo Total Safra</p>
                            <p className="font-bold text-lg">{moeda(resumo?.custo_total_safra ?? 0)}</p>
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm">
                    <CardContent className="p-4 flex gap-3 items-start">
                        <Activity className="size-5 text-muted-foreground mt-0.5" />
                        <div>
                            <p className="text-xs text-muted-foreground">Total Operações</p>
                            <p className="font-bold text-lg">{resumo?.fases.reduce((a, f) => a + f.total_operacoes, 0) ?? 0}</p>
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm">
                    <CardContent className="p-4 flex gap-3 items-start">
                        <Layers className="size-5 text-muted-foreground mt-0.5" />
                        <div>
                            <p className="text-xs text-muted-foreground">Fases com Operações</p>
                            <p className="font-bold text-lg">{resumo?.fases.length ?? 0}</p>
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm">
                    <CardContent className="p-4 flex gap-3 items-start">
                        <BarChart2 className="size-5 text-muted-foreground mt-0.5" />
                        <div>
                            <p className="text-xs text-muted-foreground">Fase Atual</p>
                            <p className="font-bold">{FASE_LABEL[safra?.status ?? ""] ?? "—"}</p>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Barra de custo por fase */}
            {resumo && resumo.fases.length > 0 && (
                <Card className="shadow-sm">
                    <CardHeader className="pb-2">
                        <CardTitle className="text-base">Custo por Fase</CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                        <div className="space-y-2.5">
                            {FASES.filter(f => fasesComDados.has(f.key)).map(f => {
                                const kpi = resumo.fases.find(r => r.fase === f.key);
                                if (!kpi) return null;
                                const pct = resumo.custo_total_safra > 0
                                    ? (kpi.custo_total / resumo.custo_total_safra) * 100
                                    : 0;
                                return (
                                    <div key={f.key} className="grid grid-cols-[120px_1fr_100px] items-center gap-3">
                                        <span className="text-xs font-medium text-right truncate">{f.label}</span>
                                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-primary rounded-full transition-all"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                        <span className="text-xs tabular-nums text-muted-foreground">{moeda(kpi.custo_total)}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Tabs por fase */}
            <Card className="shadow-sm">
                <CardContent className="p-6">
                    <Tabs value={faseAtiva} onValueChange={setFaseSelecionada}>
                        <TabsList className="flex-wrap h-auto gap-1 mb-4">
                            {FASES.map((f, idx) => {
                                const kpi = resumo?.fases.find(r => r.fase === f.key);
                                const habilitada = isFaseHabilitada(f.key, idx);
                                return (
                                    <TabsTrigger
                                        key={f.key}
                                        value={f.key}
                                        disabled={!habilitada}
                                        className="gap-1.5"
                                    >
                                        {f.label}
                                        {kpi && (
                                            <Badge variant="secondary" className="text-xs h-4 px-1">
                                                {kpi.total_operacoes}
                                            </Badge>
                                        )}
                                    </TabsTrigger>
                                );
                            })}
                        </TabsList>

                        {FASES.map(f => (
                            <TabsContent key={f.key} value={f.key}>
                                {/* KPI da fase */}
                                {resumo?.fases.find(r => r.fase === f.key) && (() => {
                                    const kpi = resumo.fases.find(r => r.fase === f.key)!;
                                    return (
                                        <div className="grid grid-cols-3 gap-3 mb-4">
                                            <div className="text-center p-3 bg-muted/30 rounded-lg">
                                                <p className="text-xs text-muted-foreground">Operações</p>
                                                <p className="font-bold text-lg">{kpi.total_operacoes}</p>
                                            </div>
                                            <div className="text-center p-3 bg-muted/30 rounded-lg">
                                                <p className="text-xs text-muted-foreground">Custo Total</p>
                                                <p className="font-bold">{moeda(kpi.custo_total)}</p>
                                            </div>
                                            <div className="text-center p-3 bg-muted/30 rounded-lg">
                                                <p className="text-xs text-muted-foreground">Custo/ha</p>
                                                <p className="font-bold">{moeda(kpi.custo_por_ha)}</p>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {loadingOps ? (
                                    <Skeleton className="h-32 w-full" />
                                ) : (
                                    <DataTable
                                        data={operacoesFase ?? []}
                                        columns={buildColunas(
                                            (operacao) => setEditOperacao(operacao),
                                            (operacao) => setConcluirOperacao(operacao),
                                            (operacao) => {
                                                setMotivoEstorno("");
                                                setEstornarOperacao(operacao);
                                            },
                                            getTipoLabel,
                                        )}
                                        searchable
                                        searchPlaceholder="Buscar operação..."
                                        emptyMessage={`Nenhuma operação registrada na fase ${f.label}`}
                                    />
                                )}
                            </TabsContent>
                        ))}
                    </Tabs>
                </CardContent>
            </Card>

            {/* Modal nova operação (exclusivo para apontamento executado com conferência prévia) */}
            <Dialog open={isAddOpen} onOpenChange={(open) => {
                setIsAddOpen(open);
                if (!open) {
                    setPreviewCreate(null);
                    setPendingCreateData(null);
                }
            }}>
                <DialogContent className="overflow-hidden p-0 sm:max-w-5xl">
                    <form
                        onSubmit={handleSubmit(
                            (d) => {
                                if (previewCreate && pendingCreateData) {
                                    criarMutation.mutate({ ...pendingCreateData, status: "REALIZADA" });
                                } else {
                                    previewCreateMutation.mutate(d);
                                }
                            },
                            aoFalharValidacaoCriacao,
                        )}
                        className="flex max-h-[88vh] flex-col"
                    >
                        <DialogHeader className="border-b px-6 py-5">
                            <DialogTitle className="flex items-center gap-2.5">
                                <div className="size-8 rounded-sm bg-primary/10 flex items-center justify-center shrink-0">
                                    <Activity className="size-4 text-primary" />
                                </div>
                                Nova Operação Executada desta Safra
                            </DialogTitle>
                        </DialogHeader>
                        <DialogBody className="space-y-5 overflow-y-auto px-6 py-5">
                            <div className="rounded-sm border border-primary/15 bg-primary/5 px-3 py-2.5">
                                <p className="text-xs text-muted-foreground">
                                    Registre uma operação já executada no campo. Antes de gravar, o sistema simula a baixa de estoque (FIFO) e o custo total para sua conferência. Para agendar tarefas/OS futuras, utilize o <strong>Planejamento Operacional</strong>.
                                </p>
                            </div>
                            <div className="grid gap-5 lg:grid-cols-12 lg:items-stretch">
                                <div className="flex flex-col rounded-sm border bg-muted/20 p-4 lg:col-span-7">
                                    <div className="grid flex-1 gap-4 md:grid-cols-2">
                                        <div className="space-y-1.5 md:col-span-2">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Talhão</Label>
                                            <Controller
                                                control={control}
                                                name="talhao_id"
                                                rules={{ required: "Selecione um talhão." }}
                                                render={({ field }) => {
                                                    const talhaoSelecionado = talhoesDisponiveis.find((area) => area.id === field.value)
                                                        ?? todasAreas.find((area) => area.id === field.value);
                                                    return (
                                                        <Select
                                                            value={field.value}
                                                            onValueChange={(val) => {
                                                                field.onChange(val);
                                                                const area = talhoesDisponiveis.find((a) => a.id === val);
                                                                const limite = getTalhaoAreaLimite(area);
                                                                if (limite != null) {
                                                                    setValue("area_aplicada_ha", String(limite), { shouldValidate: true });
                                                                }
                                                            }}
                                                        >
                                                            <SelectTrigger className="h-8 w-full rounded-sm">
                                                                <SelectValue
                                                                    placeholder={
                                                                        talhaoSelecionado
                                                                            ? getTalhaoAreaLabel(talhaoSelecionado)
                                                                            : "Selecione o talhão"
                                                                    }
                                                                />
                                                            </SelectTrigger>
                                                            <SelectContent className="rounded-sm">
                                                                {talhoesDisponiveis.map((a) => (
                                                                    <SelectItem key={a.id} value={a.id} className="rounded-sm">
                                                                        {getTalhaoAreaLabel(a)}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    );
                                                }}
                                            />
                                            {errors.talhao_id && <p className="text-xs text-destructive">{String(errors.talhao_id.message)}</p>}
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Data Realizada</Label>
                                            <Input className="rounded-sm" type="date" {...register("data_realizada", { required: "Informe a data da operação." })} />
                                            {errors.data_realizada && <p className="text-xs text-destructive">{String(errors.data_realizada.message)}</p>}
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Tipo</Label>
                                            <Controller
                                                name="tipo"
                                                control={control}
                                                rules={{ required: "Selecione o tipo da operação." }}
                                                render={({ field }) => (
                                                    <Select onValueChange={field.onChange} value={field.value}>
                                                        <SelectTrigger className="h-8 w-full rounded-sm"><SelectValue placeholder="Selecionar..." /></SelectTrigger>
                                                        <SelectContent className="rounded-sm">
                                                            {tiposOperacao.map(t => <SelectItem key={t.id} value={t.tipo_operacao} className="rounded-sm">{t.descricao || t.tipo_operacao}</SelectItem>)}
                                                        </SelectContent>
                                                    </Select>
                                                )}
                                            />
                                            {errors.tipo && <p className="text-xs text-destructive">{String(errors.tipo.message)}</p>}
                                        </div>
                                        <div className="space-y-1.5 md:col-span-2">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">
                                                Fase <span className="text-[10px] text-muted-foreground">(auto)</span>
                                                <FieldHelp text="Carregada da fase atual da safra; define em qual etapa o custo será agrupado." />
                                            </Label>
                                            <Controller
                                                name="fase_safra"
                                                control={control}
                                                render={({ field }) => (
                                                    <Select onValueChange={field.onChange} value={field.value ?? safra?.status ?? ""}>
                                                        <SelectTrigger className="h-8 w-full rounded-sm"><SelectValue placeholder="Fase atual" /></SelectTrigger>
                                                        <SelectContent className="rounded-sm">
                                                            {FASES.filter((f, idx) => isFaseHabilitada(f.key, idx)).map(f => (
                                                                <SelectItem key={f.key} value={f.key} className="rounded-sm">{f.label}</SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                )}
                                            />
                                        </div>
                                        <div className="space-y-1.5 md:col-span-2">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Cultivo <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                            {cultivos.length > 0 ? (
                                                <Controller
                                                    name="cultivo_id"
                                                    control={control}
                                                    render={({ field }) => (
                                                        <div className="flex min-w-0 items-center gap-2">
                                                            <Select onValueChange={field.onChange} value={field.value ?? ""}>
                                                                <SelectTrigger className="h-8 min-w-0 flex-1 rounded-sm">
                                                                    <SelectValue placeholder="Todos os cultivos" />
                                                                </SelectTrigger>
                                                                <SelectContent className="rounded-sm">
                                                                    {cultivos.map(c => (
                                                                        <SelectItem key={c.id} value={c.id} className="rounded-sm">
                                                                            {c.cultura}{c.cultivar_nome ? ` · ${c.cultivar_nome}` : ""}
                                                                        </SelectItem>
                                                                    ))}
                                                                </SelectContent>
                                                            </Select>
                                                            <Button
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-8 rounded-sm shrink-0"
                                                                disabled={!field.value}
                                                                onClick={() => field.onChange("")}
                                                            >
                                                                Limpar
                                                            </Button>
                                                        </div>
                                                    )}
                                                />
                                            ) : (
                                                <Input className="rounded-sm" value="Nenhum cultivo disponível" disabled />
                                            )}
                                        </div>
                                        <div className="space-y-1.5 md:col-span-2">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Descrição</Label>
                                            <Input className="rounded-sm" placeholder="Ex: Pulverização fungicida Asian Soy..." {...register("descricao", {
                                                required: "Informe a descrição da operação.",
                                                minLength: { value: 3, message: "A descrição deve ter pelo menos 3 caracteres." },
                                            })} />
                                            {errors.descricao && <p className="text-xs text-destructive">{String(errors.descricao.message)}</p>}
                                        </div>
                                        <div className="flex flex-col space-y-1.5 md:col-span-2">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Observações <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                            <Textarea className="min-h-24 flex-1 rounded-sm" placeholder="Condições da operação, restrições, notas de campo..." {...register("observacoes")} />
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-col rounded-sm border bg-muted/20 p-4 lg:col-span-5">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Hora Início <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                            <Input className="rounded-sm" type="time" {...register("hora_inicio")} />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Hora Fim <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                            <Input className="rounded-sm" type="time" {...register("hora_fim")} />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">
                                                Área aplicada (ha)
                                                <FieldHelp text="Preenchida com a área do talhão; ajuste se aplicou em parte dele. Usada em dose/ha × área." />
                                            </Label>
                                                <Input
                                                    className="rounded-sm"
                                                    type="number"
                                                    step="0.01"
                                                    max={limiteAreaCreate ?? undefined}
                                                    {...register("area_aplicada_ha", {
                                                        required: "Área aplicada é obrigatória",
                                                        validate: (value) => {
                                                            const numero = Number(value);
                                                            if (!Number.isFinite(numero) || numero <= 0) {
                                                                return "Área aplicada deve ser maior que zero";
                                                            }
                                                            if (limiteAreaCreate != null && numero > limiteAreaCreate) {
                                                                return `Área aplicada não pode ser maior que ${limiteAreaCreate} ha`;
                                                            }
                                                            return true;
                                                        },
                                                    })}
                                                />
                                                {errors.area_aplicada_ha && (
                                                    <p className="text-xs text-destructive">{String(errors.area_aplicada_ha.message)}</p>
                                                )}
                                            </div>
                                            <div className="space-y-1.5">
                                                <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">
                                                    Custo Adicional (R$)
                                                    <FieldHelp text="Informe apenas custos manuais (hora-máquina ou serviço terceirizado). O custo dos insumos do estoque é somado automaticamente." />
                                                </Label>
                                                <Input className="rounded-sm" type="number" step="0.01" defaultValue="0" {...register("custo_total")} />
                                            </div>
                                            <div className="space-y-1.5 sm:col-span-2">
                                                <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Operador <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                                <Controller
                                                    name="operador_id"
                                                    control={control}
                                                    render={({ field }) => (
                                                        <Select onValueChange={field.onChange} value={field.value ?? ""}>
                                                            <SelectTrigger className="h-8 w-full rounded-sm">
                                                                <SelectValue placeholder={talhaoSelecionado ? "Selecionar operador" : "Selecione o talhão antes"} />
                                                            </SelectTrigger>
                                                            <SelectContent className="rounded-sm">
                                                                <SelectItem value="" className="rounded-sm">Sem operador</SelectItem>
                                                                {operadoresDisponiveis.map((pessoa) => (
                                                                    <SelectItem key={pessoa.id} value={pessoa.id} className="rounded-sm">
                                                                        {pessoa.nome_exibicao}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    )}
                                                />
                                                {talhaoSelecionado && (
                                                    <p className="text-[11px] text-muted-foreground">
                                                        Só aparecem pessoas físicas com vínculo ativo na mesma unidade produtiva do talhão.
                                                    </p>
                                                )}
                                                {mostrarAvisoOperadores && (
                                                    <Alert variant="warning">
                                                        <AlertTitle className="text-xs">Nenhum operador disponível</AlertTitle>
                                                        <AlertDescription className="text-xs space-y-1">
                                                            <p>
                                                                Esse talhão só aceita operadores com vínculo ativo com a unidade produtiva associada.
                                                            </p>
                                                            <p>
                                                                Cadastre ou ajuste isso em{" "}
                                                                <Link href="/cadastros/pessoas" className="font-medium underline underline-offset-2">
                                                                    Cadastros &gt; Pessoas &gt; Vínculos
                                                                </Link>
                                                                .
                                                            </p>
                                                        </AlertDescription>
                                                    </Alert>
                                                )}
                                            </div>
                                            <div className="space-y-1.5 sm:col-span-2">
                                                <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Máquina <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                                <Controller
                                                    name="maquina_id"
                                                    control={control}
                                                    render={({ field }) => (
                                                        <Select onValueChange={field.onChange} value={field.value ?? ""}>
                                                            <SelectTrigger className="h-8 w-full rounded-sm"><SelectValue placeholder="Selecionar máquina" /></SelectTrigger>
                                                            <SelectContent className="rounded-sm">
                                                                <SelectItem value="" className="rounded-sm">Sem máquina</SelectItem>
                                                                {equipamentos.map((equipamento) => (
                                                                    <SelectItem key={equipamento.id} value={equipamento.id} className="rounded-sm">
                                                                        {equipamento.nome}{equipamento.marca ? ` · ${equipamento.marca}` : ""}{equipamento.modelo ? ` ${equipamento.modelo}` : ""}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    )}
                                                />
                                            </div>
                                            <div className="space-y-1.5 sm:col-span-2">
                                                <Label className="min-h-5 flex items-center gap-1.5 text-xs font-medium">Implemento <span className="text-[10px] text-muted-foreground">(opcional)</span></Label>
                                                <Input className="rounded-sm" placeholder="Ex: grade leve, plantadeira 11 linhas" {...register("implemento")} />
                                            </div>
                                        </div>
                                    </div>
                            </div>
                            <div className="rounded-sm border bg-muted/20 p-4 space-y-4">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
                                        <Sprout className="size-3.5" /> Insumos Aplicados
                                    </h4>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="rounded-sm h-8 text-xs"
                                        onClick={() => appendInsumo({ produto_id: "", dose_por_ha: 0, unidade: "" })}
                                    >
                                        <Plus className="size-3.5 mr-1" />
                                        Adicionar
                                    </Button>
                                </div>

                                {insumosFields.length === 0 && (
                                    <p className="text-sm text-muted-foreground text-center py-2">
                                        Nenhum insumo vinculado. Clique em &quot;Adicionar&quot; para incluir.
                                    </p>
                                )}

                                {insumosFields.map((field, index) => (
                                    <div key={field.id} className="grid gap-3 rounded-sm border bg-background p-3 md:grid-cols-[minmax(0,1.8fr)_120px_96px_auto] md:items-end">
                                        <div className="space-y-2">
                                            <Label htmlFor={`insumos.${index}.produto_id`}>Produto</Label>
                                            <Controller
                                                name={`insumos.${index}.produto_id`}
                                                control={control}
                                                rules={{ required: "Selecione um produto para cada insumo." }}
                                                render={({ field: f }) => {
                                                    const produtoSelecionado = produtos.find((produto) => produto.id === f.value);
                                                    return (
                                                        <Select
                                                            value={f.value || ""}
                                                            onValueChange={(produtoId) => {
                                                                f.onChange(produtoId);
                                                                const unidade = produtos.find((produto) => produto.id === produtoId)?.unidade_medida ?? "";
                                                                setValue(`insumos.${index}.unidade`, unidade, { shouldDirty: true, shouldValidate: true });
                                                            }}
                                                        >
                                                            <SelectTrigger id={`insumos.${index}.produto_id`} className="h-8 text-xs rounded-sm">
                                                                <SelectValue placeholder={produtoSelecionado ? produtoSelecionado.nome : "Selecionar produto"} />
                                                            </SelectTrigger>
                                                            <SelectContent className="rounded-sm">
                                                                {produtos.map((produto) => (
                                                                    <SelectItem key={produto.id} value={produto.id}>
                                                                        {produto.nome}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    );
                                                }}
                                            />
                                            {errors.insumos?.[index]?.produto_id && (
                                                <p className="text-xs text-destructive">{errors.insumos[index]?.produto_id?.message}</p>
                                            )}
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor={`insumos.${index}.dose_por_ha`} className="text-xs">Dose/ha</Label>
                                            <Input
                                                id={`insumos.${index}.dose_por_ha`}
                                                type="number"
                                                step="0.01"
                                                className="h-8 text-xs rounded-sm"
                                                placeholder="0.00"
                                                {...register(`insumos.${index}.dose_por_ha`, {
                                                    valueAsNumber: true,
                                                    validate: (value) => Number.isFinite(value) && value > 0 || "Informe uma dose por hectare maior que zero.",
                                                })}
                                            />
                                            {errors.insumos?.[index]?.dose_por_ha && (
                                                <p className="text-xs text-destructive">{errors.insumos[index]?.dose_por_ha?.message}</p>
                                            )}
                                            {Number(areaAplicadaCreate) > 0 && Number(insumosCreateValues[index]?.dose_por_ha) > 0 && insumosCreateValues[index]?.unidade && (
                                                <p className="text-[11px] text-muted-foreground">
                                                    Total nesta operação: {(Number(areaAplicadaCreate) * Number(insumosCreateValues[index]?.dose_por_ha)).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {insumosCreateValues[index]?.unidade}
                                                </p>
                                            )}
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor={`insumos.${index}.unidade`} className="text-xs">Unidade do produto</Label>
                                            <Input
                                                id={`insumos.${index}.unidade`}
                                                className="h-8 text-xs rounded-sm"
                                                placeholder="Definida pelo produto"
                                                readOnly
                                                value={insumosCreateValues[index]?.unidade ?? ""}
                                                {...register(`insumos.${index}.unidade`, { required: "A unidade não foi carregada do cadastro do produto." })}
                                            />
                                            {errors.insumos?.[index]?.unidade && (
                                                <p className="text-xs text-destructive">{errors.insumos[index]?.unidade?.message}</p>
                                            )}
                                        </div>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0 md:self-end"
                                            onClick={() => removeInsumo(index)}
                                        >
                                            <Trash2 className="size-4" />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                            {previewCreate && (
                                <div className="space-y-3 rounded-sm border border-emerald-500/30 bg-emerald-500/5 p-4">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                                            Conferência de Impacto (Estoque FIFO e Custo)
                                        </h4>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            className="h-7 text-xs"
                                            onClick={() => {
                                                setPreviewCreate(null);
                                                setPendingCreateData(null);
                                            }}
                                        >
                                            Alterar dados
                                        </Button>
                                    </div>
                                    <div className="grid grid-cols-3 gap-3 text-xs">
                                        <div className="rounded-sm border bg-background p-2.5">
                                            <p className="text-muted-foreground">Custo dos insumos</p>
                                            <p className="font-semibold tabular-nums">{moeda(previewCreate.custo_insumos_estimado)}</p>
                                        </div>
                                        <div className="rounded-sm border bg-background p-2.5">
                                            <p className="text-muted-foreground">Custo adicional</p>
                                            <p className="font-semibold tabular-nums">{moeda(previewCreate.custo_adicional)}</p>
                                        </div>
                                        <div className="rounded-sm border bg-background p-2.5">
                                            <p className="text-muted-foreground">Total na safra ({moeda(previewCreate.custo_por_ha_estimado)}/ha)</p>
                                            <p className="font-semibold tabular-nums text-emerald-700">{moeda(previewCreate.custo_total_estimado)}</p>
                                        </div>
                                    </div>
                                    {previewCreate.insumos.length > 0 && (
                                        <div className="space-y-1.5 text-xs">
                                            {previewCreate.insumos.map((item) => (
                                                <div key={item.produto_id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border bg-background px-3 py-2">
                                                    <div>
                                                        <span className="font-medium">{item.produto_nome}</span>
                                                        <span className="ml-2 text-muted-foreground tabular-nums">
                                                            Baixar: {item.quantidade_necessaria} {item.unidade}
                                                        </span>
                                                        {item.lotes.length > 0 && (
                                                            <span className="ml-2 text-[11px] text-muted-foreground">
                                                                (Lotes: {item.lotes.map((l) => `${l.numero_lote}: ${l.quantidade_consumida}`).join(", ")})
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="tabular-nums">
                                                        {item.estoque_suficiente ? (
                                                            <span className="text-emerald-700">
                                                                Saldo: {item.saldo_disponivel} → {item.saldo_apos_baixa} {item.unidade}
                                                            </span>
                                                        ) : (
                                                            <span className="font-medium text-destructive">
                                                                Saldo insuficiente ({item.saldo_disponivel} {item.unidade})
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </DialogBody>
                        <DialogFooter className="gap-2 border-t px-6 py-4 sm:gap-0">
                            <Button variant="outline" size="sm" type="button" onClick={() => setIsAddOpen(false)} className="rounded-sm">
                                <XCircle className="size-3.5 mr-1.5" />
                                Cancelar
                            </Button>
                            {!previewCreate ? (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    type="submit"
                                    disabled={previewCreateMutation.isPending}
                                    className="rounded-sm border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                                >
                                    <CheckCircle2 className="size-3.5 mr-1.5" />
                                    {previewCreateMutation.isPending ? "Simulando..." : "Conferir impacto e registrar"}
                                </Button>
                            ) : (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    type="submit"
                                    disabled={criarMutation.isPending || !previewCreate.estoque_suficiente}
                                    className="rounded-sm border-emerald-500 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                >
                                    <CheckCircle2 className="size-3.5 mr-1.5" />
                                    {criarMutation.isPending ? "Registrando..." : "Confirmar Execução e Baixar Estoque"}
                                </Button>
                            )}
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={!!editOperacao} onOpenChange={(open) => { if (!open) setEditOperacao(null); }}>
                <DialogContent className="sm:max-w-[520px]">
                    <form onSubmit={handleSubmitEdit((data) => {
                        if (!editOperacao) return;
                        editarMutation.mutate({
                            operacaoId: editOperacao.id,
                            data,
                            apenasMetadados: editOperacao.status === "REALIZADA",
                        });
                    })}>
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2.5">
                                <div className="size-8 rounded-sm bg-primary/10 flex items-center justify-center shrink-0">
                                    <Pencil className="size-4 text-primary" />
                                </div>
                                {editOperacao?.status === "REALIZADA" ? "Editar Descrição da Operação" : "Editar Operação Planejada (OS)"}
                            </DialogTitle>
                        </DialogHeader>
                        <DialogBody className="space-y-4">
                            {editOperacao?.status === "REALIZADA" && (
                                <Alert className="rounded-sm border-amber-500/30 bg-amber-500/5">
                                    <Lock className="size-4 text-amber-600" />
                                    <AlertTitle className="text-xs font-semibold">Campos econômicos e de estoque bloqueados</AlertTitle>
                                    <AlertDescription className="text-xs">
                                        Esta operação já baixou estoque e apropriou custo. Apenas a descrição pode ser editada. Para corrigir data, área, insumos ou valores, utilize <strong>Estornar Execução</strong> na tabela.
                                    </AlertDescription>
                                </Alert>
                            )}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-medium">Tipo</Label>
                                    <Controller
                                        name="tipo"
                                        control={controlEdit}
                                        render={({ field }) => (
                                            <Select onValueChange={field.onChange} value={field.value} disabled={editOperacao?.status === "REALIZADA"}>
                                                <SelectTrigger className="rounded-sm">
                                                    <SelectValue placeholder={tipoEditSelecionado?.descricao || tipoEditSelecionado?.tipo_operacao || "Selecionar..."} />
                                                </SelectTrigger>
                                                <SelectContent className="rounded-sm">
                                                    {tiposOperacao.map(t => <SelectItem key={t.id} value={t.tipo_operacao} className="rounded-sm">{t.descricao || t.tipo_operacao}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        )}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-medium">Fase</Label>
                                    <Controller
                                        name="fase_safra"
                                        control={controlEdit}
                                        render={({ field }) => (
                                            <Select onValueChange={field.onChange} value={field.value} disabled={editOperacao?.status === "REALIZADA"}>
                                                <SelectTrigger className="rounded-sm">
                                                    <SelectValue placeholder={faseEditSelecionada?.label || "Fase"} />
                                                </SelectTrigger>
                                                <SelectContent className="rounded-sm">
                                                    {FASES.map(f => <SelectItem key={f.key} value={f.key} className="rounded-sm">{f.label}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        )}
                                    />
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-xs font-medium">Descrição</Label>
                                <Input className="rounded-sm" {...registerEdit("descricao", { required: true })} />
                            </div>
                            <div className="grid grid-cols-3 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-medium">Data</Label>
                                    <Input className="rounded-sm" type="date" disabled={editOperacao?.status === "REALIZADA"} {...registerEdit("data_realizada", { required: true })} />
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-medium">Área (ha)</Label>
                                    <Input
                                        className="rounded-sm"
                                        type="number"
                                        step="0.01"
                                        disabled={editOperacao?.status === "REALIZADA"}
                                        max={limiteAreaEdit ?? undefined}
                                        {...registerEdit("area_aplicada_ha", {
                                            required: "Área aplicada é obrigatória",
                                            validate: (value) => {
                                                const numero = Number(value);
                                                if (!Number.isFinite(numero) || numero <= 0) {
                                                    return "Área aplicada deve ser maior que zero";
                                                }
                                                if (limiteAreaEdit != null && numero > limiteAreaEdit) {
                                                    return `Área aplicada não pode ser maior que ${limiteAreaEdit} ha`;
                                                }
                                                return true;
                                            },
                                        })}
                                    />
                                    {editErrors.area_aplicada_ha && (
                                        <p className="text-xs text-destructive">{editErrors.area_aplicada_ha.message}</p>
                                    )}
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="flex items-center gap-1.5 text-xs font-medium">
                                        Custo Adicional (R$)
                                        <FieldHelp text="Informe apenas custos manuais (hora-máquina ou serviço terceirizado). O custo dos insumos do estoque é somado automaticamente." />
                                    </Label>
                                    <Input className="rounded-sm" type="number" step="0.01" disabled={editOperacao?.status === "REALIZADA"} {...registerEdit("custo_total")} />
                                </div>
                            </div>
                            <div className="space-y-3 rounded-sm border bg-muted/20 p-4">
                                <div className="flex items-center justify-between">
                                    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase text-muted-foreground">
                                        <Sprout className="size-3.5" /> Insumos vinculados
                                    </h4>
                                    {editOperacao?.status !== "REALIZADA" && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="rounded-sm h-8 text-xs"
                                            onClick={() => appendEditInsumo({ produto_id: "", dose_por_ha: 0, unidade: "L" })}
                                        >
                                            <Plus className="size-3.5 mr-1" />
                                            Adicionar
                                        </Button>
                                    )}
                                </div>
                                {editInsumosFields.length ? (
                                    <div className="space-y-2">
                                        {editInsumosFields.map((field, index) => (
                                            <div key={field.id} className="flex items-end gap-3 rounded-sm border bg-background p-3">
                                                <div className="flex-1 space-y-2">
                                                    <Label htmlFor={`edit.insumos.${index}.produto_id`}>Produto</Label>
                                                    <Controller
                                                        name={`insumos.${index}.produto_id`}
                                                        control={controlEdit}
                                                        render={({ field: f }) => {
                                                            const produtoSelecionado = produtos.find((produto) => produto.id === f.value);
                                                            return (
                                                                <Select value={f.value || ""} onValueChange={f.onChange} disabled={editOperacao?.status === "REALIZADA"}>
                                                                    <SelectTrigger id={`edit.insumos.${index}.produto_id`} className="h-8 text-xs rounded-sm">
                                                                        <SelectValue placeholder={produtoSelecionado ? produtoSelecionado.nome : "Selecionar produto"} />
                                                                    </SelectTrigger>
                                                                    <SelectContent className="rounded-sm">
                                                                        {produtos.map((produto) => (
                                                                            <SelectItem key={produto.id} value={produto.id}>
                                                                                {produto.nome}
                                                                            </SelectItem>
                                                                        ))}
                                                                    </SelectContent>
                                                                </Select>
                                                            );
                                                        }}
                                                    />
                                                </div>
                                                <div className="w-24 space-y-2">
                                                    <Label htmlFor={`edit.insumos.${index}.dose_por_ha`} className="text-xs">Dose/ha</Label>
                                                    <Input
                                                        id={`edit.insumos.${index}.dose_por_ha`}
                                                        type="number"
                                                        step="0.01"
                                                        disabled={editOperacao?.status === "REALIZADA"}
                                                        className="h-8 text-xs rounded-sm"
                                                        placeholder="0.00"
                                                        {...registerEdit(`insumos.${index}.dose_por_ha`, { valueAsNumber: true })}
                                                    />
                                                </div>
                                                <div className="w-20 space-y-2">
                                                    <Label htmlFor={`edit.insumos.${index}.unidade`} className="text-xs">Unidade</Label>
                                                    <Input
                                                        id={`edit.insumos.${index}.unidade`}
                                                        disabled={editOperacao?.status === "REALIZADA"}
                                                        className="h-8 text-xs rounded-sm"
                                                        placeholder="L"
                                                        {...registerEdit(`insumos.${index}.unidade`)}
                                                    />
                                                </div>
                                                {editOperacao?.status !== "REALIZADA" && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-9 w-9 text-muted-foreground hover:text-destructive shrink-0"
                                                        onClick={() => removeEditInsumo(index)}
                                                    >
                                                        <Trash2 className="size-4" />
                                                    </Button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-sm text-muted-foreground">Nenhum insumo vinculado a esta operação.</p>
                                )}
                            </div>
                        </DialogBody>
                        <DialogFooter className="gap-2 sm:gap-0 pt-2">
                            <Button variant="outline" size="sm" type="button" onClick={() => setEditOperacao(null)} className="rounded-sm">
                                <XCircle className="size-3.5 mr-1.5" />
                                Cancelar
                            </Button>
                            <Button size="sm" variant="outline" type="submit" disabled={editarMutation.isPending} className="rounded-sm border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800">
                                <CheckCircle2 className="size-3.5 mr-1.5" />
                                Salvar Ajustes
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
            {/* Modal Concluir / Apontar Execução de OS planejada */}
            <Dialog open={!!concluirOperacao} onOpenChange={(open) => { if (!open) setConcluirOperacao(null); }}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2.5">
                            <div className="size-8 rounded-sm bg-emerald-500/10 flex items-center justify-center shrink-0">
                                <CheckCircle2 className="size-4 text-emerald-600" />
                            </div>
                            Concluir / Apontar Execução da OS
                        </DialogTitle>
                    </DialogHeader>
                    <DialogBody className="space-y-4">
                        {concluirOperacao && (
                            <>
                                <div className="rounded-sm border bg-muted/30 p-3 text-xs space-y-1">
                                    <p className="font-semibold text-sm">{concluirOperacao.descricao}</p>
                                    <p className="text-muted-foreground">
                                        Talhão: <strong>{todasAreas.find((a) => a.id === concluirOperacao.talhao_id)?.nome ?? "—"}</strong> · Área: <strong>{concluirOperacao.area_aplicada_ha ?? 0} ha</strong>
                                    </p>
                                </div>
                                {loadingPreviewConcluir ? (
                                    <Skeleton className="h-24 w-full" />
                                ) : previewConcluir ? (
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-3 gap-3 text-xs">
                                            <div className="rounded-sm border p-2.5">
                                                <p className="text-muted-foreground">Custo dos insumos</p>
                                                <p className="font-semibold tabular-nums">{moeda(previewConcluir.custo_insumos_estimado)}</p>
                                            </div>
                                            <div className="rounded-sm border p-2.5">
                                                <p className="text-muted-foreground">Custo adicional</p>
                                                <p className="font-semibold tabular-nums">{moeda(previewConcluir.custo_adicional)}</p>
                                            </div>
                                            <div className="rounded-sm border p-2.5">
                                                <p className="text-muted-foreground">Total na safra</p>
                                                <p className="font-semibold tabular-nums text-emerald-700">{moeda(previewConcluir.custo_total_estimado)}</p>
                                            </div>
                                        </div>
                                        {previewConcluir.insumos.length > 0 && (
                                            <div className="space-y-1.5 text-xs">
                                                {previewConcluir.insumos.map((item) => (
                                                    <div key={item.produto_id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border px-3 py-2">
                                                        <div>
                                                            <span className="font-medium">{item.produto_nome}</span>
                                                            <span className="ml-2 text-muted-foreground tabular-nums">
                                                                {item.quantidade_necessaria} {item.unidade}
                                                            </span>
                                                            {item.lotes.length > 0 && (
                                                                <span className="ml-2 text-[11px] text-muted-foreground">
                                                                    (FIFO: {item.lotes.map((l) => `${l.numero_lote}: ${l.quantidade_consumida}`).join(", ")})
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span className={item.estoque_suficiente ? "text-emerald-700 tabular-nums" : "text-destructive font-medium tabular-nums"}>
                                                            {item.saldo_disponivel} → {item.saldo_apos_baixa} {item.unidade}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ) : null}
                            </>
                        )}
                    </DialogBody>
                    <DialogFooter className="gap-2 sm:gap-0 pt-2">
                        <Button variant="outline" size="sm" type="button" onClick={() => setConcluirOperacao(null)} className="rounded-sm">
                            <XCircle className="size-3.5 mr-1.5" />
                            Cancelar
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            type="button"
                            disabled={concluirMutation.isPending || loadingPreviewConcluir || (previewConcluir ? !previewConcluir.estoque_suficiente : false)}
                            onClick={() => concluirOperacao && concluirMutation.mutate(concluirOperacao.id)}
                            className="rounded-sm border-emerald-500 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        >
                            <CheckCircle2 className="size-3.5 mr-1.5" />
                            {concluirMutation.isPending ? "Confirmando..." : "Confirmar Execução e Baixar Estoque"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Modal Estornar Execução */}
            <Dialog open={!!estornarOperacao} onOpenChange={(open) => { if (!open) setEstornarOperacao(null); }}>
                <DialogContent className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2.5">
                            <div className="size-8 rounded-sm bg-rose-500/10 flex items-center justify-center shrink-0">
                                <RotateCcw className="size-4 text-rose-600" />
                            </div>
                            Estornar Execução da Operação
                        </DialogTitle>
                    </DialogHeader>
                    <DialogBody className="space-y-4">
                        <Alert className="rounded-sm border-rose-500/30 bg-rose-500/5">
                            <AlertTitle className="text-xs font-semibold text-rose-700">Ação auditada e irreversível</AlertTitle>
                            <AlertDescription className="text-xs text-rose-700/90">
                                O estorno gera lançamento de <strong>DEVOLUÇÃO</strong> no estoque, reverte o custo apropriado na safra e marca esta operação como <strong>ESTORNADA</strong> (somente leitura).
                            </AlertDescription>
                        </Alert>
                        <div className="space-y-1.5">
                            <Label htmlFor="motivo-estorno" className="text-xs font-medium">
                                Motivo obrigatório do estorno
                            </Label>
                            <Textarea
                                id="motivo-estorno"
                                rows={3}
                                className="rounded-sm text-sm"
                                placeholder="Ex: Quantidade aplicada informada incorretamente ou talhão errado..."
                                value={motivoEstorno}
                                onChange={(e) => setMotivoEstorno(e.target.value)}
                            />
                        </div>
                    </DialogBody>
                    <DialogFooter className="gap-2 sm:gap-0 pt-2">
                        <Button variant="outline" size="sm" type="button" onClick={() => setEstornarOperacao(null)} className="rounded-sm">
                            <XCircle className="size-3.5 mr-1.5" />
                            Cancelar
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            type="button"
                            disabled={estornarMutation.isPending || motivoEstorno.trim().length < 5}
                            onClick={() => estornarOperacao && estornarMutation.mutate({ operacaoId: estornarOperacao.id, motivo: motivoEstorno })}
                            className="rounded-sm border-rose-300 text-rose-700 hover:bg-rose-50"
                        >
                            <RotateCcw className="size-3.5 mr-1.5" />
                            {estornarMutation.isPending ? "Estornando..." : "Confirmar Estorno"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
