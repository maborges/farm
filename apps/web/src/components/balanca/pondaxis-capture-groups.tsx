"use client";

import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowDown, ArrowUp, HelpCircle, Info, Loader2, Pencil, Plus, RefreshCw, RotateCcw, Save, Trash2, UploadCloud, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  type CampoCapturaDirecao,
  type CampoCapturaEtapa,
  getPondaxisErrorMessage,
  type PondaxisCampoCaptura,
  type PondaxisCommodityGrupoCaptura,
  type PondaxisGrupoCampoItem,
  type PondaxisGrupoCaptura,
  type PondaxisProdutoGrupoCaptura,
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

const ETAPAS_DISPONIVEIS: { value: CampoCapturaEtapa; label: string }[] = [
  { value: "UNICA", label: "Pesagem única" },
  { value: "CHEGADA", label: "Chegada" },
  { value: "POS_DESCARGA", label: "Pós-descarga" },
  { value: "SAIDA", label: "Saída" },
  { value: "PRE_OPERACAO", label: "Pré-operação" },
  { value: "INTERMEDIARIA", label: "Intermediária" },
  { value: "POS_OPERACAO", label: "Pós-operação" },
];

const DIRECOES_DISPONIVEIS: { value: CampoCapturaDirecao; label: string }[] = [
  { value: "ENTRADA", label: "Entrada" },
  { value: "INTERNA", label: "Interna" },
  { value: "SAIDA", label: "Saída" },
];

const TIPOS_PESAGEM_DISPONIVEIS = [
  { value: "UNICA", label: "Pesagem única" },
  { value: "DUPLA", label: "Pesagem dupla" },
  { value: "DUPLA_ENTRADA_DESCARGA", label: "Dupla: entrada e descarga" },
  { value: "DUPLA_SAIDA_CARREGAMENTO", label: "Dupla: saída e carregamento" },
  { value: "MULTIPLA", label: "Pesagem múltipla" },
] as const;

interface ProdutoOption {
  id: string;
  nome: string;
  codigo_interno?: string | null;
  sku?: string | null;
}

