"use client";

import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Ban, CheckCircle2, Loader2, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  getPondaxisErrorMessage,
  type PondaxisCatalogKind,
  toArray,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PondaxisCaptureFieldsManager } from "@/components/balanca/pondaxis-capture-fields";
import {
  PondaxisCaptureGroupsManager,
  PondaxisProductCaptureGroupsPanel,
} from "@/components/balanca/pondaxis-capture-groups";
import { useToast } from "@/hooks/use-toast";

const CATALOG_TABS: { kind: PondaxisCatalogKind; label: string; hint: string }[] = [
  { kind: "produtos", label: "Produtos", hint: "Grãos, insumos, ração e gado." },
  { kind: "sacarias", label: "Sacarias", hint: "Embalagens / Big Bags para desconto de tara." },
  { kind: "participantes", label: "Participantes", hint: "Filiais, clientes e fornecedores." },
  { kind: "motoristas", label: "Motoristas", hint: "CPF e nome dos motoristas habilitados." },
  { kind: "veiculos", label: "Veículos", hint: "Placas, tara de referência e tag UHF." },
  { kind: "lotes", label: "Lotes / Piquetes", hint: "Lotes e pastos para pesagem pecuária." },
  { kind: "categorias", label: "Categorias Animais", hint: "Categorias de rebanho por sexo." },
  { kind: "campos-captura", label: "Campos de Captura", hint: "Campos dinâmicos de qualidade/classificação na balança." },
];

type CatalogRecord = Record<string, unknown> & {
  id?: string;
  external_id?: string;
  codigo?: string;
  descricao?: string;
  nome?: string;
  placa?: string;
  documento?: string;
  tipo?: string;
  unidade_padrao?: string;
  peso_unidade_kg?: number | string;
  status?: string;
  origem?: string;
};

