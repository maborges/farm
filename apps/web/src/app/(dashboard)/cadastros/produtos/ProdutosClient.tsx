"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import {
  type ConfiguracaoPesagemAlvo,
  type SubjectTypePesagem,
  type TipoPesagemOrdem,
  TIPOS_PESAGEM_POR_DIRECAO,
} from "@/lib/pondaxis";
import { toast } from "sonner";
import { Package, Plus, Pencil, XCircle, Save, Copy, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogBody
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Form, FormField, FormItem, FormLabel, FormControl, FormMessage,
} from "@/components/ui/form";

// ---------------------------------------------------------------------------
// Enums — espelham backend UnidadeMedida
// ---------------------------------------------------------------------------

const UNIDADES = [
  { value: "UN", label: "UN — Unidade" },
  { value: "KG", label: "KG — Quilograma" },
  { value: "G", label: "G — Grama" },
  { value: "T", label: "T — Tonelada" },
  { value: "L", label: "L — Litro" },
  { value: "ML", label: "ML — Mililitro" },
  { value: "M3", label: "M³ — Metro cúbico" },
  { value: "SACA", label: "SACA — Saca 60 kg" },
  { value: "SC40", label: "SC40 — Saca 40 kg" },
  { value: "FARDO", label: "FARDO" },
  { value: "CX", label: "CX — Caixa" },
  { value: "M", label: "M — Metro linear" },
  { value: "M2", label: "M² — Metro quadrado" },
  { value: "H", label: "H — Hora" },
];

const STORAGE_KEY_INCLUIR_PRODUTOS_SISTEMA = "cadastros-produtos:incluir-sistema:v2";

const hasTenantOwnership = (tenantId: string | null | undefined) =>
  tenantId !== null &&
  tenantId !== undefined &&
  tenantId !== "" &&
  tenantId !== "null";

// Categorias-sistema agrícolas semeadas na migration 20260723f — mesmos IDs
// usados em core/cadastros/produtos/service.py:CATEGORIA_SISTEMA_PARA_TIPO.
const CATEGORIAS_SISTEMA_AGRICOLAS = new Set([
  "11111111-ca70-0000-0000-000000000001", // Sementes
  "11111111-ca70-0000-0000-000000000002", // Defensivos Agrícolas
  "11111111-ca70-0000-0000-000000000003", // Fertilizantes e Corretivos
  "11111111-ca70-0000-0000-000000000004", // Inoculantes
  "11111111-ca70-0000-0000-000000000005", // Adjuvantes
]);

// Achata a árvore de categorias em ordem pai → filhos (DFS), com `depth` para
// indentação visual no Select — sem isso, pai e filhas ficam misturados numa
// lista plana e o usuário não consegue distinguir hierarquia (nem saber que
// uma categoria-pai também pode ser escolhida diretamente, herdando o plano
// de contas vinculado a ela — ver ComprasService._resolver_plano_conta_por_categoria).
const buildCategoriaHierarquia = (categorias: CategoriaProduto[]): { id: string; nome: string; depth: number }[] => {
  const porPai = new Map<string | null, CategoriaProduto[]>();
  for (const c of categorias) {
    const chave = c.parent_id ?? null;
    if (!porPai.has(chave)) porPai.set(chave, []);
    porPai.get(chave)!.push(c);
  }
  for (const lista of porPai.values()) {
    lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }

  const resultado: { id: string; nome: string; depth: number }[] = [];
  const visitar = (parentId: string | null, depth: number, visitados: Set<string>) => {
    for (const c of porPai.get(parentId) ?? []) {
      if (visitados.has(c.id)) continue; // guardrail contra ciclo acidental
      visitados.add(c.id);
      resultado.push({ id: c.id, nome: c.nome, depth });
      visitar(c.id, depth + 1, visitados);
    }
  };
  visitar(null, 0, new Set());
  return resultado;
};

