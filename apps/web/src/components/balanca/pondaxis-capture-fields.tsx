"use client";

import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowDown, ArrowUp, HelpCircle, Info, Loader2, Pencil, Plus, RefreshCw, RotateCcw, Save, Trash2, UploadCloud, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  type CampoCapturaEtapa,
  type CampoCapturaTipo,
  type ClassificacaoPapel,
  getPondaxisErrorMessage,
  type PondaxisCampoCaptura,
  type PondaxisEstacaoCampoCaptura,
  type PondaxisStation,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

const TIPOS_CAMPO: { value: CampoCapturaTipo; label: string }[] = [
  { value: "TEXTO", label: "Texto" },
  { value: "NUMERO", label: "Número" },
  { value: "BOOLEANO", label: "Booleano" },
  { value: "SELECAO", label: "Seleção" },
];
const PAPEIS_CLASSIFICACAO: { value: ClassificacaoPapel; label: string }[] = [
  { value: "NENHUM", label: "Nenhum (apenas registro)" },
  { value: "UMIDADE", label: "Umidade (%)" },
  { value: "IMPUREZA", label: "Impureza (%)" },
  { value: "DEFEITO", label: "Defeito / Broca (%)" },
  { value: "SAFRA", label: "Safra" },
];
const ETAPAS_DISPONIVEIS: { value: CampoCapturaEtapa; label: string }[] = [
  { value: "UNICA", label: "Pesagem única" },
  { value: "CHEGADA", label: "Chegada" },
  { value: "POS_DESCARGA", label: "Pós-descarga" },
  { value: "SAIDA", label: "Saída" },
  { value: "PRE_OPERACAO", label: "Pré-operação" },
  { value: "INTERMEDIARIA", label: "Intermediária" },
  { value: "POS_OPERACAO", label: "Pós-operação" },
];

