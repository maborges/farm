"use client";

import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, HelpCircle, Loader2, Pencil, Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  type CampoCapturaDirecao,
  type CampoCapturaEtapa,
  getPondaxisErrorMessage,
  type PondaxisCampoCaptura,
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
    setEtapasPadrao([]);
    setDirecoesPadrao([]);
    setStatus("ATIVO");
    setItensDraft([]);
  }

  function startEdit(row: PondaxisGrupoCaptura) {
    setEditingId(row.id);
    setNome(row.nome);
    setDescricao(row.descricao ?? "");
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
      etapas_padrao: etapasPadrao,
      direcoes_padrao: direcoesPadrao,
      status,
      itens: itensDraft.map((item, idx) => ({
        campo_captura_id: item.campo_captura_id,
        ordem: idx,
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
            className="h-7 w-7 p-0 text-destructive"
            title="Excluir grupo"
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
            <Button type="button" size="sm" variant="outline" className="rounded-sm gap-1.5 text-xs" onClick={() => gruposQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" /> Atualizar
            </Button>
          </CardHeader>
          <CardContent className="space-y-6">
            <form onSubmit={handleSubmit} className="space-y-4 rounded-sm border p-3">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <GroupLabelHelp label="Nome do grupo *" help="Ex.: Classificação Café - Chegada, Classificação Pimenta." />
                  <Input required className="h-8 text-xs rounded-sm" value={nome} onChange={(e) => setNome(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <GroupLabelHelp label="Descrição (opcional)" help="Breve explicação de quando este grupo deve ser usado." />
                  <Input className="h-8 text-xs rounded-sm" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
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
  const [produtoId, setProdutoId] = useState("");
  const [selectedGrupos, setSelectedGrupos] = useState<{ grupo_id: string; nome: string; ordem: number }[]>([]);

  const produtosQuery = useQuery({
    queryKey: ["cadastros-produtos", "balanca-grupos"],
    queryFn: () => apiFetch<ProdutoOption[]>("/cadastros/produtos?ativo=true"),
  });

  const gruposQuery = useQuery({
    queryKey: ["tara-grupos-captura"],
    queryFn: () => apiFetch<PondaxisGrupoCaptura[]>("/integracoes/tara/grupos-captura"),
  });

  const produtoGruposQuery = useQuery({
    queryKey: ["tara-produto-grupos", produtoId],
    enabled: Boolean(produtoId),
    queryFn: () => apiFetch<PondaxisProdutoGrupoCaptura[]>(`/integracoes/tara/produtos/${produtoId}/grupos-captura`),
  });

  useEffect(() => {
    if (!produtoId && (produtosQuery.data ?? []).length > 0) {
      setProdutoId(produtosQuery.data![0].id);
    }
  }, [produtoId, produtosQuery.data]);

  useEffect(() => {
    if (produtoGruposQuery.data) {
      setSelectedGrupos(
        produtoGruposQuery.data.map((pg, idx) => ({
          grupo_id: pg.grupo_id,
          nome: pg.grupo.nome,
          ordem: idx,
        }))
      );
    }
  }, [produtoGruposQuery.data]);

  const saveProdutoGrupos = useMutation({
    mutationFn: () =>
      apiFetch(`/integracoes/tara/produtos/${produtoId}/grupos-captura`, {
        method: "PUT",
        body: {
          grupos: selectedGrupos.map((g, idx) => ({ grupo_id: g.grupo_id, ordem: idx })),
        },
      }),
    onSuccess: () => {
      produtoGruposQuery.refetch();
      toast({ title: "Grupos do produto salvos." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao salvar grupos do produto",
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
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base font-semibold">Grupos por Produto</CardTitle>
          <CardDescription className="text-xs">
            Associe 0, 1 ou vários grupos a cada produto. Ao gerar uma ordem de pesagem, os campos dos grupos vinculados são enviados automaticamente.
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-sm gap-1.5 text-xs"
          disabled={!produtoId || saveProdutoGrupos.isPending}
          onClick={() => saveProdutoGrupos.mutate()}
        >
          {saveProdutoGrupos.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Salvar Grupos do Produto
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <GroupLabelHelp label="Produto" help="Selecione o produto (ex.: Café Arábica, Pimenta-do-Reino) para configurar seus grupos de captura." />
            <Select value={produtoId} onValueChange={setProdutoId}>
              <SelectTrigger className="h-8 text-xs rounded-sm">
                <SelectValue placeholder="Selecione um produto..." />
              </SelectTrigger>
              <SelectContent>
                {(produtosQuery.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <GroupLabelHelp label="Adicionar grupo ao produto" help="Um produto pode ter nenhum, um ou vários grupos." />
            <Select
              value=""
              onValueChange={(gid) => {
                const found = (gruposQuery.data ?? []).find((g) => g.id === gid);
                if (found) {
                  setSelectedGrupos((prev) => [...prev, { grupo_id: found.id, nome: found.nome, ordem: prev.length }]);
                }
              }}
              disabled={!produtoId || availableGrupos.length === 0}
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
            Nenhum grupo vinculado a este produto.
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
