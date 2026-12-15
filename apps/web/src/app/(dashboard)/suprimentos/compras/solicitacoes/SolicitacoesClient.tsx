"use client";

import { useState, useRef, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useForm, useFieldArray } from "react-hook-form";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  ClipboardList, Search, Filter, MoreHorizontal,
  CheckCircle2, XCircle, Clock, AlertCircle,
  Package, Warehouse, Calendar, DollarSign, Plus, FileText, Save,
  Trash2, Lock, Edit
} from "lucide-react";

import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { 
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, 
  DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator 
} from "@/components/ui/dropdown-menu";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter 
} from "@/components/ui/sheet";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger, DialogBody 
} from "@/components/ui/dialog";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CotacaoSolicitacaoDialog } from "@/components/compras/CotacaoSolicitacaoDialog";
import { CotacaoMultiItemDialog } from "@/components/compras/CotacaoMultiItemDialog";
import { CotacaoSolicitacaoList } from "@/components/compras/CotacaoSolicitacaoList";

interface SolicitacaoItem {
  id: string;
  produto_id: string;
  produto_nome?: string | null;
  deposito_id: string;
  deposito_nome?: string | null;
  quantidade_solicitada: number;
  unidade: string;
  quantidade_alocada: number;
  status_atendimento: "PENDENTE" | "PARCIAL" | "ATENDIDO";
  valor_ultima_compra?: number | null;
  data_ultima_compra?: string | null;
}

interface Solicitacao {
  id: string;
  numero?: string | null;
  solicitante_id?: string | null;
  solicitante_nome?: string | null;
  itens: SolicitacaoItem[];
  // Atalho legado — espelha o primeiro item.
  item_id: string;
  produto_nome: string;
  deposito_id: string;
  deposito_nome: string;
  quantidade_solicitada: number;
  unidade: string;
  origem_tipo: string;
  origem_id?: string | null;
  origem_descricao?: string | null;
  status:
    | "ABERTA"
    | "EM_ANALISE"
    | "APROVADA"
    | "EM_COTACAO"
    | "PEDIDO_EMITIDO"
    | "PARCIALMENTE_ATENDIDA"
    | "ATENDIDA"
    | "ENCERRADA"
    | "CANCELADA"
    | "RECUSADA";
  motivo_recusa?: string | null;
  created_at: string;
}

const atendimentoConfig = {
  PENDENTE: { label: "Pendente", color: "bg-slate-100 text-slate-600 border-slate-200" },
  PARCIAL: { label: "Parcial", color: "bg-amber-100 text-amber-700 border-amber-200" },
  ATENDIDO: { label: "Atendido", color: "bg-emerald-100 text-emerald-700 border-emerald-200" },
};

interface ProdutoItem {
  id: string;
  nome: string;
  unidade_medida?: string;
}

interface DepositoItem {
  id: string;
  nome: string;
}

interface NovaSolicitacaoItemInput {
  produto_id: string;
  deposito_id: string;
  quantidade_solicitada: string;
  unidade: string;
}

interface NovaSolicitacaoInput {
  itens: NovaSolicitacaoItemInput[];
  origem_tipo: string;
  origem_id: string;
}

interface NovaSolicitacaoPayload {
  itens: {
    produto_id: string;
    deposito_id: string;
    quantidade_solicitada: number;
    unidade: string;
  }[];
  origem_tipo: string;
  origem_id?: string | null;
}

interface SafraOpcao { id: string; ano_safra: string; cultura?: string | null; status: string }
const TIPOS_ORIGEM_COM_UUID = new Set(["ORDEM_SERVICO", "EQUIPAMENTO", "ESTRUTURA", "BENFEITORIA"]);

const ORIGEM_TIPO_LABELS: Record<string, string> = {
  MANUAL: "Solicitação Manual",
  ADMINISTRATIVO: "Administrativo / Escritório",
  TREINAMENTO: "Treinamento",
  PECUARIA: "Pecuária",
  AGRICULTURA: "Agricultura",
  COMERCIAL: "Comercial (Compra para Revenda)",
  REPOSICAO_ESTOQUE: "Reposição de Estoque",
  SAFRA: "Safra",
  ORDEM_SERVICO: "Ordem de Serviço",
  PLANO_OPERACIONAL: "Plano Operacional",
  PLANO_OPERACIONAL_INSUMO: "Insumo de Planejamento",
  EQUIPAMENTO: "Equipamento / Veículo",
  ESTRUTURA: "Estrutura da Fazenda",
  BENFEITORIA: "Benfeitoria",
};

const statusConfig = {
  ABERTA: { label: "Aberta", color: "bg-blue-100 text-blue-700 border-blue-200", icon: Clock },
  EM_ANALISE: { label: "Em Análise", color: "bg-amber-100 text-amber-700 border-amber-200", icon: Search },
  APROVADA: { label: "Aprovada", color: "bg-emerald-100 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  EM_COTACAO: { label: "Em Cotação", color: "bg-indigo-100 text-indigo-700 border-indigo-200", icon: DollarSign },
  PEDIDO_EMITIDO: { label: "Pedido Emitido", color: "bg-violet-100 text-violet-700 border-violet-200", icon: FileText },
  PARCIALMENTE_ATENDIDA: { label: "Parcialmente Atendida", color: "bg-orange-100 text-orange-700 border-orange-200", icon: Package },
  ATENDIDA: { label: "Atendida", color: "bg-emerald-200 text-emerald-800 border-emerald-300", icon: CheckCircle2 },
  ENCERRADA: { label: "Encerrada", color: "bg-slate-200 text-slate-700 border-slate-300", icon: Lock },
  CANCELADA: { label: "Cancelada", color: "bg-red-100 text-red-700 border-red-200", icon: XCircle },
  RECUSADA: { label: "Recusada", color: "bg-red-100 text-red-700 border-red-200", icon: XCircle },
};

const formatQuantidadePtBR = (value: number) =>
  value.toLocaleString("pt-BR", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });

function ProdutoCombobox({ value, onChange, produtos, disabled }: {
  value: string;
  onChange: (val: string) => void;
  produtos: ProdutoItem[];
  disabled?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickFora(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAberto(false);
      }
    }
    document.addEventListener("mousedown", handleClickFora);
    return () => document.removeEventListener("mousedown", handleClickFora);
  }, []);

  const selecionado = produtos.find(p => p.id === value);
  const filtrados = produtos.filter(p => p.nome.toLowerCase().includes(termo.toLowerCase()));

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
        <Input
          disabled={disabled}
          placeholder="Buscar produto..."
          className="h-8 rounded-sm text-xs pl-7"
          value={aberto ? termo : (selecionado?.nome ?? "")}
          onFocus={() => { setAberto(true); setTermo(""); }}
          onChange={e => setTermo(e.target.value)}
        />
      </div>
      {aberto && (
        <div className="absolute z-50 mt-1 w-full rounded-sm border bg-popover shadow-md">
          <ScrollArea className="max-h-48">
            {filtrados.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">Nenhum produto encontrado.</p>
            ) : (
              filtrados.map(p => (
                <button
                  key={p.id}
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-accent"
                  onClick={() => { onChange(p.id); setAberto(false); }}
                >
                  <Package className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">{p.nome}</span>
                  {p.unidade_medida && (
                    <span className="ml-auto text-muted-foreground shrink-0 text-[10px]">{p.unidade_medida}</span>
                  )}
                </button>
              ))
            )}
          </ScrollArea>
        </div>
      )}
    </div>
  );
}