function toggleItem<T extends string>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function FieldLabelWithHelp({ label, help }: { label: string; help: string }) {
  return (
    <div className="flex items-center gap-1">
      <Label className="text-xs">{label}</Label>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            tabIndex={-1}
            className="inline-flex items-center text-muted-foreground hover:text-foreground focus:outline-none"
            aria-label={`Ajuda sobre ${label}`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs">
          {help}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function PondaxisCaptureFieldsManager() {
  const { toast } = useToast();
  const cache = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [chave, setChave] = useState("");
  const [rotulo, setRotulo] = useState("");
  const [tipo, setTipo] = useState<CampoCapturaTipo>("NUMERO");
  const [opcoesText, setOpcoesText] = useState("");
  const [unidade, setUnidade] = useState("");
  const [valorPadrao, setValorPadrao] = useState("");
  const [classificacaoPapel, setClassificacaoPapel] = useState<ClassificacaoPapel>("NENHUM");
  const [status, setStatus] = useState<"ATIVO" | "INATIVO">("ATIVO");

  function resetForm() {
    setEditingId(null);
    setChave("");
    setRotulo("");
    setTipo("NUMERO");
    setOpcoesText("");
    setUnidade("");
    setValorPadrao("");
    setClassificacaoPapel("NENHUM");
    setStatus("ATIVO");
  }

  function startEdit(row: PondaxisCampoCaptura) {
    setEditingId(row.id);
    setChave(row.chave);
    setRotulo(row.rotulo);
    setTipo(row.tipo);
    setOpcoesText((row.opcoes ?? []).join(", "));
    setUnidade(row.unidade ?? "");
    setValorPadrao(row.valor_padrao ?? "");
    setClassificacaoPapel(row.classificacao_papel ?? "NENHUM");
    setStatus(row.status);
  }

  const camposQuery = useQuery({
    queryKey: ["tara-campos-captura"],
    queryFn: () => apiFetch<PondaxisCampoCaptura[]>("/integracoes/tara/campos-captura"),
  });

  const createCampo = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch<PondaxisCampoCaptura>("/integracoes/tara/campos-captura", {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      resetForm();
      cache.invalidateQueries({ queryKey: ["tara-campos-captura"] });
      toast({ title: "Campo de captura cadastrado no DeepFarms." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao cadastrar campo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const updateCampo = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiFetch<PondaxisCampoCaptura>(`/integracoes/tara/campos-captura/${id}`, {
        method: "PATCH",
        body: payload,
      }),
    onSuccess: () => {
      resetForm();
      cache.invalidateQueries({ queryKey: ["tara-campos-captura"] });
      toast({ title: "Campo de captura atualizado. Sincronize para enviar ao Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao atualizar campo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const syncAll = useMutation({
    mutationFn: () =>
      apiFetch<{ sent: number }>("/integracoes/tara/campos-captura/sync", {
        method: "POST",
        body: {},
      }),
    onSuccess: (res) => {
      cache.invalidateQueries({ queryKey: ["tara-campos-captura"] });
      toast({
        title: "Campos sincronizados com o Pondaxis",
        description: `${res.sent} campo(s) enviados para /v1/catalogs/campos-captura/import.`,
      });
    },
    onError: (err) => {
      toast({
        title: "Falha ao sincronizar catálogo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const syncSingle = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/integracoes/tara/campos-captura/${id}/sync`, {
        method: "POST",
        body: {},
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-campos-captura"] });
      toast({ title: "Campo sincronizado com o Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Falha ao sincronizar campo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const toggleStatusCampo = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "arquivar" | "reativar" }) =>
      apiFetch(`/integracoes/tara/campos-captura/${id}/${action}`, { method: "POST", body: {} }),
    onSuccess: (_res, vars) => {
      cache.invalidateQueries({ queryKey: ["tara-campos-captura"] });
      toast({
        title: vars.action === "arquivar" ? "Campo arquivado (soft-delete)." : "Campo reativado.",
      });
    },
    onError: (err) => {
      toast({
        title: "Erro ao alterar status do campo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const deleteCampo = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/integracoes/tara/campos-captura/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-campos-captura"] });
      toast({ title: "Campo removido." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao remover campo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const opcoes =
      tipo === "SELECAO"
        ? opcoesText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : null;
    const basePayload = {
      rotulo: rotulo.trim(),
      tipo,
      opcoes,
      unidade: unidade.trim() || null,
      valor_padrao: valorPadrao.trim() || null,
      classificacao_papel: classificacaoPapel,
      obrigatorio_padrao: false,
      etapas_padrao: [],
      direcoes_padrao: [],
      status,
    };
    if (editingId) {
      updateCampo.mutate({ id: editingId, payload: basePayload });
    } else {
      createCampo.mutate({
        chave: chave.trim(),
        ...basePayload,
      });
    }
  }

  const columns: ColumnDef<PondaxisCampoCaptura>[] = [
    {
      id: "chave",
      header: "Chave",
      accessorKey: "chave",
      cell: (_value, row) => <span className="font-mono text-xs">{row.chave}</span>,
    },
    { id: "rotulo", header: "Rótulo", accessorKey: "rotulo" },
    {
      id: "tipo",
      header: "Tipo",
      accessorKey: "tipo",
      cell: (_value, row) => (
        <Badge variant="outline" className="rounded-sm text-[11px]">
          {row.tipo}
          {row.unidade ? ` (${row.unidade})` : ""}
        </Badge>
      ),
    },
    {
      id: "classificacao_papel",
      header: "Classificação",
      accessorKey: "classificacao_papel",
      cell: (_value, row) => {
        const label = PAPEIS_CLASSIFICACAO.find((p) => p.value === (row.classificacao_papel ?? "NENHUM"))?.label;
        return (
          <span className="text-xs text-muted-foreground">
            {row.classificacao_papel && row.classificacao_papel !== "NENHUM" ? label : "—"}
          </span>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      accessorKey: "status",
      cell: (_value, row) => (
        <Badge variant={row.status === "ATIVO" ? "default" : "secondary"} className="rounded-sm text-[11px]">
          {row.status}
        </Badge>
      ),
    },
    {
      id: "pondaxis_id",
      header: "Sincronia Pondaxis",
      accessorKey: "pondaxis_id",
      cell: (_value, row) =>
        row.pondaxis_id ? (
          <Badge variant="outline" className="rounded-sm font-mono text-[10px]">
            {row.pondaxis_id.slice(0, 8)}...
          </Badge>
        ) : (
          <span className="text-xs text-muted-foreground">Pendente</span>
        ),
    },
    {
      id: "acoes",
      header: "",
      isActionColumn: true,
      cell: (_value, row) => (
        <div className="flex items-center justify-end gap-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            title="Editar campo"
            onClick={() => startEdit(row)}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 text-primary"
            title="Sincronizar item com Pondaxis"
            onClick={() => syncSingle.mutate(row.id)}
            disabled={syncSingle.isPending}
          >
            <UploadCloud className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            title={row.status === "ATIVO" ? "Arquivar (Inativar — preserva histórico)" : "Reativar campo"}
            onClick={() =>
              toggleStatusCampo.mutate({
                id: row.id,
                action: row.status === "ATIVO" ? "arquivar" : "reativar",
              })
            }
            disabled={toggleStatusCampo.isPending}
          >
            {row.status === "ATIVO" ? <Archive className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 text-destructive"
            title="Excluir definitivamente (apenas se nunca utilizado)"
            onClick={() => deleteCampo.mutate(row.id)}
            disabled={deleteCampo.isPending}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <TooltipProvider>
    <Card className="rounded-sm">
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle className="text-base font-semibold">Campos Dinâmicos de Captura</CardTitle>
          <CardDescription className="text-xs">
            Defina os campos solicitados na balança (ex.: safra, umidade_pct, impureza_pct, broca_pct) e sincronize para o Pondaxis.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-sm gap-1.5 text-xs"
            onClick={() => camposQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Atualizar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-sm gap-1.5 text-xs"
            disabled={syncAll.isPending}
            onClick={() => syncAll.mutate()}
          >
            {syncAll.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
            Sincronizar Catálogo (DeepFarms -&gt; Pondaxis)
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <Alert className="rounded-sm">
          <Info className="h-4 w-4" />
          <AlertTitle className="text-xs font-semibold">Como funciona: Pondaxis (coleta) vs DeepFarms (classificação e arquivamento)</AlertTitle>
          <AlertDescription className="space-y-1 text-xs text-muted-foreground">
            <p>
              <strong>Coleta genérica vs Regra do ERP:</strong> O Pondaxis apenas coleta os campos na balança de forma genérica e devolve os valores pelo webhook. O campo <strong>Papel na classificação</strong> é exclusivo do DeepFarms para indicar quais valores devem calcular descontos de umidade, impureza ou defeitos no recebimento.
            </p>
            <p>
              <strong>Arquivamento (Soft-delete):</strong> Campos já vinculados a grupos ou estações não podem ser excluídos fisicamente para preservar o histórico das pesagens. Use <strong>Arquivar</strong> (INATIVO) para parar de utilizá-los — você pode reativar a qualquer momento.
            </p>
          </AlertDescription>
        </Alert>
        <form onSubmit={handleSubmit} className="space-y-3 rounded-sm border p-3">
          <div className="grid gap-3 md:grid-cols-5">
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Chave técnica *"
                help="Identificador técnico enviado em contexto.dados_captura (ex.: safra, umidade_pct, impureza_pct, broca_pct). Aceita apenas letras, números, _, . e -."
              />
              <Input
                required
                disabled={Boolean(editingId)}
                pattern="^[a-zA-Z0-9_.-]+$"
                placeholder="umidade_pct"
                className="h-8 text-xs rounded-sm font-mono"
                value={chave}
                onChange={(e) => setChave(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Rótulo na estação *"
                help="Nome amigável exibido ao operador na tela da balança (ex.: Umidade (%))."
              />
              <Input
                required
                placeholder="Umidade (%)"
                className="h-8 text-xs rounded-sm"
                value={rotulo}
                onChange={(e) => setRotulo(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Tipo *"
                help="Define o formato do campo na balança: Texto, Número (retorna numérico no webhook), Booleano (sim/não) ou Seleção (lista de opções)."
              />
              <Select value={tipo} onValueChange={(v) => setTipo(v as CampoCapturaTipo)}>
                <SelectTrigger className="h-8 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_CAMPO.map((t) => (
                    <SelectItem key={t.value} value={t.value} className="text-xs">
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Unidade (opcional)"
                help="Unidade de medida exibida junto ao campo na estação (ex.: %, °C, kg)."
              />
              <Input
                placeholder="%"
                className="h-8 text-xs rounded-sm"
                value={unidade}
                onChange={(e) => setUnidade(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Valor padrão (opcional)"
                help="Valor pré-preenchido automaticamente na balança quando o operador abrir a etapa (ex.: 2025/2026)."
              />
              <Input
                placeholder="2025/2026"
                className="h-8 text-xs rounded-sm"
                value={valorPadrao}
                onChange={(e) => setValorPadrao(e.target.value)}
              />
            </div>
          </div>

          {tipo === "SELECAO" && (
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Opções (separadas por vírgula) *"
                help="Lista de opções disponíveis para escolha do operador na balança. Obrigatório quando o tipo for Seleção."
              />
              <Input
                required
                placeholder="2025/2026, 2026/2027"
                className="h-8 text-xs rounded-sm"
                value={opcoesText}
                onChange={(e) => setOpcoesText(e.target.value)}
              />
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-52 space-y-1">
              <FieldLabelWithHelp
                label="Papel na classificação (regra do ERP)"
                help="Configuração exclusiva do DeepFarms (não enviada ao Pondaxis): indica se o valor retornado em contexto.dados_captura deve compor descontos de umidade, impureza, defeitos ou registrar a safra no recebimento."
              />
              <Select
                value={classificacaoPapel}
                onValueChange={(v) => setClassificacaoPapel(v as ClassificacaoPapel)}
              >
                <SelectTrigger className="h-8 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAPEIS_CLASSIFICACAO.map((p) => (
                    <SelectItem key={p.value} value={p.value} className="text-xs">
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <FieldLabelWithHelp
                label="Status"
                help="Arquivar (INATIVO) preserva o histórico sem permitir novas associações; reative quando precisar."
              />
              <Select value={status} onValueChange={(v) => setStatus(v as "ATIVO" | "INATIVO")}>
                <SelectTrigger className="h-8 w-28 text-xs rounded-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ATIVO" className="text-xs">ATIVO</SelectItem>
                  <SelectItem value="INATIVO" className="text-xs">INATIVO</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              {editingId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-sm gap-1 text-xs"
                  onClick={resetForm}
                >
                  <X className="h-3.5 w-3.5" /> Cancelar
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="h-8 rounded-sm gap-1 text-xs"
                disabled={createCampo.isPending || updateCampo.isPending}
              >
                {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {editingId ? "Salvar Alterações" : "Adicionar Campo"}
              </Button>
            </div>
            </div>
          </div>
        </form>

        {camposQuery.isError ? (
          <Alert variant="destructive" className="rounded-sm">
            <AlertTitle>Erro ao carregar campos de captura</AlertTitle>
            <AlertDescription className="text-xs">{getPondaxisErrorMessage(camposQuery.error)}</AlertDescription>
          </Alert>
        ) : (
          <DataTable
            data={camposQuery.data ?? []}
            columns={columns}
            isLoading={camposQuery.isLoading}
            searchPlaceholder="Buscar campo por chave ou rótulo..."
            exportFileName="pondaxis-campos-captura"
            emptyMessage="Nenhum campo dinâmico cadastrado ainda."
          />
        )}
      </CardContent>
    </Card>
    </TooltipProvider>
  );
}

export function PondaxisStationCaptureFieldsPanel({ stations }: { stations: PondaxisStation[] }) {
  const { toast } = useToast();
  const [stationId, setStationId] = useState(stations[0]?.id ?? "");
  const [draft, setDraft] = useState<PondaxisEstacaoCampoCaptura[]>([]);

  useEffect(() => {
    if (!stationId && stations.length > 0) {
      setStationId(stations[0].id);
    }
  }, [stationId, stations]);

  const camposQuery = useQuery({
    queryKey: ["tara-campos-captura"],
    queryFn: () => apiFetch<PondaxisCampoCaptura[]>("/integracoes/tara/campos-captura"),
  });

  const stationFieldsQuery = useQuery({
    queryKey: ["tara-station-capture-fields", stationId],
    enabled: Boolean(stationId),
    queryFn: () =>
      apiFetch<PondaxisEstacaoCampoCaptura[]>(`/integracoes/tara/stations/${encodeURIComponent(stationId)}/capture-fields`),
  });

  useEffect(() => {
    if (stationFieldsQuery.data) {
      setDraft(stationFieldsQuery.data);
    }
  }, [stationFieldsQuery.data]);

  const saveStationFields = useMutation({
    mutationFn: () =>
      apiFetch(`/integracoes/tara/stations/${encodeURIComponent(stationId)}/capture-fields`, {
        method: "PUT",
        body: {
          sincronizar_pondaxis: true,
          campos_captura: draft.map((item, idx) => ({
            campo_captura_id: item.campo_captura_id,
            ordem: idx,
            obrigatorio: item.obrigatorio ?? null,
            etapas: item.etapas ?? null,
          })),
        },
      }),
    onSuccess: () => {
      stationFieldsQuery.refetch();
      toast({ title: "Campos da estação salvos e sincronizados com o Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao associar campos à estação",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  function addFieldToStation(campo: PondaxisCampoCaptura) {
    if (draft.some((d) => d.campo_captura_id === campo.id)) return;
    setDraft((prev) => [
      ...prev,
      {
        station_id: stationId,
        campo_captura_id: campo.id,
        pondaxis_campo_id: campo.pondaxis_id,
        chave: campo.chave,
        rotulo: campo.rotulo,
        tipo: campo.tipo,
        ordem: prev.length,
        obrigatorio: campo.obrigatorio_padrao,
        etapas: campo.etapas_padrao,
      },
    ]);
  }

  function moveField(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((item, i) => ({ ...item, ordem: i }));
    });
  }

  const availableFields = (camposQuery.data ?? []).filter(
    (c) => c.status === "ATIVO" && !draft.some((d) => d.campo_captura_id === c.id)
  );

  return (
    <TooltipProvider>
    <Card className="rounded-sm">
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle className="text-base font-semibold">Campos de Captura por Estação</CardTitle>
          <CardDescription className="text-xs">
            Associe quais campos cada balança deve solicitar, definindo ordem, obrigatoriedade e etapas.
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-sm gap-1.5 text-xs"
          disabled={!stationId || saveStationFields.isPending}
          onClick={() => saveStationFields.mutate()}
        >
          {saveStationFields.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Salvar e Sincronizar Estação
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <FieldLabelWithHelp
              label="Estação Pondaxis (station_id)"
              help="Selecione a balança/estação no Pondaxis para configurar quais campos de captura serão solicitados nela."
            />
            {stations.length > 0 ? (
              <Select value={stationId} onValueChange={setStationId}>
                <SelectTrigger className="h-8 text-xs rounded-sm">
                  <SelectValue placeholder="Selecione uma estação" />
                </SelectTrigger>
                <SelectContent>
                  {stations.map((st) => (
                    <SelectItem key={st.id} value={st.id} className="text-xs">
                      {st.nome || st.codigo || st.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                className="h-8 text-xs rounded-sm font-mono"
                placeholder="UUID da estação no Pondaxis"
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              />
            )}
          </div>
          <div className="space-y-1">
            <FieldLabelWithHelp
              label="Adicionar campo disponível"
              help="Adicione campos ativos do catálogo à estação. Você pode reordenar e sobrescrever obrigatoriedade ou etapas."
            />
            <Select
              value=""
              onValueChange={(id) => {
                const found = (camposQuery.data ?? []).find((c) => c.id === id);
                if (found) addFieldToStation(found);
              }}
              disabled={!stationId || availableFields.length === 0}
            >
              <SelectTrigger className="h-8 text-xs rounded-sm">
                <SelectValue placeholder={availableFields.length ? "Selecionar campo..." : "Nenhum campo disponível"} />
              </SelectTrigger>
              <SelectContent>
                {availableFields.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">
                    {c.rotulo} ({c.chave})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {draft.length === 0 ? (
          <p className="rounded-sm border border-dashed p-4 text-center text-xs text-muted-foreground">
            Nenhum campo associado a esta estação. Selecione campos acima para solicitar na balança.
          </p>
        ) : (
          <div className="space-y-2">
            {draft.map((item, idx) => (
              <div key={item.campo_captura_id} className="flex flex-col gap-2 rounded-sm border p-3 text-xs md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="rounded-sm font-mono text-[10px]">
                    #{idx}
                  </Badge>
                  <div>
                    <p className="font-medium">{item.rotulo}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">{item.chave}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox
                      checked={Boolean(item.obrigatorio)}
                      onCheckedChange={(v) =>
                        setDraft((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, obrigatorio: Boolean(v) } : d))
                        )
                      }
                    />
                    Obrigatório
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ETAPAS_DISPONIVEIS.map((etapa) => (
                      <label key={etapa.value} className="flex items-center gap-1 text-[10px] cursor-pointer">
                        <Checkbox
                          checked={(item.etapas ?? []).includes(etapa.value)}
                          onCheckedChange={() =>
                            setDraft((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, etapas: toggleItem(d.etapas ?? [], etapa.value) } : d
                              )
                            )
                          }
                        />
                        {etapa.label}
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-0">
                    <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => moveField(idx, -1)} disabled={idx === 0}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => moveField(idx, 1)} disabled={idx === draft.length - 1}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-destructive"
                      onClick={() => setDraft((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
    </TooltipProvider>
  );
}
