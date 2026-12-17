"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCheck,
  Eye,
  HelpCircle,
  History,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Stamp,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  ANTIFRAUD_CODE_META,
  filterCompatibleStations,
  formatPondaxisOrderOrigin,
  formatPondaxisOrderLabel,
  formatPondaxisScaleType,
  formatPondaxisWeighingType,
  getPondaxisErrorMessage,
  type PondaxisConfig,
  type PondaxisEvent,
  type PondaxisInboundEvent,
  type PondaxisOfficialMark,
  type PondaxisOrder,
  type PondaxisResultHistory,
  type PondaxisStation,
  type PondaxisWebhook,
  toArray,
  toPaginated,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

const formatDateTime = (value?: string | null) => {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("pt-BR");
};

function FieldHelp({ text }: { text: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="inline-flex text-muted-foreground hover:text-foreground" aria-label={text}>
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const INITIAL_ORDER_FORM = {
  descricao: "",
  tipo_balanca: "RODOVIARIA" as "RODOVIARIA" | "CURRAL" | "ESTOQUE",
  estacao_id: "",
  peso_previsto_kg: "",
  fracionado: false,
  external_reference: "",
  correlation_id: "",
  subject_type: "VEICULO" as "VEICULO" | "ANIMAL" | "PRODUTO" | "VOLUME",
  tipo_pesagem: "UNICA" as "UNICA" | "DUPLA" | "DUPLA_ENTRADA_DESCARGA" | "DUPLA_SAIDA_CARREGAMENTO" | "MULTIPLA",
  natureza_operacao: "RECEBIMENTO" as "RECEBIMENTO" | "EXPEDICAO" | "TRANSFERENCIA" | "DEVOLUCAO" | "OUTRA",
  modalidade: "UNICA" as "UNICA" | "MULTIPLA",
  data_agendada: "",
  numero_documento_fiscal: "",
  placa: "",
  motorista_documento: "",
  produto_codigo: "",
  participante_documento: "",
  filial_documento: "",
  lote_codigo: "",
  categoria_animal_codigo: "",
  observacoes: "",
};

export function TaraOrders() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<(string | null)[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [natureFilter, setNatureFilter] = useState<string>("");
  const [subjectFilter, setSubjectFilter] = useState<string>("");
  const [searchText, setSearchText] = useState<string>("");
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [redirectTarget, setRedirectTarget] = useState<PondaxisOrder | null>(null);
  const [redirectStationId, setRedirectStationId] = useState<string>("");
  const [cancelTarget, setCancelTarget] = useState<PondaxisOrder | null>(null);
  const [cancelMotivo, setCancelMotivo] = useState<string>("");
  const [abortInProgress, setAbortInProgress] = useState<boolean>(false);
  const [markForm, setMarkForm] = useState({ pesagem_entrada_id: "", pesagem_saida_id: "", justificativa: "" });
  const [form, setForm] = useState(INITIAL_ORDER_FORM);

  const stationsQuery = useQuery({
    queryKey: ["tara-stations"],
    queryFn: async () => toArray<PondaxisStation>(await apiFetch<unknown>("/integracoes/tara/stations", { suppressErrorLog: true })),
    retry: false,
  });

  const config = useQuery({
    queryKey: ["tara-config"],
    queryFn: () => apiFetch<PondaxisConfig>("/integracoes/tara/config", { suppressErrorLog: true }),
    retry: false,
  });

  const ordersQuery = useQuery({
    queryKey: ["tara-orders", cursor, statusFilter],
    queryFn: async () =>
      toPaginated<PondaxisOrder>(
        await apiFetch<unknown>("/integracoes/tara/orders", {
          params: {
            limit: 50,
            ...(cursor ? { cursor } : {}),
            ...(statusFilter ? { status: statusFilter } : {}),
          },
        })
      ),
  });

  const orderDetailQuery = useQuery({
    queryKey: ["tara-order-detail", selectedOrderId],
    queryFn: () => apiFetch<PondaxisOrder>(`/integracoes/tara/orders/${encodeURIComponent(selectedOrderId!)}`),
    enabled: Boolean(selectedOrderId),
  });

  const officialMarksQuery = useQuery({
    queryKey: ["tara-order-marks", selectedOrderId],
    queryFn: async () =>
      toArray<PondaxisOfficialMark>(
        await apiFetch<unknown>(`/integracoes/tara/orders/${encodeURIComponent(selectedOrderId!)}/official-marks`)
      ),
    enabled: Boolean(selectedOrderId),
  });

  const resultHistoryQuery = useQuery({
    queryKey: ["tara-order-history", selectedOrderId],
    queryFn: async () =>
      toArray<PondaxisResultHistory>(
        await apiFetch<unknown>(`/integracoes/tara/orders/${encodeURIComponent(selectedOrderId!)}/result-history`)
      ),
    enabled: Boolean(selectedOrderId),
  });

  const create = useMutation({
    mutationFn: () =>
      apiFetch<PondaxisOrder>("/integracoes/tara/orders", {
        method: "POST",
        body: {
          client_system: config.data?.client_system || "DeepFarms",
          client_tenant_id: config.data?.client_tenant_id || config.data?.tenant_id || "default",
          external_reference: form.external_reference.trim(),
          correlation_id: form.correlation_id.trim() || form.external_reference.trim(),
          subject_type: form.subject_type,
          ...(form.estacao_id ? { estacao_id: form.estacao_id } : {}),
          tipo_pesagem: form.tipo_pesagem,
          natureza_operacao: form.natureza_operacao,
          modalidade: form.tipo_pesagem === "MULTIPLA" ? "MULTIPLA" : form.modalidade,
          ...(form.data_agendada ? { data_agendada: form.data_agendada } : {}),
          ...(form.numero_documento_fiscal ? { numero_documento_fiscal: form.numero_documento_fiscal.trim() } : {}),
          contexto: {
            tipo_balanca: form.tipo_balanca,
            ...(form.descricao.trim() ? { descricao: form.descricao.trim() } : {}),
            ...(Number(form.peso_previsto_kg) > 0 ? { peso_previsto_kg: Number(form.peso_previsto_kg) } : {}),
            ...(form.fracionado ? { fracionado: true } : {}),
            ...(form.placa ? { placa: form.placa.trim().toUpperCase() } : {}),
            ...(form.motorista_documento ? { motorista_documento: form.motorista_documento.replace(/\D/g, "") } : {}),
            ...(form.produto_codigo ? { produto_codigo: form.produto_codigo.trim() } : {}),
            ...(form.participante_documento ? { participante_documento: form.participante_documento.replace(/\D/g, "") } : {}),
            ...(form.filial_documento ? { filial_documento: form.filial_documento.replace(/\D/g, "") } : {}),
            ...(form.lote_codigo ? { lote_codigo: form.lote_codigo.trim() } : {}),
            ...(form.categoria_animal_codigo ? { categoria_animal_codigo: form.categoria_animal_codigo.trim() } : {}),
            ...(form.observacoes ? { observacoes: form.observacoes.trim() } : {}),
          },
        },
      }),
    onSuccess: () => {
      setCursor(null);
      setHistory([]);
      setForm(INITIAL_ORDER_FORM);
      setShowCreateDialog(false);
      cache.invalidateQueries({ queryKey: ["tara-orders"] });
      toast({ title: "Ordem criada no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Incompatibilidade ou erro ao criar ordem",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const redirectStation = useMutation({
    mutationFn: ({ orderId, estacaoId }: { orderId: string; estacaoId: string | null }) =>
      apiFetch(`/integracoes/tara/orders/${encodeURIComponent(orderId)}/station`, {
        method: "PATCH",
        body: { estacao_id: estacaoId },
      }),
    onSuccess: () => {
      setRedirectTarget(null);
      setRedirectStationId("");
      cache.invalidateQueries({ queryKey: ["tara-orders"] });
      toast({ title: "Ordem redirecionada para a nova estação." });
    },
    onError: (err) => {
      toast({
        title: "Não foi possível redirecionar estação",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const cancelOrder = useMutation({
    mutationFn: ({ orderId, motivo, abort }: { orderId: string; motivo: string; abort: boolean }) =>
      apiFetch(`/integracoes/tara/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        body: {
          ...(motivo.trim() ? { motivo: motivo.trim() } : {}),
          abort_in_progress: abort,
        },
      }),
    onSuccess: () => {
      setCancelTarget(null);
      setCancelMotivo("");
      setAbortInProgress(false);
      cache.invalidateQueries({ queryKey: ["tara-orders"] });
      toast({ title: "Ordem cancelada no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Não foi possível cancelar a ordem",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const createMark = useMutation({
    mutationFn: () =>
      apiFetch(`/integracoes/tara/orders/${encodeURIComponent(selectedOrderId!)}/official-marks`, {
        method: "POST",
        body: {
          ...(markForm.pesagem_entrada_id ? { pesagem_entrada_id: markForm.pesagem_entrada_id.trim() } : {}),
          ...(markForm.pesagem_saida_id ? { pesagem_saida_id: markForm.pesagem_saida_id.trim() } : {}),
          justificativa: markForm.justificativa.trim(),
        },
      }),
    onSuccess: () => {
      setMarkForm({ pesagem_entrada_id: "", pesagem_saida_id: "", justificativa: "" });
      cache.invalidateQueries({ queryKey: ["tara-order-marks", selectedOrderId] });
      cache.invalidateQueries({ queryKey: ["tara-order-history", selectedOrderId] });
      toast({ title: "Marco oficial registrado no Pondaxis." });
    },
  });

  const filteredItems = useMemo(() => {
    const items = toArray<PondaxisOrder>(ordersQuery.data?.items);
    const term = searchText.trim().toLowerCase();
    return items.filter((row) => {
      if (natureFilter && row.natureza_operacao !== natureFilter) return false;
      if (subjectFilter && row.subject_type !== subjectFilter) return false;
      if (!term) return true;
      const haystack = [
        row.external_reference,
        row.referencia_externa,
        row.correlation_id,
        row.numero_documento_fiscal,
        row.contexto?.placa,
        row.contexto?.produto_codigo,
        row.contexto?.lote_codigo,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [ordersQuery.data, natureFilter, subjectFilter, searchText]);

  return (
    <div className="space-y-6">
      <Card className="rounded-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Ordens de Pesagem (Pondaxis)</CardTitle>
            <CardDescription className="text-xs">
              Gerencie ordens agrícolas e pecuárias sincronizadas com a balança.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              onClick={() => ordersQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Atualizar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              onClick={() => setShowCreateDialog(true)}
            >
              <Plus className="h-3.5 w-3.5" /> Nova Ordem de Pesagem
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <Input
              placeholder="Buscar por placa, referência ou NF..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="h-8 text-xs rounded-sm"
            />
            <Select
              value={statusFilter || "__ALL__"}
              onValueChange={(v) => {
                setCursor(null);
                setHistory([]);
                setStatusFilter(v === "__ALL__" ? "" : v);
              }}
            >
              <SelectTrigger aria-label="Filtrar por status">
                <SelectValue placeholder="Todos os status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__ALL__">Todos os status</SelectItem>
                <SelectItem value="ABERTA">Aberta</SelectItem>
                <SelectItem value="EM_ANDAMENTO">Em andamento</SelectItem>
                <SelectItem value="CONCLUIDA">Concluída</SelectItem>
                <SelectItem value="CANCELADA">Cancelada</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={natureFilter || "__ALL__"}
              onValueChange={(v) => setNatureFilter(v === "__ALL__" ? "" : v)}
            >
              <SelectTrigger aria-label="Filtrar por natureza">
                <SelectValue placeholder="Todas as naturezas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__ALL__">Todas as naturezas</SelectItem>
                <SelectItem value="RECEBIMENTO">Recebimento</SelectItem>
                <SelectItem value="EXPEDICAO">Expedição</SelectItem>
                <SelectItem value="TRANSFERENCIA">Transferência</SelectItem>
                <SelectItem value="DEVOLUCAO">Devolução</SelectItem>
                <SelectItem value="OUTRA">Outra</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={subjectFilter || "__ALL__"}
              onValueChange={(v) => setSubjectFilter(v === "__ALL__" ? "" : v)}
            >
              <SelectTrigger aria-label="Filtrar por objeto">
                <SelectValue placeholder="Veículo & Animal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__ALL__">Veículo & Animal</SelectItem>
                <SelectItem value="VEICULO">Veículo</SelectItem>
                <SelectItem value="ANIMAL">Animal</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {ordersQuery.isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : ordersQuery.isError ? (
            <Alert variant="destructive" className="rounded-sm">
              <AlertTitle>Falha na consulta de ordens</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(ordersQuery.error)}</AlertDescription>
            </Alert>
          ) : filteredItems.length === 0 ? (
            <p className="rounded-sm border border-dashed p-6 text-center text-sm text-muted-foreground">
              Nenhuma ordem encontrada para os filtros selecionados.
            </p>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-sm border p-3 text-sm"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">
                        {formatPondaxisOrderLabel(row)}
                      </p>
                      {row.contexto?.placa && (
                        <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
                          {row.contexto.placa}
                        </Badge>
                      )}
                      {row.numero_documento_fiscal && (
                        <Badge variant="outline" className="rounded-sm text-[11px]">
                          NF {row.numero_documento_fiscal}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatPondaxisScaleType(row.contexto, row.subject_type)} · {formatPondaxisWeighingType(row.tipo_pesagem)}
                      {row.natureza_operacao ? ` · ${row.natureza_operacao}` : ""}
                      {row.contexto?.produto_codigo ? ` · Produto: ${row.contexto.produto_codigo}` : ""}
                      {row.contexto?.lote_codigo ? ` · Lote: ${row.contexto.lote_codigo}` : ""}
                      {row.contexto?.safra_nome ? ` · Safra: ${row.contexto.safra_nome}` : ""}
                      {row.contexto?.talhao_nome ? ` · Talhão: ${row.contexto.talhao_nome}` : ""}
                      {(row.external_reference || row.referencia_externa || "").startsWith("agricola:romaneio:") && (row.contexto?.commodity_nome || row.contexto?.produto_nome)
                        ? ` · Commodity: ${row.contexto.commodity_nome || row.contexto.produto_nome}${row.contexto.commodity_codigo ? ` (${row.contexto.commodity_codigo})` : ""}`
                        : ""}
                      {` · ${formatDateTime(row.created_at)}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Processo gerador: {formatPondaxisOrderOrigin(row)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="rounded-sm text-xs">
                      {row.status}
                    </Badge>
                    {["ABERTA", "PENDENTE", "EM_PESAGEM", "EM_ANDAMENTO"].includes((row.status || "").toUpperCase()) && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Redirecionar estação"
                          onClick={() => {
                            setRedirectTarget(row);
                            setRedirectStationId("");
                          }}
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm text-destructive hover:text-destructive"
                          title="Cancelar ordem"
                          onClick={() => {
                            setCancelTarget(row);
                            setCancelMotivo("");
                            setAbortInProgress(false);
                          }}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 rounded-sm"
                      title="Detalhes da ordem"
                      onClick={() => setSelectedOrderId(row.id)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm text-xs"
              disabled={history.length === 0}
              onClick={() => {
                setCursor(history.at(-1) ?? null);
                setHistory(history.slice(0, -1));
              }}
            >
              Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm text-xs"
              disabled={!ordersQuery.data?.next_cursor}
              onClick={() => {
                setHistory([...history, cursor]);
                setCursor(ordersQuery.data?.next_cursor ?? null);
              }}
            >
              Próxima
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Nova Ordem de Pesagem</DialogTitle>
            <DialogDescription>
              Envie uma ordem programada para a fila das estações Pondaxis.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <DialogBody className="grid gap-4 px-4 py-4 sm:px-6 md:grid-cols-2">
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="order-description" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Descrição
              </Label>
              <Input
                id="order-description"
                maxLength={160}
                placeholder="Ex.: Pedido #PC-0042 — Soja / Lote Engorda 01 / Adubo NPK"
                className="h-8 text-xs rounded-sm"
                value={form.descricao}
                onChange={(e) => setForm({ ...form, descricao: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="order-scale-type" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Tipo de balança
              </Label>
              <Select
                value={form.tipo_balanca}
                onValueChange={(v) => {
                  const tipoBalanca = v as "RODOVIARIA" | "CURRAL" | "ESTOQUE";
                  if (tipoBalanca === "RODOVIARIA") {
                    setForm({ ...form, tipo_balanca: tipoBalanca, estacao_id: "", subject_type: "VEICULO", tipo_pesagem: "DUPLA", modalidade: "UNICA" });
                  } else if (tipoBalanca === "CURRAL") {
                    setForm({ ...form, tipo_balanca: tipoBalanca, estacao_id: "", subject_type: "ANIMAL", tipo_pesagem: "UNICA", modalidade: "UNICA" });
                  } else {
                    setForm({ ...form, tipo_balanca: tipoBalanca, estacao_id: "", subject_type: "PRODUTO", tipo_pesagem: "UNICA", modalidade: "UNICA" });
                  }
                }}
              >
                <SelectTrigger id="order-scale-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RODOVIARIA">Balança Rodoviária</SelectItem>
                  <SelectItem value="CURRAL">Balança de Curral</SelectItem>
                  <SelectItem value="ESTOQUE">Balança de Estoque</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-station" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Estação compatível (opcional)
              </Label>
              <Select
                value={form.estacao_id || "__AUTO__"}
                onValueChange={(v) => setForm({ ...form, estacao_id: v === "__AUTO__" ? "" : v })}
              >
                <SelectTrigger id="order-station">
                  <SelectValue placeholder="Qualquer estação compatível" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__AUTO__">Qualquer estação compatível</SelectItem>
                  {filterCompatibleStations(
                    stationsQuery.data ?? [],
                    form.tipo_balanca,
                    Number(form.peso_previsto_kg) || null,
                    form.fracionado
                  ).map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      {st.nome || st.codigo || "Estação"}
                      {st.capacidade_maxima_kg != null ? ` (${Number(st.capacidade_maxima_kg).toLocaleString("pt-BR")} kg)` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-expected-weight" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Peso previsto (kg)
              </Label>
              <Input
                id="order-expected-weight"
                type="number"
                min="0"
                step="0.01"
                placeholder="Ex.: 32000"
                className="h-8 text-xs rounded-sm"
                value={form.peso_previsto_kg}
                onChange={(e) => setForm({ ...form, peso_previsto_kg: e.target.value })}
              />
            </div>
            <div className="flex items-center gap-2 md:col-span-2">
              <Checkbox
                id="order-fractioned"
                checked={form.fracionado}
                onCheckedChange={(checked) => setForm({ ...form, fracionado: Boolean(checked) })}
              />
              <Label htmlFor="order-fractioned" className="text-xs cursor-pointer">
                Pesagem fracionada (múltiplas viagens, pallets ou lotes abaixo da capacidade da balança)
              </Label>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-reference" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                Referência externa * <FieldHelp text="Identificador único no DeepFarms (ex: ROM-2026-000145). Garante idempotência." />
              </Label>
              <Input
                id="order-reference"
                required
                maxLength={180}
                placeholder="ROM-2026-000145"
                className="h-8 text-xs rounded-sm"
                value={form.external_reference}
                onChange={(e) => setForm({ ...form, external_reference: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-correlation" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                ID de correlação <FieldHelp text="Chave para agrupar safra, contrato ou manejo (ex: safra-2526-contrato-88)." />
              </Label>
              <Input
                id="order-correlation"
                maxLength={120}
                placeholder="safra-2526-contrato-88"
                className="h-8 text-xs rounded-sm"
                value={form.correlation_id}
                onChange={(e) => setForm({ ...form, correlation_id: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-subject" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Objeto</Label>
              <Select
                value={form.subject_type}
                onValueChange={(v) => setForm({ ...form, subject_type: v as "VEICULO" | "ANIMAL" })}
              >
                <SelectTrigger id="order-subject">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VEICULO">Veículo (Carga / Grãos / Insumos)</SelectItem>
                  <SelectItem value="ANIMAL">Animal (Individual / Lote Pecuário)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-type" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tipo de pesagem</Label>
              <Select
                value={form.tipo_pesagem}
                onValueChange={(v) =>
                  setForm({
                    ...form,
                    tipo_pesagem: v as typeof form.tipo_pesagem,
                    modalidade: v === "MULTIPLA" ? "MULTIPLA" : "UNICA",
                  })
                }
              >
                <SelectTrigger id="order-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UNICA">Única</SelectItem>
                  <SelectItem value="DUPLA">Dupla (Entrada + Saída)</SelectItem>
                  <SelectItem value="DUPLA_ENTRADA_DESCARGA">Dupla — Entrada e Descarga</SelectItem>
                  <SelectItem value="DUPLA_SAIDA_CARREGAMENTO">Dupla — Saída e Carregamento</SelectItem>
                  <SelectItem value="MULTIPLA">Múltipla (com Marcos Oficiais)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-nature" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Natureza da operação</Label>
              <Select
                value={form.natureza_operacao}
                onValueChange={(v) => setForm({ ...form, natureza_operacao: v as typeof form.natureza_operacao })}
              >
                <SelectTrigger id="order-nature">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RECEBIMENTO">Recebimento</SelectItem>
                  <SelectItem value="EXPEDICAO">Expedição</SelectItem>
                  <SelectItem value="TRANSFERENCIA">Transferência</SelectItem>
                  <SelectItem value="DEVOLUCAO">Devolução</SelectItem>
                  <SelectItem value="OUTRA">Outra</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-date" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Data agendada</Label>
              <Input
                id="order-date"
                type="date"
                className="h-8 text-xs rounded-sm"
                value={form.data_agendada}
                onChange={(e) => setForm({ ...form, data_agendada: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-nf" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Documento Fiscal (NF-e)</Label>
              <Input
                id="order-nf"
                placeholder="000123456"
                className="h-8 text-xs rounded-sm"
                value={form.numero_documento_fiscal}
                onChange={(e) => setForm({ ...form, numero_documento_fiscal: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-placa" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Placa do Veículo</Label>
              <Input
                id="order-placa"
                placeholder="ABC1D23"
                className="h-8 text-xs rounded-sm font-mono uppercase"
                value={form.placa}
                onChange={(e) => setForm({ ...form, placa: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-produto" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Código do Produto</Label>
              <Input
                id="order-produto"
                placeholder="SOJA-COM"
                className="h-8 text-xs rounded-sm"
                value={form.produto_codigo}
                onChange={(e) => setForm({ ...form, produto_codigo: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-motorista" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">CPF do Motorista</Label>
              <Input
                id="order-motorista"
                placeholder="12345678901"
                className="h-8 text-xs rounded-sm"
                value={form.motorista_documento}
                onChange={(e) => setForm({ ...form, motorista_documento: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-lote" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Lote / Piquete (Pecuária)</Label>
              <Input
                id="order-lote"
                placeholder="PIQ-04"
                className="h-8 text-xs rounded-sm"
                value={form.lote_codigo}
                onChange={(e) => setForm({ ...form, lote_codigo: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="order-cat" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Categoria Animal</Label>
              <Input
                id="order-cat"
                placeholder="BOI-MAGRO"
                className="h-8 text-xs rounded-sm"
                value={form.categoria_animal_codigo}
                onChange={(e) => setForm({ ...form, categoria_animal_codigo: e.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="order-obs" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Observações</Label>
              <Input
                id="order-obs"
                placeholder="Talhão 07 - Colheita Safra"
                className="h-8 text-xs rounded-sm"
                value={form.observacoes}
                onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
              />
            </div>
            {create.isError && (
              <Alert variant="destructive" className="md:col-span-2 rounded-sm">
                <AlertTitle>Falha ao criar ordem</AlertTitle>
                <AlertDescription className="text-xs">{getPondaxisErrorMessage(create.error)}</AlertDescription>
              </Alert>
            )}
            </DialogBody>
            <DialogFooter className="shrink-0 px-4 sm:px-6">
              <Button type="button" size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setShowCreateDialog(false)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" variant="outline" className="rounded-sm gap-1.5 text-xs" disabled={create.isPending}>
                {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Criar Ordem
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(redirectTarget)} onOpenChange={(open) => !open && setRedirectTarget(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Redirecionar Estação</DialogTitle>
            <DialogDescription>
              {redirectTarget ? formatPondaxisOrderLabel(redirectTarget) : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6 space-y-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Nova estação compatível
              </Label>
              <Select
                value={redirectStationId || "__AUTO__"}
                onValueChange={(v) => setRedirectStationId(v === "__AUTO__" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Liberar para qualquer estação compatível" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__AUTO__">Qualquer estação compatível</SelectItem>
                  {filterCompatibleStations(
                    stationsQuery.data ?? [],
                    redirectTarget?.contexto?.tipo_balanca ||
                      (redirectTarget?.subject_type === "ANIMAL"
                        ? "CURRAL"
                        : redirectTarget?.subject_type === "PRODUTO" || redirectTarget?.subject_type === "VOLUME"
                          ? "ESTOQUE"
                          : "RODOVIARIA"),
                    redirectTarget?.contexto?.peso_previsto_kg ?? null,
                    Boolean(redirectTarget?.contexto?.fracionado)
                  ).map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      {st.nome || st.codigo || "Estação"}
                      {st.capacidade_maxima_kg != null ? ` (${Number(st.capacidade_maxima_kg).toLocaleString("pt-BR")} kg)` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setRedirectTarget(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm text-xs gap-1"
              disabled={redirectStation.isPending}
              onClick={() =>
                redirectTarget &&
                redirectStation.mutate({
                  orderId: redirectTarget.id,
                  estacaoId: redirectStationId || null,
                })
              }
            >
              {redirectStation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowLeftRight className="h-3.5 w-3.5" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Cancelar Ordem de Pesagem</DialogTitle>
            <DialogDescription>
              {cancelTarget ? formatPondaxisOrderLabel(cancelTarget) : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6 space-y-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cancel-motivo" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Motivo do cancelamento (opcional)
              </Label>
              <Input
                id="cancel-motivo"
                maxLength={500}
                placeholder="Ex.: Caminhão não compareceu / pedido cancelado"
                className="h-8 text-xs rounded-sm"
                value={cancelMotivo}
                onChange={(e) => setCancelMotivo(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="cancel-abort"
                checked={abortInProgress}
                onCheckedChange={(checked) => setAbortInProgress(Boolean(checked))}
              />
              <Label htmlFor="cancel-abort" className="text-xs cursor-pointer">
                Abortar pesagem já em andamento (preserva capturas intermediárias)
              </Label>
            </div>
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setCancelTarget(null)}>
              Voltar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm text-xs gap-1 text-destructive border-destructive/40 hover:bg-destructive/10"
              disabled={cancelOrder.isPending}
              onClick={() =>
                cancelTarget &&
                cancelOrder.mutate({
                  orderId: cancelTarget.id,
                  motivo: cancelMotivo,
                  abort: abortInProgress,
                })
              }
            >
              {cancelOrder.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
              Confirmar Cancelamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selectedOrderId)} onOpenChange={(open) => !open && setSelectedOrderId(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Detalhes da Ordem</DialogTitle>
            <DialogDescription>
              Histórico de resultados e marcos oficiais registrados no Pondaxis.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6">
          {orderDetailQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : orderDetailQuery.data ? (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-sm border p-3">
                <div><span className="text-muted-foreground">Processo gerador:</span> <strong>{formatPondaxisOrderOrigin(orderDetailQuery.data)}</strong></div>
                {orderDetailQuery.data.contexto?.pedido_numero && (
                  <div><span className="text-muted-foreground">Código do pedido:</span> <strong>{orderDetailQuery.data.contexto.pedido_numero}</strong></div>
                )}
                <div><span className="text-muted-foreground">Status:</span> <Badge variant="secondary" className="rounded-sm text-[11px]">{orderDetailQuery.data.status}</Badge></div>
                <div><span className="text-muted-foreground">Tipo:</span> {orderDetailQuery.data.subject_type} · {orderDetailQuery.data.tipo_pesagem}</div>
                <div><span className="text-muted-foreground">Natureza:</span> {orderDetailQuery.data.natureza_operacao || "—"}</div>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold flex items-center gap-1.5"><History className="h-3.5 w-3.5" /> Histórico de Resultados</h4>
                {toArray<PondaxisResultHistory>(resultHistoryQuery.data).length === 0 ? (
                  <p className="rounded-sm border border-dashed p-3 text-muted-foreground">Nenhum resultado apurado ainda.</p>
                ) : (
                  toArray<PondaxisResultHistory>(resultHistoryQuery.data).map((h, idx) => (
                    <div key={h.id ?? idx} className="flex items-center justify-between rounded-sm border p-2">
                      <span>Bruto: {h.peso_bruto_kg ?? "—"} kg · Tara: {h.peso_tara_kg ?? "—"} kg · Líquido: <strong>{h.peso_liquido_kg ?? "—"} kg</strong></span>
                      <span className="text-muted-foreground">{formatDateTime(h.created_at)}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold flex items-center gap-1.5"><Stamp className="h-3.5 w-3.5" /> Marcos Oficiais (Pesagem Múltipla)</h4>
                {toArray<PondaxisOfficialMark>(officialMarksQuery.data).length === 0 ? (
                  <p className="rounded-sm border border-dashed p-3 text-muted-foreground">Nenhum marco oficial eleito.</p>
                ) : (
                  toArray<PondaxisOfficialMark>(officialMarksQuery.data).map((m) => (
                    <div key={m.id} className="rounded-sm border p-2">
                      <p className="font-medium">{m.justificativa}</p>
                      <p className="text-muted-foreground">Entrada: {m.pesagem_entrada_id || "—"} · Saída: {m.pesagem_saida_id || "—"}</p>
                    </div>
                  ))
                )}

                {orderDetailQuery.data.tipo_pesagem === "MULTIPLA" && (
                  <form
                    className="grid gap-2 rounded-sm border p-3 md:grid-cols-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      createMark.mutate();
                    }}
                  >
                    <Input
                      placeholder="ID pesagem entrada (opcional)"
                      className="h-8 text-xs rounded-sm"
                      value={markForm.pesagem_entrada_id}
                      onChange={(e) => setMarkForm({ ...markForm, pesagem_entrada_id: e.target.value })}
                    />
                    <Input
                      placeholder="ID pesagem saída (opcional)"
                      className="h-8 text-xs rounded-sm"
                      value={markForm.pesagem_saida_id}
                      onChange={(e) => setMarkForm({ ...markForm, pesagem_saida_id: e.target.value })}
                    />
                    <Input
                      required
                      placeholder="Justificativa do marco oficial *"
                      className="h-8 text-xs rounded-sm md:col-span-2"
                      value={markForm.justificativa}
                      onChange={(e) => setMarkForm({ ...markForm, justificativa: e.target.value })}
                    />
                    <div className="md:col-span-2">
                      <Button type="submit" size="sm" variant="outline" className="rounded-sm text-xs" disabled={createMark.isPending}>
                        Eleger Marco Oficial
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          ) : null}
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button type="button" size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setSelectedOrderId(null)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function TaraEvents() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [pendingCursor, setPendingCursor] = useState<string | null>(null);
  const [pendingHistory, setPendingHistory] = useState<(string | null)[]>([]);
  const [inspectedPayload, setInspectedPayload] = useState<Record<string, unknown> | null>(null);

  const eventsQuery = useQuery({
    queryKey: ["tara-events"],
    queryFn: async () => toArray<PondaxisEvent>(await apiFetch<unknown>("/integracoes/tara/events", { params: { limit: 50 }, suppressErrorLog: true })),
    retry: false,
  });

  const pendingQuery = useQuery({
    queryKey: ["tara-pending-delivery", pendingCursor],
    queryFn: async () =>
      toPaginated<PondaxisEvent>(
        await apiFetch<unknown>("/integracoes/tara/delivery/pending", {
          params: { limit: 50, ...(pendingCursor ? { cursor: pendingCursor } : {}) },
          suppressErrorLog: true,
        })
      ),
    retry: false,
  });

  const inboundAlertsQuery = useQuery({
    queryKey: ["tara-inbound-alerts"],
    queryFn: async () =>
      toArray<PondaxisInboundEvent>(
        await apiFetch<unknown>("/integracoes/tara/inbound-events", {
          params: { event_type: "balanca.alerta.antifraude.v1", limit: 100 },
          suppressErrorLog: true,
        })
      ),
    retry: false,
  });

  const replay = useMutation({
    mutationFn: (eventId: string) =>
      apiFetch("/integracoes/tara/webhooks/replay", {
        method: "POST",
        body: { event_ids: [eventId] },
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-events"] });
      toast({ title: "Evento reenfileirado para entrega no Pondaxis." });
    },
  });

  const ack = useMutation({
    mutationFn: (eventIds: string[]) =>
      apiFetch("/integracoes/tara/delivery/ack", {
        method: "POST",
        body: { event_ids: eventIds },
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-pending-delivery"] });
      toast({ title: "Leitura confirmada (Ack) no outbox Pondaxis." });
    },
  });

  const eventsList = toArray<PondaxisEvent>(eventsQuery.data);
  const pendingList = toArray<PondaxisEvent>(pendingQuery.data?.items);
  const inboundAlerts = toArray<PondaxisInboundEvent>(inboundAlertsQuery.data);
  const remoteAlerts = eventsList.filter((e) => e.event_type === "balanca.alerta.antifraude.v1");

  return (
    <div className="space-y-6">
      <Tabs defaultValue="events" className="space-y-4">
        <TabsList className="rounded-sm">
          <TabsTrigger value="events" className="rounded-sm text-xs">
            Eventos & Entregas Webhook ({eventsList.length})
          </TabsTrigger>
          <TabsTrigger value="antifraud" className="rounded-sm text-xs gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5" />
            Alertas Antifraude & Sobrecarga ({inboundAlerts.length + remoteAlerts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="events" className="space-y-4">
          <Card className="rounded-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Fila Outbox Pendente (Pull / Ack)</CardTitle>
                <CardDescription className="text-xs">
                  Eventos aguardando confirmação de leitura garantida pelo DeepFarms.
                </CardDescription>
              </div>
              {pendingList.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-sm gap-1.5 text-xs"
                  disabled={ack.isPending}
                  onClick={() => ack.mutate(pendingList.map((e) => e.id || e.event_id || "").filter(Boolean))}
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Confirmar Todos (Ack)
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingQuery.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : pendingQuery.isError ? (
                <Alert variant="warning" className="rounded-sm">
                  <AlertTitle>Outbox Pull/Ack indisponível para esta credencial</AlertTitle>
                  <AlertDescription className="text-xs">
                    {getPondaxisErrorMessage(pendingQuery.error)} Verifique se a API Key no Portal Pondaxis possui permissão de leitura de entregas/eventos.
                  </AlertDescription>
                </Alert>
              ) : pendingList.length === 0 ? (
                <p className="rounded-sm border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Nenhum evento pendente na fila de entrega.
                </p>
              ) : (
                pendingList.map((row) => {
                  const eid = row.id || row.event_id || "";
                  return (
                    <div key={eid} className="flex flex-wrap items-center justify-between gap-3 rounded-sm border p-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-xs">{row.event_type}</p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(row.created_at)} · {eid}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Inspecionar payload"
                          onClick={() => setInspectedPayload((row.payload as Record<string, unknown>) ?? (row as unknown as Record<string, unknown>))}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-sm gap-1 text-xs"
                          disabled={ack.isPending || !eid}
                          onClick={() => ack.mutate([eid])}
                        >
                          <CheckCheck className="h-3.5 w-3.5" /> Ack
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-sm text-xs"
                  disabled={pendingHistory.length === 0}
                  onClick={() => {
                    setPendingCursor(pendingHistory.at(-1) ?? null);
                    setPendingHistory(pendingHistory.slice(0, -1));
                  }}
                >
                  Anterior
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-sm text-xs"
                  disabled={!pendingQuery.data?.next_cursor}
                  onClick={() => {
                    setPendingHistory([...pendingHistory, pendingCursor]);
                    setPendingCursor(pendingQuery.data?.next_cursor ?? null);
                  }}
                >
                  Próxima
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Histórico de Eventos (`/v1/events`)</CardTitle>
                <CardDescription className="text-xs">
                  Confira entregas de Webhook, tentativas e solicite reenvio (Replay).
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" className="rounded-sm gap-1.5 text-xs" onClick={() => eventsQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5" /> Atualizar
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {eventsQuery.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : eventsQuery.isError ? (
                <Alert variant="destructive" className="rounded-sm">
                  <AlertTitle>Falha na consulta de eventos</AlertTitle>
                  <AlertDescription className="text-xs">{getPondaxisErrorMessage(eventsQuery.error)}</AlertDescription>
                </Alert>
              ) : eventsList.length === 0 ? (
                <p className="rounded-sm border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhum evento encontrado.
                </p>
              ) : (
                eventsList.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-sm border p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-xs">{row.event_type}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(row.created_at)} · {row.attempts ?? 0} tentativa(s) · {row.id}
                      </p>
                      {row.last_error && <p className="mt-1 text-xs text-destructive">{row.last_error}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {row.status && (
                        <Badge variant="secondary" className="rounded-sm text-xs">
                          {row.status}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 rounded-sm"
                        title="Inspecionar payload"
                        onClick={() => setInspectedPayload((row.payload as Record<string, unknown>) ?? (row as unknown as Record<string, unknown>))}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      {row.status !== "ENTREGUE" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-sm gap-1 text-xs"
                          disabled={replay.isPending}
                          onClick={() => replay.mutate(row.id)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Reenviar Webhook
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
              {replay.isError && (
                <Alert variant="destructive" className="rounded-sm">
                  <AlertTitle>Falha no reenvio</AlertTitle>
                  <AlertDescription className="text-xs">{getPondaxisErrorMessage(replay.error)}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="antifraud" className="space-y-4">
          <Card className="rounded-sm">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-500" /> Alertas Antifraude & Lei da Balança (CONTRAN)
              </CardTitle>
              <CardDescription className="text-xs">
                Ocorrências críticas de pesagem manual, instabilidade, não retorno a zero, desvio de tara e excesso por eixo/PBT.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {inboundAlertsQuery.isLoading && eventsQuery.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : inboundAlerts.length === 0 && remoteAlerts.length === 0 ? (
                <p className="rounded-sm border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhum alerta antifraude ou de sobrecarga registrado.
                </p>
              ) : (
                <>
                  {inboundAlerts.map((alert) => {
                    const innerPayload = (alert.payload?.payload as Record<string, unknown> | undefined) ?? alert.payload;
                    const code = String(innerPayload?.codigo ?? innerPayload?.alert_code ?? "ALERTA");
                    const meta = ANTIFRAUD_CODE_META[code];
                    return (
                      <div key={alert.event_id} className="flex flex-wrap items-start justify-between gap-3 rounded-sm border p-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge variant={meta?.severity === "critical" ? "destructive" : "secondary"} className="rounded-sm text-xs">
                              {meta?.label ?? code}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{formatDateTime(alert.received_at)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {meta?.description ?? String(innerPayload?.mensagem ?? innerPayload?.descricao ?? "Alerta recebido via Webhook Pondaxis.")}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Ver detalhes"
                          onClick={() => setInspectedPayload(alert.payload)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                  {remoteAlerts.map((alert) => {
                    const code = String(alert.payload?.codigo ?? alert.payload?.alert_code ?? "ALERTA");
                    const meta = ANTIFRAUD_CODE_META[code];
                    return (
                      <div key={alert.id} className="flex flex-wrap items-start justify-between gap-3 rounded-sm border p-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge variant={meta?.severity === "critical" ? "destructive" : "secondary"} className="rounded-sm text-xs">
                              {meta?.label ?? code}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{formatDateTime(alert.created_at)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {meta?.description ?? "Alerta registrado na API Pondaxis."}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 rounded-sm"
                          title="Ver detalhes"
                          onClick={() => setInspectedPayload((alert.payload as Record<string, unknown>) ?? (alert as unknown as Record<string, unknown>))}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(inspectedPayload)} onOpenChange={(open) => !open && setInspectedPayload(null)}>
        <DialogContent className="max-w-xl rounded-sm">
          <DialogHeader>
            <DialogTitle className="text-base">Payload do Evento</DialogTitle>
            <DialogDescription className="text-xs">Conteúdo bruto recebido da Plataforma Pondaxis.</DialogDescription>
          </DialogHeader>
          <pre className="max-h-96 overflow-auto rounded-sm bg-muted p-3 text-xs font-mono">
            {JSON.stringify(inspectedPayload, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const AVAILABLE_EVENT_TYPES = [
  { id: "balanca.pesagem.concluida.v1", label: "Pesagem concluída (balanca.pesagem.concluida.v1)" },
  { id: "balanca.pesagem.etapa_registrada.v1", label: "Etapa intermediária registrada (balanca.pesagem.etapa_registrada.v1)" },
  { id: "balanca.ordem.cancelada.v1", label: "Ordem cancelada / abortada (balanca.ordem.cancelada.v1)" },
  { id: "balanca.alerta.antifraude.v1", label: "Alerta antifraude / CONTRAN (balanca.alerta.antifraude.v1)" },
];

export function TaraWebhooks() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const webhook = useQuery({
    queryKey: ["tara-webhook"],
    queryFn: () => apiFetch<PondaxisWebhook>("/integracoes/tara/webhooks", { suppressErrorLog: true }),
    retry: false,
  });
  const localCreds = useQuery({
    queryKey: ["balanca-webhook-credentials"],
    queryFn: () =>
      apiFetch<Array<{ account_id: string; status: string; rotated_at: string | null }>>(
        "/integracoes/balanca/webhook-credentials",
        { suppressErrorLog: true }
      ),
    retry: false,
  });
  const [target, setTarget] = useState("");
  const [accountId, setAccountId] = useState("");
  const [secret, setSecret] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [eventTypes, setEventTypes] = useState<string[]>([
    "balanca.pesagem.concluida.v1",
    "balanca.alerta.antifraude.v1",
  ]);

  const knownAccountId =
    accountId.trim() ||
    webhook.data?.account_id ||
    localCreds.data?.[0]?.account_id ||
    "";

  const save = useMutation({
    mutationFn: async () => {
      const savedWebhook = await apiFetch<PondaxisWebhook>("/integracoes/tara/webhooks", {
        method: "PUT",
        body: {
          target_url: (target || webhook.data?.target_url || "").trim(),
          ...(secret ? { hmac_secret: secret } : {}),
          is_active: isActive,
          event_types: eventTypes,
          max_attempts: webhook.data?.max_attempts ?? 8,
          retry_base_seconds: webhook.data?.retry_base_seconds ?? 2,
        },
      });
      const resolvedAccountId = (
        accountId.trim() ||
        savedWebhook?.account_id ||
        webhook.data?.account_id ||
        localCreds.data?.[0]?.account_id ||
        ""
      ).trim();
      let localSynced = false;
      if (secret && resolvedAccountId) {
        await apiFetch("/integracoes/balanca/webhook-credentials", {
          method: "PUT",
          body: { account_id: resolvedAccountId, secret },
        });
        localSynced = true;
      }
      return { savedWebhook, localSynced, hadSecret: Boolean(secret) };
    },
    onSuccess: ({ localSynced, hadSecret }) => {
      setSecret("");
      cache.invalidateQueries({ queryKey: ["tara-webhook"] });
      cache.invalidateQueries({ queryKey: ["balanca-webhook-credentials"] });
      if (hadSecret && !localSynced) {
        toast({
          title: "Webhook salvo no Pondaxis, mas falta o UUID da Conta.",
          description: "Informe o UUID da Conta Pondaxis para gravar o segredo HMAC localmente no DeepFarms.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: localSynced
          ? "Webhook salvo no Pondaxis e segredo HMAC sincronizado."
          : "Webhook salvo no Pondaxis.",
      });
    },
    onError: (err) => {
      toast({
        title: "Falha ao salvar webhook",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  function toggleEventType(id: string) {
    setEventTypes((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  return (
    <Card className="rounded-sm">
      <CardHeader>
        <CardTitle className="text-base">Destino do Webhook (Pondaxis)</CardTitle>
        <CardDescription className="text-xs">
          O segredo HMAC (mínimo 32 caracteres) é enviado somente ao salvar e validado via SHA-256 no receptor `/api/webhooks/pondaxis`.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {webhook.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : webhook.data ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge className="rounded-sm">{webhook.data.status || (webhook.data.is_active ? "ATIVO" : "INATIVO")}</Badge>
            <span className="break-all text-muted-foreground font-mono">{webhook.data.target_url}</span>
          </div>
        ) : (
          webhook.isError && (
            <p className="text-xs text-muted-foreground">Webhook ainda não configurado ou Pondaxis indisponível.</p>
          )
        )}

        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="webhook-target" className="text-xs">URL de destino HTTPS</Label>
            <Input
              id="webhook-target"
              type="url"
              required={!webhook.data}
              placeholder={webhook.data?.target_url || "https://seu-dominio/api/webhooks/pondaxis"}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-8 text-xs rounded-sm font-mono"
            />
            <p className="text-[11px] text-muted-foreground">
              O Pondaxis exige protocolo <code>https://</code>. Em desenvolvimento local, use um túnel HTTPS (ex.: <code>cloudflared</code>/<code>ngrok</code>) apontando para <code>http://localhost:3004/api/webhooks/pondaxis</code>.
            </p>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="webhook-account-id" className="text-xs">
              UUID da Conta Pondaxis {localCreds.data?.[0]?.account_id ? "(sincronizado localmente)" : "(para validar HMAC recebido)"}
            </Label>
            <Input
              id="webhook-account-id"
              type="text"
              placeholder={knownAccountId || "00000000-0000-0000-0000-000000000000"}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="h-8 text-xs rounded-sm font-mono"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="webhook-secret" className="text-xs">
              Segredo HMAC {webhook.data ? "(preencha apenas para trocar)" : "(obrigatório, mín. 32 caracteres)"}
            </Label>
            <Input
              id="webhook-secret"
              type="password"
              minLength={32}
              required={!webhook.data}
              autoComplete="new-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              className="h-8 text-xs rounded-sm font-mono"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label className="text-xs">Eventos assinados</Label>
            <div className="grid gap-2">
              {AVAILABLE_EVENT_TYPES.map((ev) => (
                <label key={ev.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <Checkbox
                    checked={eventTypes.includes(ev.id)}
                    onCheckedChange={() => toggleEventType(ev.id)}
                  />
                  <span>{ev.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 md:col-span-2">
            <Switch checked={isActive} onCheckedChange={setIsActive} id="webhook-active" />
            <Label htmlFor="webhook-active" className="text-xs">Webhook ativo</Label>
          </div>
          {save.isError && (
            <Alert variant="destructive" className="md:col-span-2 rounded-sm">
              <AlertTitle>Falha ao salvar webhook</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(save.error)}</AlertDescription>
            </Alert>
          )}
          <div className="md:col-span-2">
            <Button type="submit" size="sm" variant="outline" className="rounded-sm text-xs" disabled={save.isPending || eventTypes.length === 0}>
              {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
              Salvar webhook
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