export function PondaxisCatalogs() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [activeKind, setActiveKind] = useState<PondaxisCatalogKind>("produtos");
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [formState, setFormState] = useState({
    external_id: "",
    codigo: "",
    descricao: "",
    extra: "",
    tara_kg: "",
    unidade: "KG",
  });

  const catalogQuery = useQuery({
    queryKey: ["tara-catalog", activeKind, activeKind === "produtos" ? incluirInativos : false],
    queryFn: async () => {
      const qs =
        activeKind === "produtos" && incluirInativos ? "?incluir_inativos=true" : "";
      return toArray<CatalogRecord>(
        await apiFetch<unknown>(`/integracoes/tara/catalogs/${activeKind}${qs}`)
      );
    },
  });

  const elegiveisProdutosQuery = useQuery({
    queryKey: ["cadastros-produtos", "elegiveis-pondaxis"],
    enabled: activeKind === "produtos",
    queryFn: () =>
      apiFetch<Array<{ id: string; nome: string; codigo_interno?: string | null; unidade_medida: string }>>(
        "/cadastros/produtos?ativo=true&incluir_sistema=false&passa_pela_balanca=true"
      ),
  });

  const syncBatch = useMutation({
    mutationFn: () =>
      apiFetch<{ kind: string; sent: number }>(`/integracoes/tara/catalogs/${activeKind}/sync-from-deepfarms`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (res) => {
      cache.invalidateQueries({ queryKey: ["tara-catalog", activeKind] });
      toast({
        title: "Sincronização concluída",
        description: `${res.sent} registro(s) enviados do DeepFarms para o Pondaxis (${activeKind}).`,
      });
    },
    onError: (err) => {
      toast({
        title: "Falha na sincronização em lote",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const upsertItem = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch(`/integracoes/tara/catalogs/${activeKind}`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      setFormState({ external_id: "", codigo: "", descricao: "", extra: "", tara_kg: "", unidade: "KG" });
      cache.invalidateQueries({ queryKey: ["tara-catalog", activeKind] });
      toast({ title: "Item salvo no catálogo Pondaxis." });
    },
  });

  const inactivateProduct = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/integracoes/tara/catalogs/produtos/${id}/inativar`, { method: "POST" }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-catalog", "produtos"] });
      toast({ title: "Produto inativado no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Falha ao inativar produto",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const reactivateProduct = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/integracoes/tara/catalogs/produtos/${id}/reativar`, { method: "POST" }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["tara-catalog", "produtos"] });
      toast({ title: "Produto reativado no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Falha ao reativar produto",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  function buildUpsertPayload(): Record<string, unknown> {
    const ext = formState.external_id.trim() || `manual-${Date.now()}`;
    if (activeKind === "produtos") {
      return {
        external_id: ext,
        codigo: formState.codigo.trim().toUpperCase(),
        descricao: formState.descricao.trim(),
        unidade_padrao: formState.unidade,
        peso_unidade_kg: Number(formState.tara_kg) || 60.0,
      };
    }
    if (activeKind === "sacarias") {
      return {
        external_id: ext,
        codigo: formState.codigo.trim().toUpperCase(),
        descricao: formState.descricao.trim(),
        tara_kg: Number(formState.tara_kg) || 2.5,
        movimento: "AMBOS",
      };
    }
    if (activeKind === "participantes") {
      return {
        external_id: ext,
        documento: formState.codigo.replace(/\D/g, ""),
        nome: formState.descricao.trim(),
        tipo: formState.extra || "AMBOS",
        cidade_uf: "",
      };
    }
    if (activeKind === "motoristas") {
      return {
        external_id: ext,
        documento: formState.codigo.replace(/\D/g, ""),
        nome: formState.descricao.trim(),
      };
    }
    if (activeKind === "veiculos") {
      return {
        external_id: ext,
        placa: formState.codigo.replace(/[^a-zA-Z0-9]/g, "").toUpperCase(),
        tipo: formState.descricao.trim() || "BITREM",
        tara_referencia_kg: Number(formState.tara_kg) || undefined,
        rfid_uhf_tag: formState.extra.trim() || undefined,
      };
    }
    if (activeKind === "lotes") {
      return {
        external_id: ext,
        codigo: formState.codigo.trim().toUpperCase(),
        descricao: formState.descricao.trim(),
      };
    }
    return {
      external_id: ext,
      codigo: formState.codigo.trim().toUpperCase(),
      descricao: formState.descricao.trim(),
      sexo: formState.extra || "AMBOS",
    };
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    upsertItem.mutate(buildUpsertPayload());
  }

  const items = toArray<CatalogRecord>(catalogQuery.data);
  const currentTab = CATALOG_TABS.find((t) => t.kind === activeKind) ?? CATALOG_TABS[0];

  const columns: ColumnDef<CatalogRecord>[] = [
    {
      id: "nome_descricao",
      header: "Descrição / Nome",
      accessorFn: (item) => String(item.descricao || item.nome || item.placa || item.codigo || "Registro"),
      cell: (_value, item) => (
        <span className="font-medium">
          {String(item.descricao || item.nome || item.placa || item.codigo || "Registro")}
        </span>
      ),
    },
    {
      id: "codigo_doc",
      header: "Código / Placa / Documento",
      accessorFn: (item) =>
        [item.codigo, item.placa, item.documento].filter(Boolean).join(" · ") || "—",
      cell: (_value, item) => (
        <span className="font-mono text-xs text-muted-foreground">
          {[item.codigo, item.placa, item.documento].filter(Boolean).join(" · ") || "—"}
        </span>
      ),
    },
    ...(activeKind !== "produtos"
      ? [
          {
            id: "external_id",
            header: "ID Externo",
            accessorFn: (item: CatalogRecord) => String(item.external_id || "—"),
            cell: (_value: unknown, item: CatalogRecord) => (
              <span className="font-mono text-xs text-muted-foreground">{item.external_id || "—"}</span>
            ),
          },
        ]
      : []),
    ...(activeKind === "produtos"
      ? [
          {
            id: "origem",
            header: "Origem",
            accessorFn: (item: CatalogRecord) => String(item.origem || "API"),
            cell: (_value: unknown, item: CatalogRecord) => (
              <Badge variant="outline" className="rounded-sm text-[11px]">
                {String(item.origem || "API")}
              </Badge>
            ),
          },
          {
            id: "status",
            header: "Status",
            accessorFn: (item: CatalogRecord) => String(item.status || "ATIVO"),
            cell: (_value: unknown, item: CatalogRecord) => {
              const isInativo = String(item.status || "ATIVO").toUpperCase() === "INATIVO";
              return (
                <Badge
                  variant="outline"
                  className={`rounded-sm gap-1 text-[11px] ${
                    isInativo ? "text-amber-600 border-amber-500/40" : "text-emerald-600"
                  }`}
                >
                  {isInativo ? <Ban className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                  {isInativo ? "Inativo" : "Ativo"}
                </Badge>
              );
            },
          },
          {
            id: "acoes",
            header: "",
            cell: (_value: unknown, item: CatalogRecord) => {
              const origem = String(item.origem || "API").toUpperCase();
              if (origem !== "PORTAL") return null;
              const productId = item.id ? String(item.id) : "";
              const isInativo = String(item.status || "ATIVO").toUpperCase() === "INATIVO";
              const busy = inactivateProduct.isPending || reactivateProduct.isPending;
              return (
                <div className="flex items-center justify-end gap-0">
                  {isInativo ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 border-0 text-emerald-600 hover:text-emerald-700"
                      title="Reativar produto"
                      disabled={!productId || busy}
                      onClick={() => reactivateProduct.mutate(productId)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 border-0 text-red-600 hover:text-red-700"
                      title="Inativar produto"
                      disabled={!productId || busy}
                      onClick={() => inactivateProduct.mutate(productId)}
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              );
            },
          },
        ]
      : [
          {
            id: "status",
            header: "Sincronização",
            accessorFn: () => "Sincronizado",
            cell: () => (
              <Badge variant="outline" className="rounded-sm gap-1 text-[11px] text-emerald-600">
                <CheckCircle2 className="h-3 w-3" /> Sincronizado
              </Badge>
            ),
          },
        ]),
  ];

  return (
    <div className="space-y-6">
      <Tabs value={activeKind} onValueChange={(v) => setActiveKind(v as PondaxisCatalogKind)}>
        <TabsList className="flex flex-wrap h-auto gap-1 rounded-sm">
          {CATALOG_TABS.map((tab) => (
            <TabsTrigger key={tab.kind} value={tab.kind} className="rounded-sm text-xs">
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {activeKind === "campos-captura" ? (
        <Tabs defaultValue="campos" className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1 rounded-sm">
            <TabsTrigger value="campos" className="rounded-sm text-xs">
              1. Campos de Captura
            </TabsTrigger>
            <TabsTrigger value="grupos" className="rounded-sm text-xs">
              2. Grupos de Captura
            </TabsTrigger>
            <TabsTrigger value="produtos" className="rounded-sm text-xs">
              3. Grupos por Produto
            </TabsTrigger>
          </TabsList>
          <TabsContent value="campos">
            <PondaxisCaptureFieldsManager />
          </TabsContent>
          <TabsContent value="grupos">
            <PondaxisCaptureGroupsManager />
          </TabsContent>
          <TabsContent value="produtos">
            <PondaxisProductCaptureGroupsPanel />
          </TabsContent>
        </Tabs>
      ) : (
        <Card className="rounded-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">{currentTab.label} — Pondaxis</CardTitle>
            <CardDescription className="text-xs">{currentTab.hint}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeKind === "produtos" && (
              <div className="flex items-center gap-2 pr-2">
                <Switch
                  id="incluir-inativos-produtos"
                  checked={incluirInativos}
                  onCheckedChange={setIncluirInativos}
                />
                <Label htmlFor="incluir-inativos-produtos" className="text-xs cursor-pointer">
                  Incluir inativos
                </Label>
              </div>
            )}
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              onClick={() => catalogQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Atualizar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              disabled={syncBatch.isPending}
              onClick={() => syncBatch.mutate()}
            >
              {syncBatch.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUpRight className="h-3.5 w-3.5" />
              )}
              Sincronizar Cadastros do DeepFarms -&gt; Pondaxis
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {activeKind === "produtos" && (
            <Alert className="rounded-sm">
              <AlertTitle className="text-xs font-semibold">
                Elegíveis para envio ao Pondaxis: {(elegiveisProdutosQuery.data ?? []).length} produto(s) do assinante marcados com &quot;Passa pela balança&quot;
              </AlertTitle>
              <AlertDescription className="text-xs text-muted-foreground">
                Apenas produtos próprios do assinante com a opção <strong>Passa pela balança</strong> ativada são enviados na sincronização (produtos do catálogo base são excluídos). A tabela abaixo reflete os itens já gravados no Pondaxis.
              </AlertDescription>
            </Alert>
          )}
          <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-4 rounded-sm border p-3">
            <div className="space-y-1">
              <Label className="text-xs">
                {activeKind === "veiculos"
                  ? "Placa *"
                  : activeKind === "participantes" || activeKind === "motoristas"
                  ? "CPF / CNPJ *"
                  : "Código *"}
              </Label>
              <Input
                required
                className="h-8 text-xs rounded-sm"
                placeholder={activeKind === "veiculos" ? "ABC1D23" : activeKind === "motoristas" ? "12345678901" : "SOJA-COM"}
                value={formState.codigo}
                onChange={(e) => setFormState({ ...formState, codigo: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                {activeKind === "veiculos"
                  ? "Tipo (ex: BITREM)"
                  : activeKind === "participantes" || activeKind === "motoristas"
                  ? "Nome *"
                  : "Descrição *"}
              </Label>
              <Input
                required
                className="h-8 text-xs rounded-sm"
                value={formState.descricao}
                onChange={(e) => setFormState({ ...formState, descricao: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">ID Externo (DeepFarms)</Label>
              <Input
                className="h-8 text-xs rounded-sm"
                placeholder="opcional"
                value={formState.external_id}
                onChange={(e) => setFormState({ ...formState, external_id: e.target.value })}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" size="sm" variant="outline" className="h-8 rounded-sm gap-1 text-xs w-full" disabled={upsertItem.isPending}>
                <Plus className="h-3.5 w-3.5" /> Enviar Avulso
              </Button>
            </div>
          </form>

          {upsertItem.isError && (
            <Alert variant="destructive" className="rounded-sm">
              <AlertTitle>Erro ao enviar item</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(upsertItem.error)}</AlertDescription>
            </Alert>
          )}

          {catalogQuery.isError ? (
            <Alert variant="destructive" className="rounded-sm">
              <AlertTitle>Falha ao consultar catálogo</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(catalogQuery.error)}</AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={items}
              columns={columns}
              isLoading={catalogQuery.isLoading}
              searchPlaceholder={`Buscar em ${currentTab.label.toLowerCase()}...`}
              exportFileName={`pondaxis-${activeKind}`}
              emptyMessage='Nenhum registro sincronizado neste catálogo ainda. Clique em "Sincronizar Cadastros do DeepFarms -> Pondaxis".'
            />
          )}
        </CardContent>
        </Card>
      )}
    </div>
  );
}