// Sobe a árvore de categorias (via parent_id) até achar uma categoria-sistema
// conhecida — decide se mostra o campo "Princípio Ativo" (produto agrícola).
const isCategoriaAgricola = (categoriaId: string | undefined, categorias: CategoriaProduto[]): boolean => {
  let atualId = categoriaId;
  const visitados = new Set<string>();
  while (atualId && !visitados.has(atualId)) {
    if (CATEGORIAS_SISTEMA_AGRICOLAS.has(atualId)) return true;
    visitados.add(atualId);
    atualId = categorias.find((c) => c.id === atualId)?.parent_id ?? undefined;
  }
  return false;
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Marca { id: string; nome: string; }
export interface ModeloProduto { id: string; nome: string; marca_id: string; }
export interface CategoriaProduto { id: string; nome: string; cor?: string; parent_id?: string | null; }

export interface Produto {
  id: string;
  tenant_id?: string | null;
  nome: string;
  tipo: string;
  unidade_medida: string;
  codigo_interno?: string;
  sku?: string;
  codigo_barras?: string;
  descricao?: string;
  marca_id?: string;
  modelo_id?: string;
  marca?: string;
  fabricante?: string;
  referencia_fabricante?: string;
  categoria_id?: string;
  produto_referencia_id?: string | null;
  qtd_conteudo?: number;
  unidade_conteudo?: string;
  estoque_minimo: number;
  preco_medio: number;
  preco_ultima_compra?: number;
  passa_pela_balanca?: boolean;
  ativo: boolean;
  principio_ativo?: string;
  detalhe_agricola?: {
    principio_ativo?: string;
  };
  // desnormalizados
  marca_nome?: string;
  modelo_nome?: string;
  categoria_nome?: string;
}

type FormState = Omit<Partial<Produto>, "id" | "marca_nome" | "modelo_nome" | "categoria_nome">;

const emptyForm = (): FormState => ({
  nome: "", unidade_medida: "UN", ativo: true, passa_pela_balanca: false,
  codigo_interno: "", sku: "", descricao: "",
  marca_id: undefined, modelo_id: undefined,
  marca: "", fabricante: "", referencia_fabricante: "",
  categoria_id: undefined, principio_ativo: "",
  qtd_conteudo: undefined, unidade_conteudo: undefined,
  preco_medio: 0,
});

const buildProdutoPayload = (data: FormState, categorias: CategoriaProduto[]) => {
  const payload = Object.fromEntries(
    Object.entries(data).filter(([, v]) => v !== "" && v !== undefined)
  ) as Record<string, unknown>;

  const principioAtivo =
    typeof data.principio_ativo === "string" ? data.principio_ativo.trim() : "";

  delete payload.principio_ativo;

  if (isCategoriaAgricola(data.categoria_id, categorias) || principioAtivo) {
    payload.detalhe_agricola = { principio_ativo: principioAtivo };
  }

  return payload;
};

const labelEmbalagem = (p: Produto) => {
  if (!p.qtd_conteudo) return p.unidade_medida;
  const unidade = UNIDADES.find((u) => u.value === p.unidade_conteudo)?.label || p.unidade_conteudo;
  return `${p.qtd_conteudo} ${unidade}`;
};

const formatPrecoMedio = (value: number) => (
  value > 0
    ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—"
);

const createProdutoColumns = (
  openEdit: (p: Produto) => void,
  openDuplicate: (p: Produto) => void,
  confirmarExclusao: (p: Produto) => void,
): ColumnDef<Produto>[] => [
  {
    id: "nome",
    header: "Nome / Marca · Modelo",
    accessorFn: (row) => row.nome,
    sortable: true,
    filterable: true,
    cell: (value: string, row: Produto) => (
      <div>
        <div className="font-medium text-sm">{value}</div>
        {(row.marca_nome || row.modelo_nome) && (
          <div className="text-[11px] text-muted-foreground">
            {[row.marca_nome, row.modelo_nome].filter(Boolean).join(" · ")}
          </div>
        )}
      </div>
    ),
  },
  {
    id: "categoria",
    header: "Categoria",
    accessorFn: (row) => row.categoria_nome || "",
    sortable: true,
    cell: (value: string) => (
      value ? (
        <Badge variant="outline" className="text-xs">{value}</Badge>
      ) : (
        <span className="text-muted-foreground text-xs">Sem categoria</span>
      )
    ),
  },
  {
    id: "embalagem",
    header: "Embalagem",
    accessorFn: (row) => labelEmbalagem(row),
    sortable: false,
    cell: (value) => <span className="text-muted-foreground text-xs">{value}</span>,
  },
  {
    id: "codigo_interno",
    header: "Código",
    accessorKey: "codigo_interno",
    sortable: false,
    cell: (value) => <span className="text-muted-foreground text-xs">{value || "—"}</span>,
  },
  {
    id: "preco_medio",
    header: "Preço Médio",
    accessorKey: "preco_medio",
    sortable: true,
    cell: (value: number) => (
      <span className="text-muted-foreground text-xs tabular-nums">
        {formatPrecoMedio(value ?? 0)}
      </span>
    ),
  },
  {
    id: "principio_ativo",
    header: "Princípio Ativo",
    accessorFn: (row) => row.principio_ativo || row.detalhe_agricola?.principio_ativo || "",
    sortable: false,
    cell: (value: string) => (
      <span className="text-muted-foreground text-xs">{value || "—"}</span>
    ),
  },
  {
    id: "status",
    header: "Status",
    accessorKey: "ativo",
    sortable: false,
    cell: (value: boolean) => (
      <StatusBadge status={value ? "ativo" : "inativo"} />
    ),
  },
  {
    id: "acoes",
    header: "",
    accessorKey: "id",
    sortable: false,
    filterable: false,
    exportable: false,
    cell: (_id: string, row: Produto) => (
      <div className="flex items-center gap-0 justify-end">
        <Button
          size="icon"
          variant="ghost"
          className="size-7 text-muted-foreground hover:text-primary"
          title="Duplicar como base"
          onClick={() => openDuplicate(row)}
        >
          <Copy className="size-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="size-7 text-primary hover:text-primary"
          title="Editar"
          onClick={() => openEdit(row)}
        >
          <Pencil className="size-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="size-7 text-destructive hover:text-destructive"
          title="Excluir"
          onClick={() => confirmarExclusao(row)}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    ),
  },
];

const createCatalogoBaseColumns = (
  adotadosPorRefId: Set<string>,
  onUsarComoBase: (p: Produto) => void,
): ColumnDef<Produto>[] => [
  {
    id: "nome",
    header: "Produto Padrão",
    accessorFn: (row) => row.nome,
    sortable: true,
    filterable: true,
    cell: (value: string, row: Produto) => (
      <div>
        <div className="font-medium text-sm">{value}</div>
        {row.principio_ativo && (
          <div className="text-[11px] text-muted-foreground">
            Princípio ativo: {row.principio_ativo}
          </div>
        )}
      </div>
    ),
  },
  {
    id: "categoria",
    header: "Categoria",
    accessorFn: (row) => row.categoria_nome || row.tipo,
    sortable: true,
    cell: (_value: string, row: Produto) =>
      row.categoria_nome ? (
        <span className="text-xs">{row.categoria_nome}</span>
      ) : (
        <Badge variant="outline" className="text-[11px]">
          {row.tipo}
        </Badge>
      ),
  },
  {
    id: "unidade_medida",
    header: "Unidade",
    accessorKey: "unidade_medida",
    sortable: true,
    cell: (value: string) => <span className="font-mono text-xs font-semibold">{value}</span>,
  },
  {
    id: "adotado",
    header: "Situação",
    accessorFn: (row) => (adotadosPorRefId.has(row.id) ? "Já cadastrado" : "Disponível"),
    sortable: true,
    cell: (_value: string, row: Produto) =>
      adotadosPorRefId.has(row.id) ? (
        <Badge variant="outline" className="text-[11px] bg-emerald-50 text-emerald-700 border-emerald-200">
          Já cadastrado
        </Badge>
      ) : (
        <Badge variant="outline" className="text-[11px] text-muted-foreground">
          Disponível
        </Badge>
      ),
  },
  {
    id: "acoes",
    header: "",
    accessorKey: "id",
    sortable: false,
    filterable: false,
    exportable: false,
    cell: (_id: string, row: Produto) => (
      <div className="flex items-center gap-0 justify-end">
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          onClick={() => onUsarComoBase(row)}
        >
          <Copy className="size-3.5 mr-1.5" />
          Usar como base
        </Button>
      </div>
    ),
  },
];

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

export function ProdutosClient({
  initialProdutos,
  initialMarcas,
  initialModelos,
  initialCategorias,
}: {
  initialProdutos?: Produto[];
  initialMarcas?: Marca[];
  initialModelos?: ModeloProduto[];
  initialCategorias?: CategoriaProduto[];
}) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<{ open: boolean; produto?: Produto }>({ open: false });
  const [excluindo, setExcluindo] = useState<Produto | null>(null);
  const formMethods = useForm<FormState>({
    defaultValues: emptyForm(),
  });

  // Queries
  const { data: produtos = [], isLoading } = useQuery<Produto[]>({
    queryKey: ["cadastros-produtos"],
    queryFn: () => apiFetch("/cadastros/produtos", {
      params: {
        ativo: true,
      },
    }),
    initialData: initialProdutos?.filter((p) => hasTenantOwnership(p.tenant_id)),
  });

  const produtosProprios = produtos.filter((produto) => hasTenantOwnership(produto.tenant_id));
  const adotadosPorRefId = new Set(
    produtosProprios.map((p) => p.produto_referencia_id).filter((id): id is string => Boolean(id)),
  );

  // Catálogo de produtos padrão (tenant_id NULL) para o fluxo "criar a partir de padrão".
  const { data: produtosSistema = [] } = useQuery<Produto[]>({
    queryKey: ["cadastros-produtos-sistema"],
    queryFn: () => apiFetch("/cadastros/produtos", {
      params: { incluir_sistema: true, ativo: true },
    }),
    select: (data) => data.filter((p) => !hasTenantOwnership(p.tenant_id)),
  });

  const { data: marcas = [] } = useQuery<Marca[]>({
    queryKey: ["cadastros-marcas"],
    queryFn: () => apiFetch("/cadastros/marcas?ativo=true"),
    initialData: initialMarcas,
  });

  const { data: modelos = [] } = useQuery<ModeloProduto[]>({
    queryKey: ["cadastros-modelos-produto"],
    queryFn: () => apiFetch("/cadastros/modelos-produto?ativo=true"),
    initialData: initialModelos,
  });

  const { data: categorias = [] } = useQuery<CategoriaProduto[]>({
    queryKey: ["cadastros-categorias-produto"],
    queryFn: () => apiFetch("/cadastros/categorias-produto?ativo=true"),
    initialData: initialCategorias,
  });

  const [pesagemCfg, setPesagemCfg] = useState<{
    subject_type_padrao: SubjectTypePesagem | null;
    tipo_pesagem_entrada: TipoPesagemOrdem | null;
    tipo_pesagem_saida: TipoPesagemOrdem | null;
    tipo_pesagem_interna: TipoPesagemOrdem | null;
  }>({
    subject_type_padrao: null,
    tipo_pesagem_entrada: null,
    tipo_pesagem_saida: null,
    tipo_pesagem_interna: null,
  });

  // Mutations
  const save = useMutation<Produto, Error, FormState>({
    mutationFn: (data: FormState) => {
      const payload = buildProdutoPayload(data, categorias);
      return dialog.produto
        ? apiFetch(`/cadastros/produtos/${dialog.produto.id}`, { method: "PATCH", body: JSON.stringify(payload) })
        : apiFetch("/cadastros/produtos", { method: "POST", body: JSON.stringify(payload) });
    },
    onSuccess: async (savedProduto, variables) => {
      if (savedProduto?.id && (variables.passa_pela_balanca || pesagemCfg.subject_type_padrao || pesagemCfg.tipo_pesagem_entrada || pesagemCfg.tipo_pesagem_saida || pesagemCfg.tipo_pesagem_interna)) {
        try {
          await apiFetch(`/integracoes/tara/configuracoes-pesagem/PRODUTO/${savedProduto.id}`, {
            method: "PUT",
            body: JSON.stringify({
              passa_pela_balanca: Boolean(variables.passa_pela_balanca),
              ...pesagemCfg,
            }),
          });
        } catch {
          // Não bloqueia o salvamento do produto se a integração não estiver ativa
        }
      }
      qc.setQueriesData<Produto[]>(
        { queryKey: ["cadastros-produtos"] },
        (current) => {
          if (!current) return [savedProduto];
          const existingIndex = current.findIndex((produto) => produto.id === savedProduto.id);
          if (existingIndex === -1) return [savedProduto, ...current];
          return current.map((produto) => (produto.id === savedProduto.id ? savedProduto : produto));
        },
      );
      qc.invalidateQueries({ queryKey: ["cadastros-produtos"] });
      toast.success(dialog.produto ? "Produto atualizado com sucesso" : "Produto cadastrado com sucesso");
      setDialog({ open: false });
    },
    onError: () => toast.error(dialog.produto ? "Erro ao atualizar produto" : "Erro ao cadastrar produto"),
  });

  const remover = useMutation<void, Error, string>({
    mutationFn: (produtoId: string) => apiFetch(`/cadastros/produtos/${produtoId}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cadastros-produtos"] });
      toast.success("Produto excluído com sucesso");
      setExcluindo(null);
    },
    onError: () => toast.error("Erro ao excluir produto"),
  });

  const openCreate = () => {
    formMethods.reset(emptyForm());
    setDialog({ open: true });
  };
  const openDuplicate = (base: Produto) => {
    formMethods.reset({
      ...emptyForm(),
      nome: `${base.nome} (Cópia)`,
      unidade_medida: base.unidade_medida,
      descricao: base.descricao ?? "",
      categoria_id: base.categoria_id,
      marca_id: base.marca_id,
      modelo_id: base.modelo_id,
      marca: base.marca ?? "",
      fabricante: base.fabricante ?? "",
      referencia_fabricante: base.referencia_fabricante ?? "",
      qtd_conteudo: base.qtd_conteudo,
      unidade_conteudo: base.unidade_conteudo,
      principio_ativo: base.principio_ativo ?? base.detalhe_agricola?.principio_ativo ?? "",
      produto_referencia_id: undefined,
    });
    setDialog({ open: true });
  };
  const openFromTemplate = (base: Produto) => {
    aplicarProdutoReferencia(base.id);
    setDialog({ open: true });
  };
  const aplicarProdutoReferencia = (referenciaId: string) => {
    if (referenciaId === "none") {
      formMethods.reset(emptyForm());
      return;
    }
    const base = produtosSistema.find((p) => p.id === referenciaId);
    if (!base) return;
    formMethods.reset({
      ...emptyForm(),
      nome: base.nome, unidade_medida: base.unidade_medida,
      descricao: base.descricao ?? "",
      categoria_id: base.categoria_id,
      fabricante: base.fabricante ?? "",
      referencia_fabricante: base.referencia_fabricante ?? "",
      qtd_conteudo: base.qtd_conteudo, unidade_conteudo: base.unidade_conteudo,
      principio_ativo: base.principio_ativo ?? base.detalhe_agricola?.principio_ativo ?? "",
      produto_referencia_id: base.id,
    });
  };
  const openEdit = (p: Produto) => {
    formMethods.reset({
      nome: p.nome, unidade_medida: p.unidade_medida, ativo: p.ativo,
      codigo_interno: p.codigo_interno ?? "", sku: p.sku ?? "",
      codigo_barras: p.codigo_barras ?? "", descricao: p.descricao ?? "",
      marca_id: p.marca_id, modelo_id: p.modelo_id,
      marca: p.marca ?? "", fabricante: p.fabricante ?? "",
      referencia_fabricante: p.referencia_fabricante ?? "",
      categoria_id: p.categoria_id, principio_ativo: p.principio_ativo ?? p.detalhe_agricola?.principio_ativo ?? "",
      qtd_conteudo: p.qtd_conteudo, unidade_conteudo: p.unidade_conteudo,
      preco_medio: p.preco_medio,
      preco_ultima_compra: p.preco_ultima_compra,
      passa_pela_balanca: Boolean(p.passa_pela_balanca),
    });
    setDialog({ open: true, produto: p });
    setPesagemCfg({
      subject_type_padrao: null,
      tipo_pesagem_entrada: null,
      tipo_pesagem_saida: null,
      tipo_pesagem_interna: null,
    });
    if (p.id && p.passa_pela_balanca) {
      apiFetch<ConfiguracaoPesagemAlvo>(`/integracoes/tara/configuracoes-pesagem/PRODUTO/${p.id}`)
        .then((cfg) => {
          setPesagemCfg({
            subject_type_padrao: cfg.subject_type_padrao ?? null,
            tipo_pesagem_entrada: cfg.tipo_pesagem_entrada ?? null,
            tipo_pesagem_saida: cfg.tipo_pesagem_saida ?? null,
            tipo_pesagem_interna: cfg.tipo_pesagem_interna ?? null,
          });
        })
        .catch(() => {});
    }
  };

  const watchedForm = useWatch({
    control: formMethods.control,
  });

  const modelosFiltrados = watchedForm.marca_id
    ? modelos.filter((m) => m.marca_id === watchedForm.marca_id)
    : modelos;

  const categoriasHierarquia = buildCategoriaHierarquia(categorias);

  // Display texts for selects
  const categoriaSelecionada = categorias.find((c) => c.id === watchedForm.categoria_id);
  const marcaSelecionada = marcas.find((m) => m.id === watchedForm.marca_id);
  const modeloSelecionado = modelosFiltrados.find((m) => m.id === watchedForm.modelo_id);

  const catDisplay = categoriaSelecionada?.nome || "";
  const marcaDisplay = marcaSelecionada?.nome || "";
  const modeloDisplay = modeloSelecionado?.nome || "";


  return (
    <div className="p-6 h-[calc(100vh-4rem)] flex flex-col gap-6 min-h-0">
      <div className="shrink-0">
        <PageHeader
        title="Catálogo de Produtos"
        description="Dados mestres de insumos, almoxarifado, EPIs e serviços."
        icon={<Package className="text-primary" size={22} />}
        breadcrumbs={[{ label: "Cadastros", href: "/cadastros" }, { label: "Produtos" }]}
        actions={
          <Button variant="outline" size="sm" onClick={openCreate}>
            <Plus className="size-4 mr-2" /> Novo Produto
          </Button>
        }
      />
      </div>

      {/* Abas: Meus Produtos vs Catálogo Base da Plataforma */}
      <Tabs defaultValue="meus-produtos" className="flex-1 min-h-0 flex flex-col">
        <TabsList className="w-fit shrink-0">
          <TabsTrigger value="meus-produtos">
            Meus Produtos ({produtosProprios.length})
          </TabsTrigger>
          <TabsTrigger value="catalogo-base">
            Catálogo Base da Plataforma ({produtosSistema.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="meus-produtos" className="flex-1 min-h-0 mt-3">
          {isLoading ? (
            <div className="text-center py-12 text-muted-foreground h-full flex items-center justify-center">Carregando...</div>
          ) : (
            <DataTable
              className="h-full min-h-0"
              data={produtosProprios}
              columns={createProdutoColumns(openEdit, openDuplicate, setExcluindo)}
              searchable={true}
              searchPlaceholder="Buscar por nome, código, marca..."
              exportable={true}
              exportFileName="meus-produtos-catalogo"
              emptyMessage="Nenhum produto próprio cadastrado. Use a aba 'Catálogo Base da Plataforma' ou clique em 'Novo Produto'."
            />
          )}
        </TabsContent>

        <TabsContent value="catalogo-base" className="flex-1 min-h-0 mt-3">
          <DataTable
            className="h-full min-h-0"
            data={produtosSistema}
            columns={createCatalogoBaseColumns(adotadosPorRefId, openFromTemplate)}
            searchable={true}
            searchPlaceholder="Buscar modelo padrão por nome ou princípio ativo..."
            exportable={false}
            emptyMessage="Nenhum produto padrão disponível"
          />
        </TabsContent>
      </Tabs>

      {/* Dialog Criar / Editar */}
      <Dialog open={dialog.open} onOpenChange={(o) => {
        setDialog({ open: o, produto: o ? dialog.produto : undefined });
        if (!o) formMethods.reset(emptyForm());
      }}>
        <DialogContent className="sm:max-w-3xl p-0 flex flex-col">
          <DialogHeader className="shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-sm bg-primary/10 flex items-center justify-center">
                <Package className="size-4 text-primary" />
              </div>
              <DialogTitle>{dialog.produto ? "Editar Produto" : "Novo Produto"}</DialogTitle>
            </div>
          </DialogHeader>

          <Form {...formMethods}>
            <form onSubmit={formMethods.handleSubmit((data) => save.mutate(data))}>
              <DialogBody className="space-y-4 overflow-y-auto max-h-[85vh] pb-3">

                {!dialog.produto && produtosSistema.length > 0 && (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-xs font-medium flex items-center gap-1.5">
                      <Copy className="size-3.5" /> Criar a partir de um produto padrão
                    </FormLabel>
                    <Select
                      value={watchedForm.produto_referencia_id ?? "none"}
                      onValueChange={aplicarProdutoReferencia}
                    >
                      <SelectTrigger className="h-8 rounded-sm text-xs">
                        <SelectValue placeholder="Começar do zero" />
                      </SelectTrigger>
                      <SelectContent className="rounded-sm">
                        <SelectItem value="none" className="text-xs">Começar do zero</SelectItem>
                        {produtosSistema.map((p) => (
                          <SelectItem key={p.id} value={p.id} className="text-xs">{p.nome}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}

                {/* Identificação */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <FormField
                      control={formMethods.control}
                      name="nome"
                      render={({ field }) => (
                        <FormItem className="space-y-1.5">
                          <FormLabel className="text-xs font-medium">Nome *</FormLabel>
                          <FormControl>
                            <Input {...field} className="h-8 rounded-sm text-xs" value={field.value ?? ""} placeholder="Ex: Semente de soja" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  </div>
                  <FormField
                    control={formMethods.control}
                    name="categoria_id"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Categoria</FormLabel>
                        <Select value={field.value ?? "none"} onValueChange={(v: string) => field.onChange(v === "none" ? undefined : v)}>
                          <FormControl>
                            <SelectTrigger className="h-8 rounded-sm text-xs">
                              <SelectValue placeholder={catDisplay || "Sem categoria"} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="rounded-sm">
                            <SelectItem value="none" className="text-xs">Sem categoria</SelectItem>
                            {categoriasHierarquia.map((c) => (
                              <SelectItem key={c.id} value={c.id} className="text-xs">
                                <span style={{ paddingLeft: c.depth * 14 }}>
                                  {c.depth > 0 ? "↳ " : ""}{c.nome}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  {!watchedForm.categoria_id || isCategoriaAgricola(watchedForm.categoria_id, categorias) ? (
                    <FormField
                      control={formMethods.control}
                      name="principio_ativo"
                      render={({ field }) => (
                        <FormItem className="space-y-1.5">
                          <FormLabel className="text-xs font-medium">Princípio Ativo</FormLabel>
                          <FormControl>
                            <Input {...field} maxLength={300} placeholder="Ex: Glifosato" className="h-8 rounded-sm text-xs" value={field.value ?? ""} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  ) : (
                    <FormField
                      control={formMethods.control}
                      name="referencia_fabricante"
                      render={({ field }) => (
                        <FormItem className="space-y-1.5">
                          <FormLabel className="text-xs font-medium">Referência do Fabr.</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder="Part number" className="h-8 rounded-sm text-xs" value={field.value ?? ""} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  )}
                </div>

                <FormField
                  control={formMethods.control}
                  name="descricao"
                  render={({ field }) => (
                    <FormItem className="space-y-1.5">
                      <FormLabel className="text-xs font-medium">Descrição</FormLabel>
                      <FormControl>
                        <Input {...field} value={field.value ?? ""} className="h-8 rounded-sm text-xs" placeholder="Descrição opcional do produto" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {/* Marca & Modelo */}
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide pt-2 border-t">Marca & Modelo</p>
                <div className="grid grid-cols-4 gap-3">
                  <FormField
                    control={formMethods.control}
                    name="marca_id"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Marca cadastrada</FormLabel>
                        <Select
                          value={field.value ?? "none"}
                          onValueChange={(v: string) => {
                            field.onChange(v === "none" ? undefined : v);
                            formMethods.setValue("modelo_id", undefined);
                          }}
                        >
                          <FormControl>
                            <SelectTrigger className="h-8 rounded-sm text-xs">
                              <SelectValue placeholder={marcaDisplay || "Selecionar marca…"} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="rounded-sm">
                            <SelectItem value="none" className="text-xs">— Nenhuma —</SelectItem>
                            {marcas.map((m) => <SelectItem key={m.id} value={m.id} className="text-xs">{m.nome}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="modelo_id"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Modelo</FormLabel>
                        <Select
                          value={field.value ?? "none"}
                          onValueChange={(v: string) => field.onChange(v === "none" ? undefined : v)}
                          disabled={!watchedForm.marca_id}
                        >
                          <FormControl>
                            <SelectTrigger className="h-8 rounded-sm text-xs">
                              <SelectValue placeholder={modeloDisplay || (watchedForm.marca_id ? "Selecionar modelo…" : "Selecione a marca")} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="rounded-sm">
                            <SelectItem value="none" className="text-xs">— Nenhum —</SelectItem>
                            {modelosFiltrados.map((m) => <SelectItem key={m.id} value={m.id} className="text-xs">{m.nome}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="marca"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Marca (texto livre)</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="Se não cadastrada" className="h-8 rounded-sm text-xs" value={field.value ?? ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="fabricante"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Fabricante</FormLabel>
                        <FormControl>
                          <Input {...field} className="h-8 rounded-sm text-xs" value={field.value ?? ""} placeholder="Ex: Bayer" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                </div>

                {/* Logística & Códigos */}
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide pt-2 border-t">Logística & Códigos</p>
                <div className="grid grid-cols-5 gap-3">
                  <FormField
                    control={formMethods.control}
                    name="unidade_medida"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Unidade Estoque</FormLabel>
                        <Select value={field.value ?? "UN"} onValueChange={field.onChange} disabled={!!dialog.produto}>
                          <FormControl>
                            <SelectTrigger className="h-8 rounded-sm text-xs">
                              <SelectValue placeholder={UNIDADES.find(u => u.value === (field.value ?? "UN"))?.label || "Selecione..."} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="rounded-sm">
                            {UNIDADES.map((u) => <SelectItem key={u.value} value={u.value} className="text-xs">{u.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="qtd_conteudo"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Cont. / Emb.</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={0}
                            step={0.001}
                            placeholder="ex: 3"
                            className="h-8 rounded-sm text-xs"
                            value={field.value ?? ""}
                            onChange={(e) => field.onChange(e.target.value ? parseFloat(e.target.value) : undefined)}
                            disabled={!!dialog.produto}
                          />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="unidade_conteudo"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Unid. Conteúdo</FormLabel>
                        <Select value={field.value ?? "none"} onValueChange={(v: string) => field.onChange(v === "none" ? undefined : v)} disabled={!!dialog.produto}>
                          <FormControl>
                            <SelectTrigger className="h-8 rounded-sm text-xs">
                              <SelectValue placeholder={field.value ? UNIDADES.find(u => u.value === field.value)?.label || "—" : "—"} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="rounded-sm">
                            <SelectItem value="none" className="text-xs">—</SelectItem>
                            {UNIDADES.map((u) => <SelectItem key={u.value} value={u.value} className="text-xs">{u.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="codigo_interno"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">SKU</FormLabel>
                        <FormControl>
                          <Input {...field} className="h-8 rounded-sm text-xs" value={field.value ?? ""} disabled={!!dialog.produto} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                  <FormField
                    control={formMethods.control}
                    name="preco_medio"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Preço Médio (R$)</FormLabel>
                        <FormControl>
                          <Input
                            className="h-8 rounded-sm text-xs"
                            type="number"
                            min={0}
                            step="any"
                            value={field.value ?? 0}
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                </div>
                {watchedForm.qtd_conteudo && watchedForm.unidade_conteudo && (
                  <p className="text-[10px] text-muted-foreground italic -mt-2">
                    Conversão: 1 {watchedForm.unidade_medida} = {watchedForm.qtd_conteudo} {watchedForm.unidade_conteudo}
                  </p>
                )}

                <FormField
                  control={formMethods.control}
                  name="passa_pela_balanca"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0 rounded-sm border p-2.5">
                      <FormControl>
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded-sm border"
                          checked={Boolean(field.value)}
                          onChange={(e) => field.onChange(e.target.checked)}
                        />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                      </FormControl>
                      <div className="space-y-0.5 leading-none">
                        <FormLabel className="text-xs font-medium cursor-pointer">
                          Passa pela balança (Pondaxis)
                        </FormLabel>
                        <p className="text-[11px] text-muted-foreground">
                          Habilita este produto para sincronização com o Pondaxis, vínculo de grupos de captura e pesagem obrigatória em compras.
                        </p>
                      </div>
                    </FormItem>
                  )}
                />
                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

              </DialogBody>

              <DialogFooter className="shrink-0">
                <div className="flex items-center gap-4 mr-auto px-4">
                  <FormField
                    control={formMethods.control}
                    name="ativo"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2 space-y-0">
                        <FormControl>
                          <Switch
                            id="produto-ativo"
                            checked={field.value ?? true}
                            onCheckedChange={field.onChange}
                          />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                        </FormControl>
                        <FormLabel
                          htmlFor="produto-ativo"
                          className="text-[11px] font-medium text-muted-foreground uppercase"
                        >
                          Ativo
                        </FormLabel>
                      </FormItem>
                    )}
                  />


                {watchedForm.passa_pela_balanca && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-sm border bg-muted/20 p-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Sujeito de pesagem padrão</span>
                      <Select
                        value={pesagemCfg.subject_type_padrao ?? "PADRAO"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            subject_type_padrao: v === "PADRAO" ? null : (v as SubjectTypePesagem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PADRAO" className="text-xs">Produto / Estoque (padrão)</SelectItem>
                          <SelectItem value="VEICULO" className="text-xs">Veículo (Rodoviária)</SelectItem>
                          <SelectItem value="PRODUTO" className="text-xs">Produto (Estoque)</SelectItem>
                          <SelectItem value="VOLUME" className="text-xs">Volume / Sacaria</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Entrada</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_entrada ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_entrada: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.ENTRADA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem na Saída</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_saida ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_saida: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.SAIDA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium">Pesagem Interna</span>
                      <Select
                        value={pesagemCfg.tipo_pesagem_interna ?? "UNICA_DEFAULT"}
                        onValueChange={(v) =>
                          setPesagemCfg((prev) => ({
                            ...prev,
                            tipo_pesagem_interna: v === "UNICA_DEFAULT" ? null : (v as TipoPesagemOrdem),
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs rounded-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNICA_DEFAULT" className="text-xs">Pesagem única (padrão)</SelectItem>
                          {TIPOS_PESAGEM_POR_DIRECAO.INTERNA.map((t) => (
                            <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                </div>
                <Button type="button" variant="outline" size="sm" className="rounded-sm" onClick={() => setDialog({ open: false })}>
                  <XCircle className="size-3.5 mr-1.5" />
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  className="rounded-sm border-primary/50 text-primary hover:bg-primary/5"
                  disabled={!watchedForm.nome || save.isPending}
                >
                  <Save className="size-3.5 mr-1.5" />
                  {save.isPending ? "Salvando…" : "Salvar Produto"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!excluindo} onOpenChange={(o) => !o && setExcluindo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
            <AlertDialogDescription>
              {excluindo && (
                <>
                  Tem certeza que deseja excluir <strong>{excluindo.nome}</strong>? Se o produto já
                  tiver sido usado em alguma solicitação, pedido, estoque ou operação, ele será apenas
                  desativado em vez de excluído, para preservar o histórico.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remover.isPending}
              onClick={() => excluindo && remover.mutate(excluindo.id)}
            >
              {remover.isPending ? "Excluindo…" : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
