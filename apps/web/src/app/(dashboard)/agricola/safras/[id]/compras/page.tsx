"use client";

import { use, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm, useFieldArray } from "react-hook-form";
import { format } from "date-fns";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  DollarSign,
  FileText,
  Lock,
  Package,
  Plus,
  Search,
  Trash2,
  Warehouse,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { getSafraLabel } from "@/lib/safra-label";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Safra {
  id: string;
  ano_safra: string;
  cultura: string | null;
  status: string;
}

interface SolicitacaoItem {
  id: string;
  produto_id: string;
  produto_nome?: string | null;
  deposito_id: string;
  deposito_nome?: string | null;
  quantidade_solicitada: number;
  unidade: string;
}

interface SolicitacaoSafra {
  id: string;
  numero?: string | null;
  solicitante_nome?: string | null;
  itens: SolicitacaoItem[];
  produto_nome?: string | null;
  deposito_nome?: string | null;
  quantidade_solicitada?: number | null;
  unidade?: string | null;
  status: string;
  motivo_recusa?: string | null;
  created_at: string;
}

interface ProdutoItem {
  id: string;
  nome: string;
  unidade_medida?: string;
  tenant_id?: string | null;
}

interface DepositoItem {
  id: string;
  nome: string;
}

interface NovaSolicitacaoForm {
  itens: {
    produto_id: string;
    deposito_id: string;
    quantidade_solicitada: string;
    unidade: string;
  }[];
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ElementType }> = {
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

const STATUS_CANCELAVEIS = new Set(["ABERTA", "EM_ANALISE", "APROVADA", "EM_COTACAO", "PEDIDO_EMITIDO"]);

export default function SafraComprasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const [dialogAberto, setDialogAberto] = useState(false);
  const [cancelarAlvo, setCancelarAlvo] = useState<SolicitacaoSafra | null>(null);

  const { data: safra } = useQuery<Safra>({
    queryKey: ["safra", id],
    queryFn: () => apiFetch(`/safras/${id}`),
  });

  const { data: solicitacoes = [], isLoading } = useQuery<SolicitacaoSafra[]>({
    queryKey: ["safra-solicitacoes-compra", id],
    queryFn: () => apiFetch(`/compras/solicitacoes?origem_tipo=SAFRA&origem_id=${id}`),
  });

  const { data: produtos = [] } = useQuery<ProdutoItem[]>({
    queryKey: ["cadastros-produtos-safra-compras"],
    queryFn: () => apiFetch("/cadastros/produtos?ativo=true"),
    enabled: dialogAberto,
  });

  const { data: depositos = [] } = useQuery<DepositoItem[]>({
    queryKey: ["estoque-depositos-safra-compras"],
    queryFn: () => apiFetch("/estoque/depositos"),
    enabled: dialogAberto,
  });

  const form = useForm<NovaSolicitacaoForm>({
    defaultValues: {
      itens: [{ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" }],
    },
  });

  const { fields: itemFields, append, remove } = useFieldArray({
    control: form.control,
    name: "itens",
  });

  const criarMutation = useMutation({
    mutationFn: (data: NovaSolicitacaoForm) =>
      apiFetch("/compras/solicitacoes", {
        method: "POST",
        body: JSON.stringify({
          itens: data.itens.map((item) => ({
            produto_id: item.produto_id,
            deposito_id: item.deposito_id,
            quantidade_solicitada: parseFloat(item.quantidade_solicitada),
            unidade: item.unidade,
          })),
          origem_tipo: "SAFRA",
          origem_id: id,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["safra-solicitacoes-compra", id] });
      toast.success("Solicitação de compra registrada para a safra.");
      setDialogAberto(false);
      form.reset({
        itens: [{ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" }],
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Falha ao registrar solicitação de compra.");
    },
  });

  const cancelarMutation = useMutation({
    mutationFn: (solicitacaoId: string) =>
      apiFetch(`/compras/solicitacoes/${solicitacaoId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "CANCELADA" }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["safra-solicitacoes-compra", id] });
      toast.success("Solicitação cancelada.");
      setCancelarAlvo(null);
    },
    onError: (err: Error) => {
      toast.error(err.message || "Não foi possível cancelar a solicitação.");
    },
  });

  const columns: ColumnDef<SolicitacaoSafra>[] = [
    {
      id: "itens",
      header: "Solicitação / Itens",
      accessorFn: (row) => row.itens?.[0]?.produto_nome || row.produto_nome || row.numero || "",
      sortable: true,
      cell: (_value, row) => (
        <div className="min-w-0">
          {row.numero && (
            <span className="block font-mono text-[10px] font-bold text-muted-foreground">{row.numero}</span>
          )}
          {row.itens.length > 1 ? (
            <div className="space-y-0.5 mt-0.5">
              {row.itens.map((item) => (
                <div key={item.id} className="text-xs font-medium truncate">
                  {item.produto_nome}
                </div>
              ))}
            </div>
          ) : (
            <span className="block text-xs font-semibold truncate">
              {row.itens[0]?.produto_nome || row.produto_nome || "—"}
            </span>
          )}
          <span className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
            <Warehouse className="size-3" />
            {row.itens.length > 1 ? `${row.itens.length} itens` : row.itens[0]?.deposito_nome || row.deposito_nome || "—"}
          </span>
        </div>
      ),
    },
    {
      id: "quantidade",
      header: "Quantidade",
      accessorKey: "quantidade_solicitada",
      sortable: true,
      cell: (value, row) =>
        row.itens.length > 1 ? (
          <div className="space-y-0.5">
            {row.itens.map((item) => (
              <div key={item.id} className="font-mono text-[11px] text-muted-foreground">
                {item.quantidade_solicitada.toFixed(1)} {item.unidade}
              </div>
            ))}
          </div>
        ) : (
          <span className="font-mono text-xs font-semibold">
            {Number(row.itens[0]?.quantidade_solicitada ?? value ?? 0).toFixed(1)}{" "}
            <span className="text-[10px] text-muted-foreground">{row.itens[0]?.unidade || row.unidade}</span>
          </span>
        ),
    },
    {
      id: "solicitante_nome",
      header: "Solicitante",
      accessorKey: "solicitante_nome",
      sortable: true,
      cell: (value) => <span className="block max-w-40 truncate text-xs font-medium">{value || "—"}</span>,
    },
    {
      id: "created_at",
      header: "Data",
      accessorKey: "created_at",
      sortable: true,
      cell: (value) => (
        <span className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
          {format(new Date(String(value)), "dd/MM/yyyy HH:mm")}
        </span>
      ),
    },
    {
      id: "status",
      header: "Situação",
      accessorKey: "status",
      sortable: true,
      cell: (value, row) => {
        const cfg = STATUS_CONFIG[String(value)] || { label: String(value), color: "", icon: Clock };
        const Icon = cfg.icon;
        return (
          <div>
            <Badge variant="outline" className={cn("h-5 rounded-sm border px-1.5 py-0 text-[9px] font-bold uppercase flex items-center gap-1 w-fit", cfg.color)}>
              <Icon className="size-2.5" />
              {cfg.label}
            </Badge>
            {row.status === "RECUSADA" && row.motivo_recusa && (
              <span className="mt-1 block max-w-48 truncate text-[10px] text-red-700" title={row.motivo_recusa}>
                Motivo: {row.motivo_recusa}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "acoes",
      header: "",
      sortable: false,
      filterable: false,
      exportable: false,
      cell: (_value, row) => (
        <div className="flex items-center justify-end gap-0">
          {STATUS_CANCELAVEIS.has(row.status) && (
            <Button
              size="icon"
              variant="ghost"
              className="size-7 rounded-sm text-destructive hover:bg-destructive/10 hover:text-destructive"
              title="Cancelar solicitação"
              disabled={cancelarMutation.isPending}
              onClick={() => setCancelarAlvo(row)}
            >
              <XCircle className="size-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const safraLabel = getSafraLabel(safra);

  return (
    <div className="flex-1 space-y-6 p-6 max-w-6xl w-full">
      <PageHeader
        title={`Solicitações de Compra — ${safraLabel}`}
        description="Solicite insumos e acompanhe o andamento das requisições desta safra junto ao estoque."
        icon={<ClipboardList className="text-primary" size={22} />}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              form.reset({
                itens: [{ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" }],
              });
              setDialogAberto(true);
            }}
          >
            <Plus className="mr-1.5 size-3.5" />
            Nova Solicitação
          </Button>
        }
      />

      <DataTable
        data={solicitacoes}
        columns={columns}
        isLoading={isLoading}
        searchPlaceholder="Buscar por produto, número ou depósito..."
        emptyMessage="Nenhuma solicitação de compra registrada para esta safra."
        exportFileName={`solicitacoes-compra-safra-${id.slice(0, 8)}`}
      />

      <Dialog open={dialogAberto} onOpenChange={setDialogAberto}>
        <DialogContent className="max-w-xl rounded-sm">
          <DialogHeader>
            <DialogTitle>Nova Solicitação de Compra</DialogTitle>
            <DialogDescription>
              A solicitação será encaminhada ao estoque com origem vinculada à safra {safraLabel}.
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((data) => criarMutation.mutate(data))} className="space-y-4">
              <DialogBody className="max-h-[60vh] space-y-3 overflow-y-auto px-1">
                {itemFields.map((field, index) => (
                  <div key={field.id} className="grid gap-3 rounded-sm border border-dashed p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-muted-foreground">
                        Item {index + 1}
                      </span>
                      {itemFields.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-6 text-destructive hover:bg-destructive/10"
                          onClick={() => remove(index)}
                          title="Remover item"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name={`itens.${index}.produto_id`}
                        rules={{ required: "Selecione o produto" }}
                        render={({ field: f }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Produto</FormLabel>
                            <Select
                              value={f.value}
                              onValueChange={(val) => {
                                f.onChange(val);
                                const prod = produtos.find((p) => p.id === val);
                                if (prod?.unidade_medida) {
                                  form.setValue(`itens.${index}.unidade`, prod.unidade_medida);
                                }
                              }}
                            >
                              <FormControl>
                                <SelectTrigger className="h-8 rounded-sm text-xs">
                                  <SelectValue placeholder="Selecione o produto" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent className="rounded-sm">
                                {produtos.map((p) => (
                                  <SelectItem key={p.id} value={p.id} className="text-xs">
                                    {p.nome}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`itens.${index}.deposito_id`}
                        rules={{ required: "Selecione o depósito" }}
                        render={({ field: f }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Depósito de destino</FormLabel>
                            <Select value={f.value} onValueChange={f.onChange}>
                              <FormControl>
                                <SelectTrigger className="h-8 rounded-sm text-xs">
                                  <SelectValue placeholder="Selecione o depósito" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent className="rounded-sm">
                                {depositos.map((d) => (
                                  <SelectItem key={d.id} value={d.id} className="text-xs">
                                    {d.nome}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <FormField
                        control={form.control}
                        name={`itens.${index}.quantidade_solicitada`}
                        rules={{
                          required: "Informe a quantidade",
                          validate: (v) => parseFloat(v) > 0 || "Deve ser maior que zero",
                        }}
                        render={({ field: f }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Quantidade</FormLabel>
                            <FormControl>
                              <Input
                                type="number"
                                step="any"
                                min="0.001"
                                className="h-8 rounded-sm text-xs"
                                placeholder="0,00"
                                {...f}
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
                        render={({ field: f }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Unidade</FormLabel>
                            <FormControl>
                              <Input className="h-8 rounded-sm text-xs" placeholder="UN, KG, L..." {...f} />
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
                  onClick={() => append({ produto_id: "", deposito_id: "", quantidade_solicitada: "", unidade: "UN" })}
                >
                  <Plus className="mr-1.5 size-3.5" />
                  Adicionar outro item
                </Button>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="outline" size="sm" onClick={() => setDialogAberto(false)}>
                  Fechar
                </Button>
                <Button type="submit" variant="outline" size="sm" disabled={criarMutation.isPending}>
                  {criarMutation.isPending ? "Enviando..." : "Enviar Solicitação"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!cancelarAlvo} onOpenChange={(open) => !open && setCancelarAlvo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar solicitação de compra?</AlertDialogTitle>
            <AlertDialogDescription>
              A solicitação {cancelarAlvo?.numero || ""} será cancelada (junto com eventuais pedidos vinculados ainda não recebidos).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={cancelarMutation.isPending}
              onClick={() => cancelarAlvo && cancelarMutation.mutate(cancelarAlvo.id)}
            >
              Confirmar Cancelamento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