function toggleItem<T extends string>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function GroupLabelHelp({ label, help }: { label: string; help: string }) {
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

export function PondaxisCaptureGroupsManager() {
  const { toast } = useToast();
  const cache = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [tipoPesagemPadrao, setTipoPesagemPadrao] = useState<PondaxisGrupoCaptura["tipo_pesagem_padrao"]>(null);
  const [etapasPadrao, setEtapasPadrao] = useState<CampoCapturaEtapa[]>([]);
  const [direcoesPadrao, setDirecoesPadrao] = useState<CampoCapturaDirecao[]>([]);
  const [status, setStatus] = useState<"ATIVO" | "INATIVO">("ATIVO");
  const [itensDraft, setItensDraft] = useState<PondaxisGrupoCampoItem[]>([]);

  const camposQuery = useQuery({
    queryKey: ["tara-campos-captura"],
    queryFn: () => apiFetch<PondaxisCampoCaptura[]>("/integracoes/tara/campos-captura"),
  });

  const gruposQuery = useQuery({
    queryKey: ["tara-grupos-captura"],
    queryFn: () => apiFetch<PondaxisGrupoCaptura[]>("/integracoes/tara/grupos-captura"),
  });

  function resetForm() {
    setEditingId(null);
    setNome("");
    setDescricao("");
    setTipoPesagemPadrao(null);
    setEtapasPadrao([]);
    setDirecoesPadrao([]);
    setStatus("ATIVO");
    setItensDraft([]);
  }

  function startEdit(row: PondaxisGrupoCaptura) {
    setEditingId(row.id);
    setNome(row.nome);
    setDescricao(row.descricao ?? "");
    setTipoPesagemPadrao(row.tipo_pesagem_padrao ?? null);
    setEtapasPadrao(row.etapas_padrao ?? []);
    setDirecoesPadrao(row.direcoes_padrao ?? []);
    setStatus(row.status);
    setItensDraft(row.itens ?? []);
  }

  const saveGrupo = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingId
        ? apiFetch<PondaxisGrupoCaptura>(`/integracoes/tara/grupos-captura/${editingId}`, {
            method: "PATCH",
            body: payload,
          })
        : apiFetch<PondaxisGrupoCaptura>("/integracoes/tara/grupos-captura", {
            method: "POST",
            body: payload,
          }),
    onSuccess: () => {
      resetForm();
      cache.invalidateQueries({ queryKey: ["tara-grupos-captura"] });
      toast({ title: editingId ? "Grupo atualizado." : "Grupo criado." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao salvar grupo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const toggleStatusGrupo = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "arquivar" | "reativar" }) =>
      apiFetch(`/integracoes/tara/grupos-captura/${id}/${action}`, { method: "POST", body: {} }),
    onSuccess: (_res, vars) => {
      cache.invalidateQueries({ queryKey: ["tara-grupos-captura"] });
      toast({
        title: vars.action === "arquivar" ? "Grupo arquivado (soft-delete)." : "Grupo reativado.",
      });
    },
    onError: (err) => {
      toast({
        title: "Erro ao alterar status do grupo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const syncGrupos = useMutation({
    mutationFn: () =>
      apiFetch<{ sent: number; pending_pondaxis?: boolean; message?: string }>("/integracoes/tara/grupos-captura/sync", {
        method: "POST",
        body: {},
      }),
    onSuccess: (res) => {
      cache.invalidateQueries({ queryKey: ["tara-grupos-captura"] });
      if (res.pending_pondaxis) {
        toast({ title: "Pondaxis aguardando atualização", description: res.message });
      } else {
        toast({ title: "Grupos sincronizados com o Pondaxis", description: `${res.sent} grupo(s) enviados.` });
      }
    },
    onError: (err) => {
      toast({
        title: "Falha ao sincronizar grupos",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const deleteGrupo = useMutation({
    mutationFn: (id: string) => apiFetch(`/integracoes/tara/grupos-captura/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-grupos-captura"] });
      toast({ title: "Grupo removido." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao remover grupo",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  function addCampoToGrupo(campo: PondaxisCampoCaptura) {
    if (itensDraft.some((i) => i.campo_captura_id === campo.id)) return;
    setItensDraft((prev) => [
      ...prev,
      {
        campo_captura_id: campo.id,
        chave: campo.chave,
        rotulo: campo.rotulo,
        tipo: campo.tipo,
        ordem: prev.length,
        ativo: true,
        obrigatorio: campo.obrigatorio_padrao,
      },
    ]);
  }

  function moveItem(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= itensDraft.length) return;
    setItensDraft((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((item, idx) => ({ ...item, ordem: idx }));
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    saveGrupo.mutate({
      nome: nome.trim(),
      descricao: descricao.trim() || null,
      tipo_pesagem_padrao: tipoPesagemPadrao,
      etapas_padrao: etapasPadrao,
      direcoes_padrao: direcoesPadrao,
      status,
      itens: itensDraft.map((item, idx) => ({
        campo_captura_id: item.campo_captura_id,
        ordem: idx,
        ativo: item.ativo ?? true,
        obrigatorio: item.obrigatorio,
      })),
    });
  }

  const availableCampos = (camposQuery.data ?? []).filter(
    (c) => c.status === "ATIVO" && !itensDraft.some((i) => i.campo_captura_id === c.id)
  );

  const columns: ColumnDef<PondaxisGrupoCaptura>[] = [
    { id: "nome", header: "Grupo", accessorKey: "nome" },
    {
      id: "tipo_pesagem_padrao",
      header: "Tipo de pesagem",
      accessorKey: "tipo_pesagem_padrao",
      cell: (_v, row) =>
        TIPOS_PESAGEM_DISPONIVEIS.find((tipo) => tipo.value === row.tipo_pesagem_padrao)?.label ?? "Padrão do fluxo",
    },
    {
      id: "direcoes_padrao",
      header: "Direções",
      accessorKey: "direcoes_padrao",
      cell: (_v, row) =>
        row.direcoes_padrao.length ? row.direcoes_padrao.join(", ") : "Todas",
    },
    {
      id: "etapas_padrao",
      header: "Etapas",
      accessorKey: "etapas_padrao",
      cell: (_v, row) =>
        row.etapas_padrao.length ? row.etapas_padrao.join(", ") : "Todas",
    },
    {
      id: "itens",
      header: "Campos",
      accessorKey: "itens",
      cell: (_v, row) => (
        <span className="text-xs text-muted-foreground">
          {row.itens.map((i) => i.chave).join(", ") || "Nenhum"}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessorKey: "status",
      cell: (_v, row) => (
        <Badge variant={row.status === "ATIVO" ? "default" : "secondary"} className="rounded-sm text-[11px]">
          {row.status}
        </Badge>
      ),
    },
    {
      id: "acoes",
      header: "",
      isActionColumn: true,
      cell: (_v, row) => (
        <div className="flex items-center justify-end gap-0">
          <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" title="Editar grupo" onClick={() => startEdit(row)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            title={row.status === "ATIVO" ? "Arquivar (Inativar — preserva histórico)" : "Reativar grupo"}
            onClick={() =>
              toggleStatusGrupo.mutate({
                id: row.id,
                action: row.status === "ATIVO" ? "arquivar" : "reativar",
              })
            }
            disabled={toggleStatusGrupo.isPending}
          >
            {row.status === "ATIVO" ? <Archive className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 text-destructive"
            title="Excluir definitivamente (apenas se não vinculado a produto/commodity)"
            onClick={() => deleteGrupo.mutate(row.id)}
            disabled={deleteGrupo.isPending}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <TooltipProvider>
      <div className="space-y-6">
        <Card className="rounded-sm">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base font-semibold">Grupos de Campos de Captura</CardTitle>
              <CardDescription className="text-xs">
                Agrupe campos por contexto operacional (ex.: Classificação Café - Chegada, Conferência Portaria) definindo etapas e direções.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" className="rounded-sm gap-1.5 text-xs" onClick={() => gruposQuery.refetch()}>
                <RefreshCw className="h-3.5 w-3.5" /> Atualizar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-sm gap-1.5 text-xs"
                disabled={syncGrupos.isPending}
                onClick={() => syncGrupos.mutate()}
              >
                {syncGrupos.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                Sincronizar Grupos -&gt; Pondaxis
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <Alert className="rounded-sm">
              <Info className="h-4 w-4" />
              <AlertTitle className="text-xs font-semibold">Arquivamento (Soft-delete) e Ativação por Grupo</AlertTitle>
              <AlertDescription className="text-xs text-muted-foreground">
                Você pode desligar um campo apenas dentro de um grupo usando <strong>Ativo neste grupo</strong> sem afetar outros grupos. Grupos vinculados a produtos ou commodities não podem ser excluídos fisicamente — use <strong>Arquivar</strong> (INATIVO).
              </AlertDescription>
            </Alert>
            <form onSubmit={handleSubmit} className="space-y-4 rounded-sm border p-3">
              <div className="grid gap-3 md:grid-cols-4">
                <div className="space-y-1">
                  <GroupLabelHelp label="Nome do grupo *" help="Ex.: Classificação Café - Chegada, Classificação Pimenta." />
                  <Input required className="h-8 text-xs rounded-sm" value={nome} onChange={(e) => setNome(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <GroupLabelHelp label="Descrição (opcional)" help="Breve explicação de quando este grupo deve ser usado." />
                  <Input className="h-8 text-xs rounded-sm" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <GroupLabelHelp
                    label="Tipo de pesagem padrão"
                    help="Usado automaticamente nas solicitações de produtos ou commodities vinculados a este grupo. Se deixar no padrão, o fluxo mantém seu tipo padrão. Quando houver vários grupos configurados, todos devem usar o mesmo tipo."
                  />
                  <Select
                    value={tipoPesagemPadrao ?? "PADRAO_PEDIDO"}
                    onValueChange={(value) =>
                      setTipoPesagemPadrao(
                        value === "PADRAO_PEDIDO"
                          ? null
                          : (value as NonNullable<PondaxisGrupoCaptura["tipo_pesagem_padrao"]>),
                      )
                    }
                  >
                    <SelectTrigger className="h-8 text-xs rounded-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PADRAO_PEDIDO" className="text-xs">Padrão do fluxo</SelectItem>
                      {TIPOS_PESAGEM_DISPONIVEIS.map((tipo) => (
                        <SelectItem key={tipo.value} value={tipo.value} className="text-xs">{tipo.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <GroupLabelHelp label="Status" help="Grupos inativos não são enviados nas ordens de pesagem." />
                  <Select value={status} onValueChange={(v) => setStatus(v as "ATIVO" | "INATIVO")}>
                    <SelectTrigger className="h-8 text-xs rounded-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ATIVO" className="text-xs">ATIVO</SelectItem>
                      <SelectItem value="INATIVO" className="text-xs">INATIVO</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <GroupLabelHelp label="Etapas em que aparece (vazio = todas)" help="Define em qual(is) etapa(s) da pesagem os campos deste grupo são solicitados." />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {ETAPAS_DISPONIVEIS.map((etapa) => (
                      <label key={etapa.value} className="flex items-center gap-1 text-[11px] cursor-pointer">
                        <Checkbox checked={etapasPadrao.includes(etapa.value)} onCheckedChange={() => setEtapasPadrao((p) => toggleItem(p, etapa.value))} />
                        {etapa.label}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <GroupLabelHelp label="Direções padrão (vazio = todas)" help="Define o sentido logístico da operação (Entrada, Interna, Saída)." />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {DIRECOES_DISPONIVEIS.map((dir) => (
                      <label key={dir.value} className="flex items-center gap-1 text-[11px] cursor-pointer">
                        <Checkbox checked={direcoesPadrao.includes(dir.value)} onCheckedChange={() => setDirecoesPadrao((p) => toggleItem(p, dir.value))} />
                        {dir.label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="max-w-sm space-y-1">
                  <GroupLabelHelp label="Adicionar campo ao grupo" help="Selecione campos cadastrados para compor este grupo na ordem desejada." />
                  <Select
                    value=""
                    onValueChange={(id) => {
                      const found = (camposQuery.data ?? []).find((c) => c.id === id);
                      if (found) addCampoToGrupo(found);
                    }}
                    disabled={availableCampos.length === 0}
                  >
                    <SelectTrigger className="h-8 text-xs rounded-sm">
                      <SelectValue placeholder={availableCampos.length ? "Selecionar campo..." : "Nenhum campo disponível"} />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCampos.map((c) => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">
                          {c.rotulo} ({c.chave})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {itensDraft.length > 0 && (
                  <div className="space-y-1.5">
                    {itensDraft.map((item, idx) => (
                      <div key={item.campo_captura_id} className="flex items-center justify-between rounded-sm border px-3 py-1.5 text-xs">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="rounded-sm font-mono text-[10px]">#{idx}</Badge>
                          <span className="font-medium">{item.rotulo}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">{item.chave}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <Checkbox
                              checked={item.ativo ?? true}
                              onCheckedChange={(v) =>
                                setItensDraft((prev) => prev.map((d, i) => (i === idx ? { ...d, ativo: Boolean(v) } : d)))
                              }
                            />
                            Ativo neste grupo
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <Checkbox
                              checked={item.obrigatorio}
                              onCheckedChange={(v) =>
                                setItensDraft((prev) => prev.map((d, i) => (i === idx ? { ...d, obrigatorio: Boolean(v) } : d)))
                              }
                            />
                            Obrigatório
                          </label>
                          <div className="flex items-center gap-0">
                            <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => moveItem(idx, -1)} disabled={idx === 0}>
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => moveItem(idx, 1)} disabled={idx === itensDraft.length - 1}>
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-destructive" onClick={() => setItensDraft((prev) => prev.filter((_, i) => i !== idx))}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                {editingId && (
                  <Button type="button" size="sm" variant="outline" className="h-8 rounded-sm gap-1 text-xs" onClick={resetForm}>
                    <X className="h-3.5 w-3.5" /> Cancelar
                  </Button>
                )}
                <Button type="submit" size="sm" variant="outline" className="h-8 rounded-sm gap-1 text-xs" disabled={saveGrupo.isPending}>
                  {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {editingId ? "Salvar Grupo" : "Criar Grupo"}
                </Button>
              </div>
            </form>

            {gruposQuery.isError ? (
              <Alert variant="destructive" className="rounded-sm">
                <AlertTitle>Erro ao carregar grupos</AlertTitle>
                <AlertDescription className="text-xs">{getPondaxisErrorMessage(gruposQuery.error)}</AlertDescription>
              </Alert>
            ) : (
              <DataTable
                data={gruposQuery.data ?? []}
                columns={columns}
                isLoading={gruposQuery.isLoading}
                searchPlaceholder="Buscar grupo..."
                exportFileName="pondaxis-grupos-captura"
                emptyMessage="Nenhum grupo de captura cadastrado ainda."
              />
            )}
          </CardContent>
        </Card>
      </div>
    </TooltipProvider>
  );
}

export function PondaxisProductCaptureGroupsPanel() {
  const { toast } = useToast();
  const [alvoTipo, setAlvoTipo] = useState<"PRODUTO" | "COMMODITY">("PRODUTO");
  const [alvoId, setAlvoId] = useState("");
  const [selectedGrupos, setSelectedGrupos] = useState<{ grupo_id: string; nome: string; ordem: number }[]>([]);

  const produtosQuery = useQuery({
    queryKey: ["cadastros-produtos", "balanca-grupos"],
    queryFn: () => apiFetch<ProdutoOption[]>("/cadastros/produtos?ativo=true&incluir_sistema=false&passa_pela_balanca=true"),
  });

  const commoditiesQuery = useQuery({
    queryKey: ["cadastros-commodities", "balanca-grupos"],
    queryFn: () => apiFetch<ProdutoOption[]>("/cadastros/commodities?incluir_sistema=false"),
  });

  const gruposQuery = useQuery({
    queryKey: ["tara-grupos-captura"],
    queryFn: () => apiFetch<PondaxisGrupoCaptura[]>("/integracoes/tara/grupos-captura"),
  });

  const alvoGruposQuery = useQuery<Array<PondaxisProdutoGrupoCaptura | PondaxisCommodityGrupoCaptura>>({
    queryKey: ["tara-alvo-grupos", alvoTipo, alvoId],
    enabled: Boolean(alvoId),
    queryFn: () =>
      alvoTipo === "PRODUTO"
        ? apiFetch<PondaxisProdutoGrupoCaptura[]>(`/integracoes/tara/produtos/${alvoId}/grupos-captura`)
        : apiFetch<PondaxisCommodityGrupoCaptura[]>(`/integracoes/tara/commodities/${alvoId}/grupos-captura`),
  });

  const alvosLista = alvoTipo === "PRODUTO" ? (produtosQuery.data ?? []) : (commoditiesQuery.data ?? []);

  useEffect(() => {
    if (alvosLista.length > 0 && !alvosLista.some((item) => item.id === alvoId)) {
      setAlvoId(alvosLista[0].id);
    }
  }, [alvoId, alvosLista]);

  useEffect(() => {
    if (alvoGruposQuery.data) {
      setSelectedGrupos(
        alvoGruposQuery.data.map((pg, idx) => ({
          grupo_id: pg.grupo_id,
          nome: pg.grupo.nome,
          ordem: idx,
        }))
      );
    }
  }, [alvoGruposQuery.data]);

  const saveAlvoGrupos = useMutation({
    mutationFn: () =>
      apiFetch(
        alvoTipo === "PRODUTO"
          ? `/integracoes/tara/produtos/${alvoId}/grupos-captura`
          : `/integracoes/tara/commodities/${alvoId}/grupos-captura`,
        {
          method: "PUT",
          body: {
            grupos: selectedGrupos.map((g, idx) => ({ grupo_id: g.grupo_id, ordem: idx })),
          },
        }
      ),
    onSuccess: () => {
      alvoGruposQuery.refetch();
      toast({
        title: alvoTipo === "PRODUTO" ? "Grupos do produto salvos." : "Grupos da commodity salvos.",
      });
    },
    onError: (err) => {
      toast({
        title: "Erro ao salvar grupos",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const syncProdutoGrupos = useMutation({
    mutationFn: () =>
      apiFetch<{ synced: boolean; pending_pondaxis?: boolean; message?: string }>(
        `/integracoes/tara/produtos/${alvoId}/grupos-captura/sync`,
        { method: "POST", body: {} }
      ),
    onSuccess: (res) => {
      if (res.pending_pondaxis) {
        toast({ title: "Pondaxis aguardando atualização", description: res.message });
      } else {
        toast({ title: "Grupos do produto sincronizados com o Pondaxis." });
      }
    },
    onError: (err) => {
      toast({
        title: "Falha ao sincronizar produto",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const availableGrupos = (gruposQuery.data ?? []).filter(
    (g) => g.status === "ATIVO" && !selectedGrupos.some((s) => s.grupo_id === g.id)
  );

  function moveGrupo(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= selectedGrupos.length) return;
    setSelectedGrupos((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((item, idx) => ({ ...item, ordem: idx }));
    });
  }

  return (
    <TooltipProvider>
      <Card className="rounded-sm">
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle className="text-base font-semibold">Grupos por Produto ou Commodity</CardTitle>
          <CardDescription className="text-xs">
            Associe 0, 1 ou vários grupos a Produtos (Compras) ou Commodities (Colheita/Comercialização). Os campos são enviados automaticamente em contexto.campos_captura ao abrir a ordem.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {alvoTipo === "PRODUTO" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              disabled={!alvoId || syncProdutoGrupos.isPending}
              onClick={() => syncProdutoGrupos.mutate()}
            >
              {syncProdutoGrupos.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
              Sincronizar -&gt; Pondaxis
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-sm gap-1.5 text-xs"
            disabled={!alvoId || saveAlvoGrupos.isPending}
            onClick={() => saveAlvoGrupos.mutate()}
          >
            {saveAlvoGrupos.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar Associação
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1">
            <GroupLabelHelp label="Vincular em" help="Produtos são usados em Compras; Commodities em Colheita (Romaneios) e Comercialização." />
            <Select
              value={alvoTipo}
              onValueChange={(v) => {
                setAlvoTipo(v as "PRODUTO" | "COMMODITY");
                setAlvoId("");
                setSelectedGrupos([]);
              }}
            >
              <SelectTrigger className="h-8 text-xs rounded-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PRODUTO" className="text-xs">Produto (Compras)</SelectItem>
                <SelectItem value="COMMODITY" className="text-xs">Commodity (Colheita / Venda)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <GroupLabelHelp
              label={alvoTipo === "PRODUTO" ? "Produto" : "Commodity"}
              help="Selecione o item para configurar seus grupos de captura."
            />
            <Select value={alvoId} onValueChange={setAlvoId}>
              <SelectTrigger className="h-8 text-xs rounded-sm">
                <SelectValue placeholder="Selecione..." />
              </SelectTrigger>
              <SelectContent>
                {alvosLista.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <GroupLabelHelp label="Adicionar grupo" help="Pode vincular nenhum, um ou vários grupos." />
            <Select
              value=""
              onValueChange={(gid) => {
                const found = (gruposQuery.data ?? []).find((g) => g.id === gid);
                if (found) {
                  setSelectedGrupos((prev) => [...prev, { grupo_id: found.id, nome: found.nome, ordem: prev.length }]);
                }
              }}
              disabled={!alvoId || availableGrupos.length === 0}
            >
              <SelectTrigger className="h-8 text-xs rounded-sm">
                <SelectValue placeholder={availableGrupos.length ? "Selecionar grupo..." : "Nenhum grupo disponível"} />
              </SelectTrigger>
              <SelectContent>
                {availableGrupos.map((g) => (
                  <SelectItem key={g.id} value={g.id} className="text-xs">
                    {g.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {selectedGrupos.length === 0 ? (
          <p className="rounded-sm border border-dashed p-4 text-center text-xs text-muted-foreground">
            Nenhum grupo vinculado a este registro.
          </p>
        ) : (
          <div className="space-y-1.5">
            {selectedGrupos.map((g, idx) => (
              <div key={g.grupo_id} className="flex items-center justify-between rounded-sm border px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="rounded-sm font-mono text-[10px]">#{idx}</Badge>
                  <span className="font-medium">{g.nome}</span>
                </div>
                <div className="flex items-center gap-0">
                  <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => moveGrupo(idx, -1)} disabled={idx === 0}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => moveGrupo(idx, 1)} disabled={idx === selectedGrupos.length - 1}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-destructive" onClick={() => setSelectedGrupos((prev) => prev.filter((_, i) => i !== idx))}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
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