export function SolicitacoesClient({ initialData }: { initialData: Solicitacao[] }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const origemTipoParam = searchParams.get("origem_tipo")?.toUpperCase() || null;
  const origemIdParam = searchParams.get("origem_id") || null;
  const abrirNovoParam = searchParams.get("novo") === "1";

  const [filterStatus, setFilterStatus] = useState<string | null>(null);
  const [cotacaoDialogOpen, setCotacaoDialogOpen] = useState(false);
  const [selectedSolicitacao, setSelectedSolicitacao] = useState<Solicitacao | null>(null);
  
  // Sheet State
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedSolicitacaoForSheet, setSelectedSolicitacaoForSheet] = useState<Solicitacao | null>(null);

  // Dialog State
  const [createDialogOpen, setCreateDialogOpen] = useState(abrirNovoParam);

  // Encerrar solicitação (ação exclusiva do solicitante)
  const [encerrarAlvo, setEncerrarAlvo] = useState<Solicitacao | null>(null);

  // Confirmação explícita para alterações de status
  const [statusConfirm, setStatusConfirm] = useState<{
    open: boolean;
    solicitacao: Solicitacao | null;
    novoStatus: "EM_ANALISE" | "APROVADA" | "RECUSADA" | "CANCELADA" | null;
    motivo: string;
  }>({ open: false, solicitacao: null, novoStatus: null, motivo: "" });

  // Adicionar item a uma solicitação já existente
  const [addItemDialogOpen, setAddItemDialogOpen] = useState(false);

  // Editar item
  const [editItem, setEditItem] = useState<{ id: string, produto_nome: string, quantidade: number, unidade: string } | null>(null);
  const [editQuantidade, setEditQuantidade] = useState<string>("");

  const queryClient = useQueryClient();

  // Queries
  const { data: solicitacoes = initialData, isLoading } = useQuery<Solicitacao[]>({
    queryKey: ["compras-solicitacoes", filterStatus, origemTipoParam, origemIdParam],
    queryFn: () => {
      const params = new URLSearchParams();
      if (filterStatus) params.append("status", filterStatus);
      if (origemTipoParam) params.append("origem_tipo", origemTipoParam);
      if (origemIdParam) params.append("origem_id", origemIdParam);
      return apiFetch(`/compras/solicitacoes?${params.toString()}`);
    },
    initialData: filterStatus === null ? initialData : undefined,
  });

  const { data: produtos = [] } = useQuery<ProdutoItem[]>({
    queryKey: ["cadastros-produtos", "compras"],
    queryFn: () => apiFetch("/cadastros/produtos?ativo=true"),
    enabled: createDialogOpen || addItemDialogOpen,
  });

  const { data: depositos = [] } = useQuery<DepositoItem[]>({
    queryKey: ["estoque-depositos"],
    queryFn: () => apiFetch("/estoque/depositos"),
    enabled: createDialogOpen || addItemDialogOpen,
  });

  const { data: safras = [], isLoading: carregandoSafras } = useQuery<SafraOpcao[]>({
    queryKey: ["safras-compras-solicitacao"],
    queryFn: () => apiFetch("/safras/"),
    enabled: createDialogOpen,
  });

  // Mutations
  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status, motivo_recusa }: { id: string; status: string; motivo_recusa?: string }) =>
      apiFetch(`/compras/solicitacoes/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status, ...(motivo_recusa ? { motivo_recusa } : {}) }),
      }),
    onSuccess: (updated: Solicitacao, variables) => {
      queryClient.invalidateQueries({ queryKey: ["compras-solicitacoes"] });
      toast.success("Situação da solicitação atualizada!");
      setStatusConfirm({ open: false, solicitacao: null, novoStatus: null, motivo: "" });

      if (selectedSolicitacaoForSheet && selectedSolicitacaoForSheet.id === variables.id) {
        setSelectedSolicitacaoForSheet(updated);
      }
    },
    onError: (err: Error) => toast.error(err.message || "Falha ao atualizar situação."),
  });

  const abrirConfirmacaoStatus = (
    solicitacao: Solicitacao,
    novoStatus: "EM_ANALISE" | "APROVADA" | "RECUSADA" | "CANCELADA",
  ) => {
    setStatusConfirm({ open: true, solicitacao, novoStatus, motivo: "" });
  };

  const createSolicitacaoMutation = useMutation({
    mutationFn: (data: NovaSolicitacaoPayload) =>
      apiFetch("/compras/solicitacoes", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["compras-solicitacoes"] });
      toast.success("Solicitação de compra criada com sucesso!");
      setCreateDialogOpen(false);
      form.reset({ itens: [{ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" }], origem_tipo: "MANUAL", origem_id: "" });
    },
    onError: () => toast.error("Falha ao criar solicitação."),
  });

  const addItemMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: NovaSolicitacaoPayload["itens"][number] }) =>
      apiFetch(`/compras/solicitacoes/${id}/itens`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: (updated: Solicitacao) => {
      queryClient.invalidateQueries({ queryKey: ["compras-solicitacoes"] });
      toast.success("Item adicionado à solicitação!");
      setAddItemDialogOpen(false);
      addItemForm.reset({ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" });
      setSelectedSolicitacaoForSheet(updated);
    },
    onError: () => toast.error("Falha ao adicionar item."),
  });

  const deleteItemMutation = useMutation({
    mutationFn: ({ id, itemId }: { id: string; itemId: string }) =>
      apiFetch(`/compras/solicitacoes/${id}/itens/${itemId}`, {
        method: "DELETE",
      }),
    onSuccess: (updated: Solicitacao) => {
      queryClient.invalidateQueries({ queryKey: ["compras-solicitacoes"] });
      toast.success("Item removido com sucesso!");
      setSelectedSolicitacaoForSheet(updated);
    },
    onError: () => toast.error("Falha ao remover item."),
  });

  const editItemMutation = useMutation({
    mutationFn: ({ id, itemId, quantidade_solicitada }: { id: string; itemId: string; quantidade_solicitada: number }) =>
      apiFetch(`/compras/solicitacoes/${id}/itens/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantidade_solicitada }),
      }),
    onSuccess: (updated: Solicitacao) => {
      queryClient.invalidateQueries({ queryKey: ["compras-solicitacoes"] });
      toast.success("Quantidade atualizada com sucesso!");
      setSelectedSolicitacaoForSheet(updated);
      setEditItem(null);
    },
    onError: () => toast.error("Falha ao atualizar quantidade."),
  });

  const addItemForm = useForm<NovaSolicitacaoItemInput>({
    defaultValues: { produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" },
  });

  const onAddItemProdutoChange = (prodId: string) => {
    addItemForm.setValue("produto_id", prodId);
    const selectedProd = produtos.find(p => p.id === prodId);
    if (selectedProd?.unidade_medida) {
      addItemForm.setValue("unidade", selectedProd.unidade_medida);
    }
  };

  const onAddItemSubmit = (data: NovaSolicitacaoItemInput) => {
    if (!selectedSolicitacaoForSheet) return;
    addItemMutation.mutate({
      id: selectedSolicitacaoForSheet.id,
      data: {
        produto_id: data.produto_id,
        deposito_id: data.deposito_id,
        quantidade_solicitada: parseFloat(data.quantidade_solicitada),
        unidade: data.unidade,
      },
    });
  };

  const encerrarMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/compras/solicitacoes/${id}/encerrar`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["compras-solicitacoes"] });
      toast.success("Solicitação encerrada.");
      setEncerrarAlvo(null);
      setSheetOpen(false);
    },
    onError: (err: any) => toast.error(err?.message || "Apenas quem criou a solicitação pode encerrá-la."),
  });

  // Form setup — lista dinâmica de itens (produto + depósito + quantidade)
  const form = useForm<NovaSolicitacaoInput>({
    defaultValues: {
      itens: [{ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" }],
      origem_tipo: origemTipoParam || "MANUAL",
      origem_id: origemIdParam || "",
    }
  });
  const { fields: itemFields, append: appendItem, remove: removeItem } = useFieldArray({
    control: form.control,
    name: "itens",
  });

  const onProdutoChange = (index: number, prodId: string) => {
    form.setValue(`itens.${index}.produto_id`, prodId);
    const selectedProd = produtos.find(p => p.id === prodId);
    if (selectedProd?.unidade_medida) {
      form.setValue(`itens.${index}.unidade`, selectedProd.unidade_medida);
    }
  };

  const handleAddCotacaoForSolicitacao = (solicitacao: Solicitacao) => {
    if (solicitacao.status === "CANCELADA") {
      toast.warning("Não é possível adicionar cotação em uma solicitação cancelada.");
      return;
    }
    if (solicitacao.status === "ENCERRADA") {
      toast.warning("Não é possível adicionar cotação em uma solicitação encerrada.");
      return;
    }
    if (solicitacao.status !== "APROVADA" && solicitacao.status !== "EM_COTACAO") {
      toast.warning("Aprove a solicitação antes de registrar uma cotação.");
      return;
    }

    setSelectedSolicitacao(solicitacao);
    setSheetOpen(false);
    setCotacaoDialogOpen(true);
  };

  const handleIniciarAnalise = (solicitacao: Solicitacao) => {
    if (solicitacao.status === "EM_ANALISE") {
      toast.info("Esta solicitação já está em análise.");
      return;
    }

    if (solicitacao.status === "APROVADA") {
      toast.warning("Solicitações aprovadas não podem voltar para análise.");
      return;
    }

    if (solicitacao.status === "CANCELADA") {
      toast.warning("Solicitações canceladas não podem entrar em análise.");
      return;
    }

    updateStatusMutation.mutate({ id: solicitacao.id, status: "EM_ANALISE" });
  };

  const onSubmit = (data: NovaSolicitacaoInput) => {
    const origemTipo = data.origem_tipo || "MANUAL";
    const origemId = data.origem_id.trim();
    if (origemTipo === "SAFRA" && !origemId) {
      form.setError("origem_id", { message: "Selecione a safra de origem." });
      return;
    }
    if (TIPOS_ORIGEM_COM_UUID.has(origemTipo) && (!origemId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(origemId))) {
      form.setError("origem_id", { message: "Informe um UUID válido para o processo de origem." });
      return;
    }
    createSolicitacaoMutation.mutate({
      itens: data.itens.map((item) => ({
        produto_id: item.produto_id,
        deposito_id: item.deposito_id,
        quantidade_solicitada: parseFloat(item.quantidade_solicitada),
        unidade: item.unidade,
      })),
      origem_tipo: origemTipo,
      origem_id: origemId || null,
    });
  };

  // DataTable column definitions
  const columns: ColumnDef<Solicitacao>[] = [
    {
      id: "produto_nome",
      header: "Solicitação / Itens",
      accessorKey: "produto_nome",
      sortable: true,
      cell: (_value, row) => (
        <div className="flex items-center gap-2">
          <div className="size-8 rounded-sm bg-muted flex items-center justify-center shrink-0">
            <Package className="size-4 text-muted-foreground" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {row.numero && (
                <span className="font-mono text-[10px] font-bold text-muted-foreground">{row.numero}</span>
              )}
            </div>
            {row.itens.length > 1 ? (
              <div className="space-y-0.5 mt-0.5">
                {row.itens.map((i) => (
                  <div key={i.id} className="font-mono text-[10px] text-muted-foreground truncate">
                    {i.produto_nome}
                  </div>
                ))}
              </div>
            ) : (
              <span className="font-semibold block text-xs truncate">
                {row.itens[0]?.produto_nome || row.produto_nome}
              </span>
            )}
            <span className="text-[9px] text-muted-foreground uppercase font-bold flex items-center gap-1 mt-0.5">
              <Warehouse className="size-2.5" />
              {row.itens.length > 1 ? `${row.itens.length} itens` : row.deposito_nome}
            </span>
          </div>
        </div>
      )
    },
    {
      id: "origem_descricao",
      header: "Origem",
      accessorFn: (row) => row.origem_descricao || ORIGEM_TIPO_LABELS[row.origem_tipo] || row.origem_tipo,
      sortable: true,
      cell: (_value, row) => (
        <div className="min-w-0 max-w-44 text-xs">
          <span className="block truncate font-medium">{ORIGEM_TIPO_LABELS[row.origem_tipo] || row.origem_tipo}</span>
          {row.origem_descricao && row.origem_descricao !== (ORIGEM_TIPO_LABELS[row.origem_tipo] || row.origem_tipo) && (
            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
              {row.origem_descricao}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "quantidade_solicitada",
      header: "Quantidade",
      accessorKey: "quantidade_solicitada",
      sortable: true,
      cell: (value, row) =>
        row.itens.length > 1 ? (
          <div className="space-y-0.5">
            {row.itens.map((i) => (
              <div key={i.id} className="font-mono text-[10px] text-muted-foreground">
                {i.quantidade_solicitada.toFixed(1)} {i.unidade}
              </div>
            ))}
          </div>
        ) : (
          <div className="font-mono font-semibold text-xs">
            {Number(value).toFixed(1)} <span className="text-muted-foreground text-[10px]">{row.unidade}</span>
          </div>
        )
    },
    {
      id: "solicitante_nome",
      header: "Solicitante",
      accessorKey: "solicitante_nome",
      sortable: true,
      cell: (value) => (
        <span className="block max-w-36 truncate text-xs font-medium">{value || "—"}</span>
      )
    },
    {
      id: "created_at",
      header: "Data",
      accessorKey: "created_at",
      sortable: true,
      cell: (value) => (
        <span className="whitespace-nowrap text-[11px] text-muted-foreground font-mono">
          {format(new Date(value), "dd/MM/yyyy HH:mm")}
        </span>
      )
    },
    {
      id: "status",
      header: "Status",
      accessorKey: "status",
      sortable: true,
      cell: (value) => {
        const config = statusConfig[value as keyof typeof statusConfig] || { label: value, color: "", icon: Clock };
        const Icon = config.icon;
        return (
          <Badge variant="outline" className={cn("text-[9px] font-bold uppercase rounded-sm border py-0 px-1.5 h-5 flex items-center w-fit gap-1", config.color)}>
            <Icon className="size-2.5" />
            {config.label}
          </Badge>
        );
      }
    },
    {
      id: "acoes",
      header: "",
      sortable: false,
      filterable: false,
      exportable: false,
      isActionColumn: true,
      cell: (_, row) => (
        <div className="flex items-center gap-0 justify-end">
          <Button
            size="icon"
            variant="ghost"
            className="size-7 text-primary hover:bg-primary/10 hover:text-primary rounded-sm"
            title="Ver Detalhes"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedSolicitacaoForSheet(row);
              setSheetOpen(true);
            }}
          >
            <Edit className="size-3.5" />
          </Button>

          {row.status === "ABERTA" && (
            <Button
              size="icon"
              variant="ghost"
              className="size-7 text-amber-600 hover:text-amber-700 hover:bg-amber-100 rounded-sm"
              title="Iniciar Análise"
              onClick={(e) => {
                e.stopPropagation();
                abrirConfirmacaoStatus(row, "EM_ANALISE");
              }}
            >
              <Search className="size-3.5" />
            </Button>
          )}

          {(row.status === "ABERTA" || row.status === "EM_ANALISE") && (
            <>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-100 rounded-sm"
                title="Aprovar Solicitação"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirConfirmacaoStatus(row, "APROVADA");
                }}
              >
                <CheckCircle2 className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-orange-600 hover:text-orange-700 hover:bg-orange-100 rounded-sm"
                title="Recusar Solicitação"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirConfirmacaoStatus(row, "RECUSADA");
                }}
              >
                <AlertCircle className="size-3.5" />
              </Button>
            </>
          )}

          {(row.status === "APROVADA" || row.status === "EM_COTACAO") && (
            <Button
              size="icon"
              variant="ghost"
              className="size-7 text-primary hover:text-primary hover:bg-primary/10 rounded-sm"
              title="Adicionar Cotação"
              onClick={(e) => {
                e.stopPropagation();
                handleAddCotacaoForSolicitacao(row);
              }}
            >
              <DollarSign className="size-3.5" />
            </Button>
          )}

          {["ABERTA", "EM_ANALISE", "APROVADA", "EM_COTACAO", "PEDIDO_EMITIDO"].includes(row.status) && (
            <Button
              size="icon"
              variant="ghost"
              className="size-7 text-destructive hover:text-destructive hover:bg-destructive/10 rounded-sm"
              title="Cancelar Solicitação"
              onClick={(e) => {
                e.stopPropagation();
                abrirConfirmacaoStatus(row, "CANCELADA");
              }}
            >
              <XCircle className="size-3.5" />
            </Button>
          )}
        </div>
      )
    }
  ];

  return (
    <div className="flex-1 p-6 space-y-6 max-w-6xl w-full">
      <PageHeader
        title="Solicitações de Compra"
        description="Gerencie as solicitações internas e reposições automáticas de estoque."
        icon={<ClipboardList className="text-primary" size={22} />}
        breadcrumbs={[
          { label: "Suprimentos", href: "/suprimentos" },
          { label: "Compras", href: "/suprimentos/compras" },
          { label: "Solicitações" }
        ]}
        actions={
          <div className="flex items-center gap-2.5">
            {origemTipoParam && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.replace("/suprimentos/compras/solicitacoes")}
                title="Remover filtro de origem"
              >
                Origem: {ORIGEM_TIPO_LABELS[origemTipoParam] || origemTipoParam}
                <XCircle className="ml-1.5 size-3.5 text-muted-foreground" />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Filter data-icon="inline-start" className="size-3.5 text-primary" />
                  {filterStatus ? statusConfig[filterStatus as keyof typeof statusConfig].label : "Todos os Status"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 rounded-sm">
                <DropdownMenuItem className="text-xs" onClick={() => setFilterStatus(null)}>Todos os Status</DropdownMenuItem>
                <DropdownMenuSeparator />
                {Object.entries(statusConfig).map(([key, config]) => (
                  <DropdownMenuItem key={key} className="text-xs" onClick={() => setFilterStatus(key)}>
                    <config.icon data-icon="inline-start" className="size-3.5 text-primary" />
                    {config.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Dialog open={createDialogOpen} onOpenChange={(open) => {
              setCreateDialogOpen(open);
              if (!open) {
                form.reset({ itens: [{ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" }], origem_tipo: origemTipoParam || "MANUAL", origem_id: origemIdParam || "" });
              }
            }}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Plus data-icon="inline-start" className="size-4" />
                  Nova Solicitação
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[720px] rounded-sm p-0">
                <DialogHeader className="border-b px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-sm bg-primary/10 text-primary">
                      <ClipboardList className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <DialogTitle>Criar Solicitação de Compra</DialogTitle>
                      <DialogDescription className="truncate text-xs leading-tight">
                        Informe os itens e a origem ou processo que gerou a solicitação.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
                    <DialogBody className="grid min-h-0 flex-1 gap-3 overflow-y-auto px-4 py-2.5">
                      <div className="grid gap-3 rounded-sm border bg-muted/10 p-3 sm:grid-cols-2">
                        <FormField
                          control={form.control}
                          name="origem_tipo"
                          render={({ field }) => (
                            <FormItem className="space-y-1.5">
                              <FormLabel className="text-xs font-medium">Origem da solicitação</FormLabel>
                              <Select value={field.value || "MANUAL"} onValueChange={(value) => { field.onChange(value); form.setValue("origem_id", ""); }}>
                                <FormControl><SelectTrigger className="h-8 rounded-sm text-xs"><SelectValue /></SelectTrigger></FormControl>
                                <SelectContent className="rounded-sm">
                                  <SelectItem value="MANUAL" className="text-xs">Solicitação Manual</SelectItem>
                                  <SelectItem value="ADMINISTRATIVO" className="text-xs">Administrativo / Escritório</SelectItem>
                                  <SelectItem value="TREINAMENTO" className="text-xs">Treinamento</SelectItem>
                                  <SelectItem value="PECUARIA" className="text-xs">Pecuária</SelectItem>
                                  <SelectItem value="AGRICULTURA" className="text-xs">Agricultura</SelectItem>
                                  <SelectItem value="COMERCIAL" className="text-xs">Comercial (Compra para Revenda)</SelectItem>
                                  <SelectItem value="ORDEM_SERVICO" className="text-xs">Ordem de serviço</SelectItem>
                                  <SelectItem value="EQUIPAMENTO" className="text-xs">Equipamento / Veículo</SelectItem>
                                  <SelectItem value="ESTRUTURA" className="text-xs">Estrutura da fazenda</SelectItem>
                                  <SelectItem value="BENFEITORIA" className="text-xs">Benfeitoria</SelectItem>
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        {form.watch("origem_tipo") === "AGRICULTURA" || form.watch("origem_tipo") === "SAFRA" ? (
                          <FormField
                            control={form.control}
                            name="origem_id"
                            render={({ field }) => (
                              <FormItem className="space-y-1.5">
                                <FormLabel className="text-xs font-medium">Safra</FormLabel>
                                <Select value={field.value || "none"} onValueChange={(value) => field.onChange(value === "none" ? "" : value)}>
                                  <FormControl><SelectTrigger className="h-8 rounded-sm text-xs"><SelectValue placeholder={carregandoSafras ? "Carregando safras..." : "Selecione a safra"} /></SelectTrigger></FormControl>
                                  <SelectContent className="rounded-sm">
                                    <SelectItem value="none" className="text-xs">Selecione a safra</SelectItem>
                                    {safras.map((safra) => <SelectItem key={safra.id} value={safra.id} className="text-xs">{safra.ano_safra}{safra.cultura ? ` · ${safra.cultura}` : ""}</SelectItem>)}
                                  </SelectContent>
                                </Select>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        ) : (
                          <FormField
                            control={form.control}
                            name="origem_id"
                            render={({ field }) => (
                              <FormItem className="space-y-1.5">
                                <FormLabel className="text-xs font-medium">Referência do processo</FormLabel>
                                <FormControl>
                                  <Input
                                    className="h-8 rounded-sm text-xs"
                                    placeholder={TIPOS_ORIGEM_COM_UUID.has(form.watch("origem_tipo")) ? "UUID do processo" : "Não requer referência"}
                                    disabled={!TIPOS_ORIGEM_COM_UUID.has(form.watch("origem_tipo"))}
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        )}
                      </div>
                      {itemFields.map((field, index) => (
                        <div key={field.id} className="grid gap-3 rounded-sm border border-dashed p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase text-muted-foreground">Item {index + 1}</span>
                            {itemFields.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-6 text-destructive hover:text-destructive"
                                aria-label="Remover item"
                                onClick={() => removeItem(index)}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>

                          <FormField
                            control={form.control}
                            name={`itens.${index}.produto_id`}
                            rules={{ required: "Selecione um produto" }}
                            render={({ field }) => (
                              <FormItem className="space-y-1.5">
                                <FormLabel className="text-xs font-medium">Produto / Item *</FormLabel>
                                <FormControl>
                                  <ProdutoCombobox 
                                    value={field.value || ""} 
                                    onChange={(val) => { field.onChange(val); onProdutoChange(index, val); }} 
                                    produtos={produtos} 
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name={`itens.${index}.deposito_id`}
                            rules={{ required: "Selecione um depósito" }}
                            render={({ field }) => (
                              <FormItem className="space-y-1.5">
                                <FormLabel className="text-xs font-medium">Depósito de Destino *</FormLabel>
                                <Select value={field.value || "none"} onValueChange={(val) => field.onChange(val === "none" ? "" : val)}>
                                  <FormControl>
                                    <SelectTrigger className="h-8 rounded-sm text-xs">
                                      <SelectValue placeholder="Selecione o depósito..." />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent className="rounded-sm">
                                    <SelectItem value="none" className="text-xs">Selecione o depósito...</SelectItem>
                                    {depositos.map(d => (
                                      <SelectItem key={d.id} value={d.id} className="text-xs">{d.nome}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <div className="grid grid-cols-2 gap-3">
                            <FormField
                              control={form.control}
                              name={`itens.${index}.quantidade_solicitada`}
                              rules={{ required: "Informe a quantidade", min: { value: 0.1, message: "Mínimo de 0.1" } }}
                              render={({ field }) => (
                                <FormItem className="space-y-1.5">
                                  <FormLabel className="text-xs font-medium">Quantidade *</FormLabel>
                                  <FormControl>
                                    <Input
                                      type="number"
                                      step="0.1"
                                      placeholder="0.0"
                                      className="h-8 text-xs rounded-sm"
                                      {...field}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`itens.${index}.unidade`}
                              rules={{ required: "Informe a unidade" }}
                              render={({ field }) => (
                                <FormItem className="space-y-1.5">
                                  <FormLabel className="text-xs font-medium">Unidade *</FormLabel>
                                  <FormControl>
                                    <Input
                                      type="text"
                                      placeholder="Ex: KG"
                                      className="h-8 text-xs rounded-sm uppercase font-mono disabled:opacity-75 disabled:bg-muted"
                                      disabled={true}
                                      {...field}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                        </div>
                      ))}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full border-dashed"
                        onClick={() => appendItem({ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" })}
                      >
                        <Plus data-icon="inline-start" className="size-3.5" />
                        Adicionar item
                      </Button>
                    </DialogBody>

                    <DialogFooter className="border-t px-4 py-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCreateDialogOpen(false)}
                      >
                        <XCircle data-icon="inline-start" className="size-3.5" />
                        Cancelar
                      </Button>
                      <Button
                        type="submit"
                        variant="default"
                        size="sm"
                        disabled={createSolicitacaoMutation.isPending}
                      >
                        <Save data-icon="inline-start" className="size-3.5" />
                        {createSolicitacaoMutation.isPending ? "Criando..." : "Criar Solicitação"}
                      </Button>
                    </DialogFooter>
                  </form>
                </Form>
              </DialogContent>
            </Dialog>
          </div>
        }
      />

      {/* Resumo rápido clicável por fase */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(["ABERTA", "EM_ANALISE", "APROVADA", "EM_COTACAO", "PEDIDO_EMITIDO"] as const).map((st) => {
          const cfg = statusConfig[st];
          const Icon = cfg.icon;
          const ativo = filterStatus === st;
          const count = solicitacoes.filter((s) => s.status === st).length;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(ativo ? null : st)}
              className={cn(
                "flex items-center justify-between rounded-sm border bg-card px-3 py-2.5 text-left transition-colors hover:bg-muted/40",
                ativo && "border-primary ring-1 ring-primary",
              )}
            >
              <div>
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">{cfg.label}</span>
                <span className="text-lg font-bold tabular-nums">{count}</span>
              </div>
              <Icon className="size-4 text-muted-foreground" />
            </button>
          );
        })}
      </div>

      <DataTable
        columns={columns}
        data={solicitacoes}
        isLoading={isLoading}
        searchPlaceholder="Buscar por produto ou depósito..."
        exportFileName="solicitacoes-compra"
        onRowClick={(row) => {
          setSelectedSolicitacaoForSheet(row);
          setSheetOpen(true);
        }}
      />

      {/* Details Slide panel */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="!w-[calc(100vw-24px)] !max-w-none sm:!max-w-none lg:!w-[65vw] 2xl:!w-[960px] flex flex-col gap-0 p-0 rounded-sm border-l">
          {selectedSolicitacaoForSheet && (
            <>
              <SheetHeader className="border-b px-4 pt-4 pb-3">
                <div className="flex items-start gap-3">
                  <div className="flex size-8 items-center justify-center rounded-sm bg-primary/10 text-primary">
                    <ClipboardList className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <SheetTitle className="text-base">
                        {selectedSolicitacaoForSheet.numero || selectedSolicitacaoForSheet.produto_nome}
                      </SheetTitle>
                      <Badge
                        variant="outline"
                        className={cn(
                          "h-4 rounded-sm border text-[9px] font-bold uppercase",
                          statusConfig[selectedSolicitacaoForSheet.status]?.color
                        )}
                      >
                        {statusConfig[selectedSolicitacaoForSheet.status]?.label}
                      </Badge>
                    </div>
                    <SheetDescription className="text-xs leading-tight">
                      {selectedSolicitacaoForSheet.solicitante_nome
                        ? `Solicitado por ${selectedSolicitacaoForSheet.solicitante_nome}`
                        : "Detalhes da solicitação de compra."}
                      <span className="mt-1 block font-semibold text-primary">
                        Origem: {selectedSolicitacaoForSheet.origem_descricao || ORIGEM_TIPO_LABELS[selectedSolicitacaoForSheet.origem_tipo] || selectedSolicitacaoForSheet.origem_tipo}
                      </span>
                    </SheetDescription>
                  </div>
                </div>
              </SheetHeader>

              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                <div className="space-y-4">
                  <div className="rounded-sm border">
                    <div className="flex items-center justify-between border-b bg-muted/20 px-3 py-2">
                      <span className="text-[10px] font-black uppercase text-muted-foreground">Itens da Solicitação</span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!["ABERTA", "EM_ANALISE"].includes(selectedSolicitacaoForSheet.status)}
                        onClick={() => setAddItemDialogOpen(true)}
                      >
                        <Plus data-icon="inline-start" className="size-3.5" />
                        Adicionar item
                      </Button>
                    </div>
                    <div className="divide-y">
                      {selectedSolicitacaoForSheet.itens.map((item) => (
                        <div key={item.id} className="flex items-center gap-3 px-3 py-2">
                          <div className="flex size-8 items-center justify-center rounded-sm bg-muted shrink-0">
                            <Package className="size-4 text-muted-foreground" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold">{item.produto_nome}</span>
                            <span className="flex items-center gap-1 text-[9px] font-bold uppercase text-muted-foreground">
                              <Warehouse className="size-2.5" /> {item.deposito_nome}
                            </span>
                          </div>
                          <div className="text-right font-mono text-xs font-semibold shrink-0">
                            {formatQuantidadePtBR(item.quantidade_alocada)} / {formatQuantidadePtBR(item.quantidade_solicitada)}
                            <span className="ml-1 text-[10px] text-muted-foreground">{item.unidade}</span>
                          </div>
                          <Badge variant="outline" className={cn("h-4 rounded-sm border text-[9px] font-bold uppercase shrink-0", atendimentoConfig[item.status_atendimento]?.color)}>
                            {atendimentoConfig[item.status_atendimento]?.label}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6 text-primary hover:bg-primary/10 shrink-0"
                            disabled={!["ABERTA", "EM_ANALISE"].includes(selectedSolicitacaoForSheet.status)}
                            onClick={() => {
                              setEditItem({
                                id: item.id,
                                produto_nome: item.produto_nome || "",
                                quantidade: item.quantidade_solicitada,
                                unidade: item.unidade,
                              });
                              setEditQuantidade(item.quantidade_solicitada.toString());
                            }}
                            title="Editar Quantidade"
                          >
                            <Edit className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6 text-destructive hover:bg-destructive/10 hover:text-destructive shrink-0"
                            disabled={!["ABERTA", "EM_ANALISE"].includes(selectedSolicitacaoForSheet.status)}
                            onClick={() => deleteItemMutation.mutate({ id: selectedSolicitacaoForSheet.id, itemId: item.id })}
                            title="Remover Item"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 rounded-sm border border-dashed bg-muted/20 p-4 text-xs">
                    <div>
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-muted-foreground">Tipo de Origem</span>
                      <span className="font-semibold">{ORIGEM_TIPO_LABELS[selectedSolicitacaoForSheet.origem_tipo] || selectedSolicitacaoForSheet.origem_tipo}</span>
                    </div>
                    <div>
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-muted-foreground">Detalhe da Origem</span>
                      <span className="flex items-center gap-1 font-bold uppercase">
                        <AlertCircle className="size-3.5 text-primary" /> {selectedSolicitacaoForSheet.origem_descricao || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-muted-foreground">Criado Em</span>
                      <span className="flex items-center gap-1 font-mono font-bold uppercase">
                        <Calendar className="size-3.5 text-muted-foreground" /> {format(new Date(selectedSolicitacaoForSheet.created_at), "dd/MM/yyyy HH:mm")}
                      </span>
                    </div>
                  </div>

                  {selectedSolicitacaoForSheet.status === "RECUSADA" && selectedSolicitacaoForSheet.motivo_recusa && (
                    <div className="rounded-sm border border-red-200 bg-red-50/70 p-3 text-xs text-red-800">
                      <span className="block font-bold uppercase text-[10px] mb-1">Motivo da Recusa</span>
                      {selectedSolicitacaoForSheet.motivo_recusa}
                    </div>
                  )}

                  <div className="rounded-sm border border-dashed bg-muted/10 p-3">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="block text-[10px] font-bold uppercase text-muted-foreground">Ações Disponíveis</span>
                    </div>
                    {["ATENDIDA", "ENCERRADA", "CANCELADA", "RECUSADA"].includes(selectedSolicitacaoForSheet.status) ? (
                      <p className="text-xs text-muted-foreground">
                        Esta solicitação está em situação final ({statusConfig[selectedSolicitacaoForSheet.status]?.label}) e não permite novas alterações.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedSolicitacaoForSheet.status === "ABERTA" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => abrirConfirmacaoStatus(selectedSolicitacaoForSheet, "EM_ANALISE")}
                            disabled={updateStatusMutation.isPending}
                          >
                            <Search data-icon="inline-start" className="size-3" />
                            Iniciar Análise
                          </Button>
                        )}
                        {(selectedSolicitacaoForSheet.status === "ABERTA" || selectedSolicitacaoForSheet.status === "EM_ANALISE") && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => abrirConfirmacaoStatus(selectedSolicitacaoForSheet, "APROVADA")}
                              disabled={updateStatusMutation.isPending}
                            >
                              <CheckCircle2 data-icon="inline-start" className="size-3 text-emerald-600" />
                              Aprovar Solicitação
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => abrirConfirmacaoStatus(selectedSolicitacaoForSheet, "RECUSADA")}
                              disabled={updateStatusMutation.isPending}
                            >
                              <AlertCircle data-icon="inline-start" className="size-3 text-orange-600" />
                              Recusar
                            </Button>
                          </>
                        )}
                        {(selectedSolicitacaoForSheet.status === "APROVADA" || selectedSolicitacaoForSheet.status === "EM_COTACAO") && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleAddCotacaoForSolicitacao(selectedSolicitacaoForSheet)}
                          >
                            <DollarSign data-icon="inline-start" className="size-3 text-primary" />
                            Adicionar Cotação
                          </Button>
                        )}
                        {["ABERTA", "EM_ANALISE", "APROVADA", "EM_COTACAO", "PEDIDO_EMITIDO"].includes(selectedSolicitacaoForSheet.status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => abrirConfirmacaoStatus(selectedSolicitacaoForSheet, "CANCELADA")}
                            disabled={updateStatusMutation.isPending}
                          >
                            <XCircle data-icon="inline-start" className="size-3 text-destructive" />
                            Cancelar Solicitação
                          </Button>
                        )}
                        {["ABERTA", "EM_ANALISE", "APROVADA", "EM_COTACAO", "PEDIDO_EMITIDO", "PARCIALMENTE_ATENDIDA"].includes(selectedSolicitacaoForSheet.status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEncerrarAlvo(selectedSolicitacaoForSheet)}
                          >
                            <Lock data-icon="inline-start" className="size-3" />
                            Encerrar
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {["APROVADA", "EM_COTACAO", "PEDIDO_EMITIDO", "PARCIALMENTE_ATENDIDA", "ATENDIDA"].includes(selectedSolicitacaoForSheet.status) && (
                    <div className="space-y-3 border-t border-dashed pt-4">
                      <h4 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-muted-foreground">
                        <FileText className="size-4 text-emerald-600" />
                        Cotações e Alocação por Fornecedor
                      </h4>
                      <div className="overflow-hidden rounded-sm border">
                        <CotacaoSolicitacaoList
                          solicitacaoId={selectedSolicitacaoForSheet.id}
                          itens={selectedSolicitacaoForSheet.itens}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <SheetFooter className="border-t px-4 py-3">
                <Button variant="outline" size="sm" onClick={() => setSheetOpen(false)}>
                  Fechar
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={statusConfirm.open}
        onOpenChange={(open) => !open && setStatusConfirm({ open: false, solicitacao: null, novoStatus: null, motivo: "" })}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {statusConfirm.novoStatus === "EM_ANALISE" && "Iniciar análise da solicitação?"}
              {statusConfirm.novoStatus === "APROVADA" && "Aprovar solicitação para cotação?"}
              {statusConfirm.novoStatus === "RECUSADA" && "Recusar solicitação de compra?"}
              {statusConfirm.novoStatus === "CANCELADA" && "Cancelar solicitação de compra?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {statusConfirm.novoStatus === "EM_ANALISE" &&
                `A solicitação ${statusConfirm.solicitacao?.numero || ""} passará para Em Análise.`}
              {statusConfirm.novoStatus === "APROVADA" &&
                `Após aprovada, os itens da solicitação ${statusConfirm.solicitacao?.numero || ""} ficam travados e ela fica liberada para cotação.`}
              {statusConfirm.novoStatus === "RECUSADA" &&
                `A solicitação ${statusConfirm.solicitacao?.numero || ""} será recusada e o processo solicitante será informado.`}
              {statusConfirm.novoStatus === "CANCELADA" &&
                `A solicitação ${statusConfirm.solicitacao?.numero || ""} será cancelada (junto com pedidos vinculados ainda não recebidos).`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {statusConfirm.novoStatus === "RECUSADA" && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Motivo da recusa (opcional)</Label>
              <Textarea
                rows={3}
                className="rounded-sm text-xs"
                placeholder="Ex.: Saldo já disponível no depósito para transferência, item incorreto..."
                value={statusConfirm.motivo}
                onChange={(e) => setStatusConfirm((prev) => ({ ...prev, motivo: e.target.value }))}
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={updateStatusMutation.isPending}
              onClick={() => {
                if (!statusConfirm.solicitacao || !statusConfirm.novoStatus) return;
                updateStatusMutation.mutate({
                  id: statusConfirm.solicitacao.id,
                  status: statusConfirm.novoStatus,
                  motivo_recusa: statusConfirm.novoStatus === "RECUSADA" ? statusConfirm.motivo : undefined,
                });
              }}
            >
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!encerrarAlvo} onOpenChange={(open) => !open && setEncerrarAlvo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Encerrar solicitação?</AlertDialogTitle>
            <AlertDialogDescription>
              Itens ainda pendentes ou parcialmente atendidos deixarão de ser buscados pelo setor de compras.
              Só quem criou a solicitação pode encerrá-la — use apenas se o atendimento parcial já resolve a sua necessidade.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={encerrarMutation.isPending}
              onClick={() => encerrarAlvo && encerrarMutation.mutate(encerrarAlvo.id)}
            >
              Encerrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={addItemDialogOpen} onOpenChange={(open) => {
        setAddItemDialogOpen(open);
        if (!open) addItemForm.reset({ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" });
      }}>
        <DialogContent className="sm:max-w-[480px] rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-2.5">
            <div className="flex items-center gap-3">
              <div className="flex size-8 items-center justify-center rounded-sm bg-primary/10 text-primary">
                <Plus className="size-4" />
              </div>
              <div className="min-w-0">
                <DialogTitle>Adicionar Item</DialogTitle>
                <DialogDescription className="truncate text-xs leading-tight">
                  Inclui um novo produto nesta solicitação{selectedSolicitacaoForSheet?.numero ? ` (${selectedSolicitacaoForSheet.numero})` : ""}.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <Form {...addItemForm}>
            <form onSubmit={addItemForm.handleSubmit(onAddItemSubmit)} className="flex min-h-0 flex-1 flex-col">
              <DialogBody className="grid min-h-0 flex-1 gap-3 overflow-y-auto px-4 py-2.5">
                <FormField
                  control={addItemForm.control}
                  name="produto_id"
                  rules={{ required: "Selecione um produto" }}
                  render={({ field }) => (
                    <FormItem className="space-y-1.5">
                      <FormLabel className="text-xs font-medium">Produto / Item *</FormLabel>
                      <FormControl>
                        <ProdutoCombobox 
                          value={field.value || ""} 
                          onChange={(val) => { field.onChange(val); onAddItemProdutoChange(val); }} 
                          produtos={produtos} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={addItemForm.control}
                  name="deposito_id"
                  rules={{ required: "Selecione um depósito" }}
                  render={({ field }) => (
                    <FormItem className="space-y-1.5">
                      <FormLabel className="text-xs font-medium">Depósito de Destino *</FormLabel>
                      <Select value={field.value || "none"} onValueChange={(val) => field.onChange(val === "none" ? "" : val)}>
                        <FormControl>
                          <SelectTrigger className="h-8 rounded-sm text-xs">
                            <SelectValue placeholder="Selecione o depósito..." />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="rounded-sm">
                          <SelectItem value="none" className="text-xs">Selecione o depósito...</SelectItem>
                          {depositos.map(d => (
                            <SelectItem key={d.id} value={d.id} className="text-xs">{d.nome}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={addItemForm.control}
                    name="quantidade_solicitada"
                    rules={{ required: "Informe a quantidade", min: { value: 0.1, message: "Mínimo de 0.1" } }}
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Quantidade *</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.1" placeholder="0.0" className="h-8 text-xs rounded-sm" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={addItemForm.control}
                    name="unidade"
                    rules={{ required: "Informe a unidade" }}
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel className="text-xs font-medium">Unidade *</FormLabel>
                        <FormControl>
                          <Input type="text" placeholder="Ex: KG" className="h-8 text-xs rounded-sm uppercase font-mono disabled:opacity-75 disabled:bg-muted" disabled={true} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </DialogBody>

              <DialogFooter className="border-t px-4 py-2.5">
                <Button type="button" variant="outline" size="sm" onClick={() => setAddItemDialogOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" size="sm" disabled={addItemMutation.isPending}>
                  {addItemMutation.isPending ? "Adicionando..." : "Adicionar"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editItem} onOpenChange={(open) => !open && setEditItem(null)}>
        <DialogContent className="sm:max-w-[400px] rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-2.5">
            <div className="flex items-center gap-3">
              <div className="flex size-8 items-center justify-center rounded-sm bg-primary/10 text-primary">
                <Edit className="size-4" />
              </div>
              <div className="min-w-0">
                <DialogTitle>Editar Quantidade</DialogTitle>
                <DialogDescription className="truncate text-xs leading-tight">
                  {editItem?.produto_nome}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="p-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Nova Quantidade ({editItem?.unidade})</Label>
              <Input
                type="number"
                step="0.1"
                value={editQuantidade}
                onChange={(e) => setEditQuantidade(e.target.value)}
                className="h-8 text-xs rounded-sm"
              />
            </div>
          </div>
          <DialogFooter className="border-t px-4 py-2.5">
            <Button type="button" variant="outline" size="sm" onClick={() => setEditItem(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={editItemMutation.isPending || !editQuantidade || parseFloat(editQuantidade) <= 0}
              onClick={() => {
                if (selectedSolicitacaoForSheet && editItem) {
                  editItemMutation.mutate({
                    id: selectedSolicitacaoForSheet.id,
                    itemId: editItem.id,
                    quantidade_solicitada: parseFloat(editQuantidade),
                  });
                }
              }}
            >
              {editItemMutation.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedSolicitacao && (
        selectedSolicitacao.itens.length > 1 ? (
          <CotacaoMultiItemDialog
            isOpen={cotacaoDialogOpen}
            onClose={() => setCotacaoDialogOpen(false)}
            solicitacaoId={selectedSolicitacao.id}
            itens={selectedSolicitacao.itens}
          />
        ) : (
          <CotacaoSolicitacaoDialog
            isOpen={cotacaoDialogOpen}
            onClose={() => setCotacaoDialogOpen(false)}
            solicitacaoId={selectedSolicitacao.id}
            produtoNome={selectedSolicitacao.produto_nome}
            produtoId={selectedSolicitacao.item_id}
          />
        )
      )}
    </div>
  );
}
