"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  History,
  Loader2,
  PackageCheck,
  Scale,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api";
import { useAppStore } from "@/lib/stores/app-store";

export interface ItemPedidoRecebimento {
  id: string;
  produto_nome?: string | null;
  quantidade_solicitada: number;
  unidade: string;
  preco_estimado_unitario?: number;
  quantidade_recebida: number;
  quantidade_recusada?: number;
  status_item: string;
  requer_pesagem?: boolean;
  peso_bruto_kg?: number | null;
  peso_tara_kg?: number | null;
  peso_liquido_kg?: number | null;
}

export interface PedidoParaReceber {
  id: string;
  numero?: string | null;
  fornecedor_nome: string;
  deposito_nome?: string | null;
  peso_liquido_kg?: number | null;
  data_previsao_entrega?: string | null;
  itens: ItemPedidoRecebimento[];
}

interface LinhaRecebimento {
  item_pedido_id: string;
  quantidade_recebida: string;
  preco_real_unitario: string;
  numero_lote_fornecedor: string;
}

interface LinhaRecusa {
  item_pedido_id: string;
  quantidade_recusada: string;
  motivo: string;
  observacao: string;
}

interface EventoRecebimento {
  id: string;
  tipo_evento: string;
  quantidade?: number | null;
  motivo?: string | null;
  observacao?: string | null;
  created_at: string;
}

const MOTIVOS_RECUSA = [
  { value: "AVARIA", label: "Avaria / Embalagem danificada" },
  { value: "FORA_SPEC", label: "Fora de especificação" },
  { value: "VENCIDO", label: "Produto vencido / Validade curta" },
  { value: "QUANTIDADE_ERRADA", label: "Quantidade divergente" },
  { value: "SEM_PEDIDO", label: "Item não consta no pedido" },
  { value: "OUTRO", label: "Outro motivo" },
];

export function ReceberPedidoDrawer({
  pedido,
  open,
  onOpenChange,
  modo = "compras",
}: {
  pedido: PedidoParaReceber | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modo?: "compras" | "expedicao";
}) {
  const queryClient = useQueryClient();
  const user = useAppStore((s) => s.user);

  const [abaAtiva, setAbaAtiva] = useState<"conferencia" | "recusa" | "eventos">("conferencia");
  const [numeroNf, setNumeroNf] = useState("");
  const [chaveNfe, setChaveNfe] = useState("");
  const [previsaoChegada, setPrevisaoChegada] = useState("");
  const [justificativaDivergencia, setJustificativaDivergencia] = useState("");
  const [linhas, setLinhas] = useState<LinhaRecebimento[]>([]);
  const [linhasRecusa, setLinhasRecusa] = useState<LinhaRecusa[]>([]);
  const [exigeNfDevolucao, setExigeNfDevolucao] = useState(false);
  const [numeroNfOrigemRecusa, setNumeroNfOrigemRecusa] = useState("");
  const [chaveNfOrigemRecusa, setChaveNfOrigemRecusa] = useState("");

  const { data: eventos = [], isLoading: loadingEventos } = useQuery<EventoRecebimento[]>({
    queryKey: ["compras-eventos-recebimento", pedido?.id],
    queryFn: () => apiFetch<EventoRecebimento[]>(`/compras/pedidos/${pedido!.id}/eventos-recebimento`),
    enabled: open && Boolean(pedido?.id) && abaAtiva === "eventos",
  });

  const togglePesagemItemMutation = useMutation({
    mutationFn: ({ itemId, requerPesagem }: { itemId: string; requerPesagem: boolean; produtoNome: string }) =>
      apiFetch(`/compras/pedidos/${pedido!.id}/itens/${itemId}/requer-pesagem`, {
        method: "PATCH",
        body: JSON.stringify({ requer_pesagem: requerPesagem }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["compras-pedidos"] });
      queryClient.invalidateQueries({ queryKey: ["expedicao-fila"] });
      toast.success(
        vars.requerPesagem
          ? `Pesagem obrigatória ativada para ${vars.produtoNome}.`
          : `Pesagem obrigatória desativada para ${vars.produtoNome}.`
      );
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Falha ao atualizar exigência de pesagem.");
    },
  });

  const pesarItemMutation = useMutation({
    mutationFn: ({ itemId }: { itemId: string; produtoNome: string }) =>
      apiFetch(`/compras/pedidos/${pedido!.id}/itens/${itemId}/solicitar-pesagem-balanca`, {
        method: "POST",
        body: JSON.stringify({
          tipo_pesagem: "UNICA",
          data_previsao_entrega: previsaoChegada ? new Date(previsaoChegada).toISOString() : undefined,
        }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["compras-pedidos"] });
      queryClient.invalidateQueries({ queryKey: ["expedicao-fila"] });
      toast.success(`Pesagem de estoque solicitada para ${vars.produtoNome}!`);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Falha ao solicitar pesagem do item.");
    },
  });

  const salvarPrevisaoMutation = useMutation({
    mutationFn: (dataIso: string | null) =>
      apiFetch(`/compras/pedidos/${pedido!.id}/previsao-entrega`, {
        method: "PATCH",
        body: JSON.stringify({ data_previsao_entrega: dataIso }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["compras-pedidos"] });
      queryClient.invalidateQueries({ queryKey: ["expedicao-fila"] });
      queryClient.invalidateQueries({ queryKey: ["compras-devolucoes-pendentes"] });
      queryClient.invalidateQueries({ queryKey: ["compras-eventos-recebimento", pedido?.id] });
      toast.success("Previsão de chegada atualizada!");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Falha ao salvar previsão de chegada.");
    },
  });

  useEffect(() => {
    if (!pedido) return;
    setAbaAtiva("conferencia");
    setNumeroNf("");
    setChaveNfe("");
    setExigeNfDevolucao(false);
    setNumeroNfOrigemRecusa("");
    setChaveNfOrigemRecusa("");
    setPrevisaoChegada(
      pedido.data_previsao_entrega
        ? new Date(pedido.data_previsao_entrega).toISOString().slice(0, 16)
        : ""
    );
    setJustificativaDivergencia("");
    const pendentes = pedido.itens.filter((item) => !["COMPLETO", "ENCERRADO", "CANCELADO"].includes(item.status_item));
    setLinhas(
      pendentes.map((item) => {
        const saldo = Math.max(0, item.quantidade_solicitada - item.quantidade_recebida);
        const sugerido = item.requer_pesagem && item.peso_liquido_kg != null ? item.peso_liquido_kg : saldo;
        return {
          item_pedido_id: item.id,
          quantidade_recebida: String(sugerido),
          preco_real_unitario: String(item.preco_estimado_unitario ?? 0),
          numero_lote_fornecedor: "",
        };
      })
    );
    setLinhasRecusa(
      pendentes.map((item) => ({
        item_pedido_id: item.id,
        quantidade_recusada: "0",
        motivo: "AVARIA",
        observacao: "",
      }))
    );
  }, [pedido]);

  const receberMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => {
      const url = modo === "expedicao" ? `/compras/pedidos/${id}/conferir-expedicao` : `/compras/pedidos/${id}/receber`;
      const method = modo === "expedicao" ? "POST" : "PATCH";
      return apiFetch(url, { method, body: JSON.stringify(body) });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["compras-pedidos"] });
      queryClient.invalidateQueries({ queryKey: ["expedicao-fila"] });
      queryClient.invalidateQueries({ queryKey: ["compras-devolucoes-pendentes"] });
      queryClient.invalidateQueries({ queryKey: ["compras-eventos-recebimento", pedido?.id] });
      toast.success(
        modo === "expedicao"
          ? "Conferência registrada! Estoque atualizado e aguardando fechamento fiscal."
          : "Recebimento confirmado!"
      );
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Falha ao confirmar recebimento.");
    },
  });

  const recusarMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/compras/pedidos/${id}/recusar-entrega`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["compras-pedidos"] });
      queryClient.invalidateQueries({ queryKey: ["expedicao-fila"] });
      queryClient.invalidateQueries({ queryKey: ["compras-devolucoes-pendentes"] });
      queryClient.invalidateQueries({ queryKey: ["compras-eventos-recebimento", pedido?.id] });
      toast.success("Recusa de entrega registrada sem movimentação de estoque.");
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Falha ao registrar recusa.");
    },
  });

  if (!pedido) return null;

  const itensPendentes = pedido.itens.filter((item) => !["COMPLETO", "ENCERRADO", "CANCELADO"].includes(item.status_item));

  const algumExcedeSaldo = linhas.some((linha) => {
    const item = pedido.itens.find((i) => i.id === linha.item_pedido_id);
    if (!item) return false;
    const saldo = Math.max(0, item.quantidade_solicitada - item.quantidade_recebida);
    return (parseFloat(linha.quantidade_recebida) || 0) > saldo;
  });

  const handleSubmitConferencia = (e: React.FormEvent) => {
    e.preventDefault();

    if (modo === "compras" && !numeroNf.trim()) {
      toast.error("Informe o número da nota fiscal.");
      return;
    }

    for (const linha of linhas) {
      const qtd = parseFloat(linha.quantidade_recebida) || 0;
      if (qtd <= 0) continue;
      const item = pedido.itens.find((i) => i.id === linha.item_pedido_id);
      if (item?.requer_pesagem && item.peso_liquido_kg == null && pedido.peso_liquido_kg == null) {
        toast.error(`Pesagem obrigatória na balança pendente para "${item.produto_nome || "item"}".`);
        return;
      }
    }

    const itensPayload = linhas
      .filter((l) => parseFloat(l.quantidade_recebida) > 0)
      .map((l) => ({
        item_pedido_id: l.item_pedido_id,
        quantidade_recebida: parseFloat(l.quantidade_recebida),
        preco_real_unitario: modo === "expedicao" ? 0 : parseFloat(l.preco_real_unitario) || 0,
        numero_lote_fornecedor: l.numero_lote_fornecedor.trim() || undefined,
      }));

    if (itensPayload.length === 0) {
      toast.error("Informe a quantidade recebida de ao menos um item.");
      return;
    }

    receberMutation.mutate({
      id: pedido.id,
      body: {
        numero_nf: numeroNf.trim() || undefined,
        chave_nfe: chaveNfe.trim() || undefined,
        divergencia_justificativa: justificativaDivergencia.trim() || undefined,
        itens: itensPayload,
      },
    });
  };

  const handleSubmitRecusa = (e: React.FormEvent) => {
    e.preventDefault();
    const itensRecusados = linhasRecusa
      .filter((l) => parseFloat(l.quantidade_recusada) > 0)
      .map((l) => ({
        item_pedido_id: l.item_pedido_id,
        quantidade_recusada: parseFloat(l.quantidade_recusada),
        motivo: l.motivo,
        observacao: l.observacao.trim() || undefined,
      }));

    if (itensRecusados.length === 0) {
      toast.error("Informe a quantidade recusada de ao menos um item.");
      return;
    }

    recusarMutation.mutate({
      id: pedido.id,
      body: {
        itens: itensRecusados,
        exige_nf_devolucao: exigeNfDevolucao,
        numero_nf_origem: numeroNfOrigemRecusa.trim() || undefined,
        chave_nfe_origem: chaveNfOrigemRecusa.trim() || undefined,
      },
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b px-5 py-4 pr-10">
          <SheetTitle className="flex items-center gap-2 text-base">
            <PackageCheck className="size-4 text-emerald-600" />
            {modo === "expedicao" ? "Conferência da Expedição" : "Receber Pedido"} {pedido.numero || ""}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {pedido.fornecedor_nome} — depósito {pedido.deposito_nome || "padrão"}
          </SheetDescription>
        </SheetHeader>

        <Tabs
          value={abaAtiva}
          onValueChange={(v) => setAbaAtiva(v as "conferencia" | "recusa" | "eventos")}
          className="flex-1 flex flex-col min-h-0 gap-0"
        >
          <div className="border-b px-5 py-2.5 bg-muted/20">
            <TabsList className="grid grid-cols-3 w-full rounded-sm h-8">
              <TabsTrigger value="conferencia" className="text-xs rounded-sm">Conferência</TabsTrigger>
              <TabsTrigger value="recusa" className="text-xs rounded-sm">Recusar Entrega</TabsTrigger>
              <TabsTrigger value="eventos" className="text-xs rounded-sm">Eventos</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="conferencia" className="flex-1 flex flex-col min-h-0 mt-0">
            <form onSubmit={handleSubmitConferencia} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">
                      Nota Fiscal {modo === "compras" ? "*" : "(opcional na expedição)"}
                    </Label>
                    <Input
                      className="h-8 rounded-sm text-xs"
                      placeholder="Nº da NF"
                      value={numeroNf}
                      onChange={(e) => setNumeroNf(e.target.value)}
                      required={modo === "compras"}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Chave NF-e</Label>
                    <Input
                      className="h-8 rounded-sm text-xs"
                      placeholder="Opcional"
                      value={chaveNfe}
                      onChange={(e) => setChaveNfe(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs font-medium flex items-center gap-1">
                      <CalendarClock className="size-3.5 text-muted-foreground" />
                      Previsão de chegada da carga
                    </Label>
                    <Input
                      type="datetime-local"
                      className="h-8 rounded-sm text-xs"
                      value={previsaoChegada}
                      onChange={(e) => setPrevisaoChegada(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-sm text-xs"
                    disabled={salvarPrevisaoMutation.isPending}
                    onClick={() =>
                      salvarPrevisaoMutation.mutate(
                        previsaoChegada ? new Date(previsaoChegada).toISOString() : null
                      )
                    }
                  >
                    Salvar previsão
                  </Button>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-medium text-muted-foreground">Itens pendentes</Label>
                  <div className="divide-y rounded-sm border">
                    {itensPendentes.map((item, idx) => {
                      const linha = linhas.find((l) => l.item_pedido_id === item.id);
                      const saldo = Math.max(0, item.quantidade_solicitada - item.quantidade_recebida);
                      const pesagemPendente = Boolean(
                        item.requer_pesagem && item.peso_liquido_kg == null && pedido.peso_liquido_kg == null
                      );
                      if (!linha) return null;
                      return (
                        <div key={item.id} className="p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold truncate">{item.produto_nome || "Produto"}</span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] text-muted-foreground font-mono">
                                saldo {saldo.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} {item.unidade}
                              </span>
                              {item.peso_liquido_kg != null && (
                                <Badge variant="outline" className="rounded-sm text-[10px]">
                                  Balança: {item.peso_liquido_kg} kg
                                </Badge>
                              )}
                              {pesagemPendente && (
                                <Badge variant="destructive" className="rounded-sm text-[10px] gap-1">
                                  <AlertTriangle className="h-3 w-3" /> Pesagem obrigatória
                                </Badge>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[10px] rounded-sm"
                                disabled={togglePesagemItemMutation.isPending}
                                onClick={() =>
                                  togglePesagemItemMutation.mutate({
                                    itemId: item.id,
                                    requerPesagem: !item.requer_pesagem,
                                    produtoNome: item.produto_nome || "item",
                                  })
                                }
                              >
                                {item.requer_pesagem ? "Pesagem: Obrigatória" : "Pesagem: Opcional"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[10px] rounded-sm gap-1"
                                disabled={pesarItemMutation.isPending}
                                onClick={() =>
                                  pesarItemMutation.mutate({
                                    itemId: item.id,
                                    produtoNome: item.produto_nome || "item",
                                  })
                                }
                              >
                                <Scale className="h-3 w-3" />
                                Pesar item
                              </Button>
                            </div>
                          </div>
                          <div className={`grid ${modo === "expedicao" ? "grid-cols-2" : "grid-cols-3"} gap-2`}>
                            <div className="space-y-0.5">
                              <Label className="text-[10px] text-muted-foreground">Qtd. recebida</Label>
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                disabled={pesagemPendente}
                                className="h-8 rounded-sm text-xs"
                                value={linha.quantidade_recebida}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setLinhas((prev) =>
                                    prev.map((l, i) => (i === idx ? { ...l, quantidade_recebida: v } : l))
                                  );
                                }}
                              />
                            </div>
                            {modo === "compras" && (
                              <div className="space-y-0.5">
                                <Label className="text-[10px] text-muted-foreground">Preço real (R$)</Label>
                                <Input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  className="h-8 rounded-sm text-xs"
                                  value={linha.preco_real_unitario}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setLinhas((prev) =>
                                      prev.map((l, i) => (i === idx ? { ...l, preco_real_unitario: v } : l))
                                    );
                                  }}
                                />
                              </div>
                            )}
                            <div className="space-y-0.5">
                              <Label className="text-[10px] text-muted-foreground">Lote fornecedor</Label>
                              <Input
                                className="h-8 rounded-sm text-xs"
                                placeholder="Opcional"
                                value={linha.numero_lote_fornecedor}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setLinhas((prev) =>
                                    prev.map((l, i) => (i === idx ? { ...l, numero_lote_fornecedor: v } : l))
                                  );
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {algumExcedeSaldo && (
                  <div className="space-y-1">
                    <Label className="text-xs font-medium text-amber-700">
                      Justificativa de divergência (recebimento a maior)
                    </Label>
                    <Input
                      className="h-8 rounded-sm text-xs"
                      placeholder="Ex: diferença de peso na balança rodoviária"
                      value={justificativaDivergencia}
                      onChange={(e) => setJustificativaDivergencia(e.target.value)}
                    />
                  </div>
                )}

                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <User className="size-3" /> Conferido por: <strong>{user?.name || "usuário atual"}</strong>
                </p>
              </div>

              <SheetFooter className="border-t px-5 py-3 flex-row justify-end gap-2 bg-muted/20">
                <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancelar
                </Button>
                <Button type="submit" size="sm" variant="outline" disabled={receberMutation.isPending}>
                  {receberMutation.isPending ? (
                    <Loader2 data-icon="inline-start" className="size-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 data-icon="inline-start" className="size-3.5 text-emerald-600" />
                  )}
                  {modo === "expedicao" ? "Confirmar Conferência (Entrada Estoque)" : "Confirmar Recebimento"}
                </Button>
              </SheetFooter>
            </form>
          </TabsContent>

          <TabsContent value="recusa" className="flex-1 flex flex-col min-h-0 mt-0">
            <form onSubmit={handleSubmitRecusa} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
                <p className="text-xs text-muted-foreground">
                  A recusa registra a ocorrência sem movimentar estoque nem gerar despesa, mantendo o saldo pendente.
                </p>
                <div className="rounded-sm border p-3 space-y-2.5 bg-muted/20">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="recusa-exige-nf-devolucao"
                      checked={exigeNfDevolucao}
                      onCheckedChange={(checked) => setExigeNfDevolucao(checked === true)}
                    />
                    <Label htmlFor="recusa-exige-nf-devolucao" className="text-xs font-medium cursor-pointer">
                      Item faz parte de NF-e já emitida (gerar pendência de NF-e de devolução)
                    </Label>
                  </div>
                  {exigeNfDevolucao && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Nº NF-e de origem</Label>
                        <Input
                          className="h-8 rounded-sm text-xs"
                          placeholder="Ex: 00012345"
                          value={numeroNfOrigemRecusa}
                          onChange={(e) => setNumeroNfOrigemRecusa(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Chave NF-e de origem</Label>
                        <Input
                          className="h-8 rounded-sm text-xs"
                          placeholder="Opcional (44 dígitos)"
                          value={chaveNfOrigemRecusa}
                          onChange={(e) => setChaveNfOrigemRecusa(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
                <div className="divide-y rounded-sm border">
                  {itensPendentes.map((item, idx) => {
                    const linha = linhasRecusa[idx];
                    if (!linha) return null;
                    return (
                      <div key={item.id} className="p-3 space-y-2">
                        <div className="text-xs font-semibold">{item.produto_nome || "Produto"}</div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-0.5">
                            <Label className="text-[10px] text-muted-foreground">Qtd. recusada</Label>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              className="h-8 rounded-sm text-xs"
                              value={linha.quantidade_recusada}
                              onChange={(e) => {
                                const v = e.target.value;
                                setLinhasRecusa((prev) =>
                                  prev.map((l, i) => (i === idx ? { ...l, quantidade_recusada: v } : l))
                                );
                              }}
                            />
                          </div>
                          <div className="space-y-0.5">
                            <Label className="text-[10px] text-muted-foreground">Motivo</Label>
                            <Select
                              value={linha.motivo}
                              onValueChange={(v) =>
                                setLinhasRecusa((prev) =>
                                  prev.map((l, i) => (i === idx ? { ...l, motivo: v } : l))
                                )
                              }
                            >
                              <SelectTrigger className="h-8 rounded-sm text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {MOTIVOS_RECUSA.map((m) => (
                                  <SelectItem key={m.value} value={m.value} className="text-xs">
                                    {m.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <Input
                          className="h-8 rounded-sm text-xs"
                          placeholder="Observação da recusa (opcional)"
                          value={linha.observacao}
                          onChange={(e) => {
                            const v = e.target.value;
                            setLinhasRecusa((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, observacao: v } : l))
                            );
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <SheetFooter className="border-t px-5 py-3 flex-row justify-end gap-2 bg-muted/20">
                <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancelar
                </Button>
                <Button type="submit" size="sm" variant="outline" disabled={recusarMutation.isPending}>
                  {recusarMutation.isPending ? (
                    <Loader2 data-icon="inline-start" className="size-3.5 animate-spin" />
                  ) : (
                    <Ban data-icon="inline-start" className="size-3.5 text-rose-600" />
                  )}
                  Registrar Recusa
                </Button>
              </SheetFooter>
            </form>
          </TabsContent>

          <TabsContent value="eventos" className="flex-1 overflow-y-auto mt-0 px-5 py-4 space-y-2">
            {loadingEventos ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground py-6 justify-center">
                <Loader2 className="size-4 animate-spin" /> Carregando eventos...
              </div>
            ) : eventos.length === 0 ? (
              <div className="text-xs text-muted-foreground text-center py-6">
                Nenhum evento registrado para este pedido ainda.
              </div>
            ) : (
              <div className="divide-y rounded-sm border">
                {eventos.map((ev) => (
                  <div key={ev.id} className="p-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="rounded-sm text-[10px] gap-1">
                        <History className="size-3" /> {ev.tipo_evento}
                      </Badge>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(ev.created_at).toLocaleString("pt-BR")}
                      </span>
                    </div>
                    {ev.quantidade != null && (
                      <div className="text-[11px] font-medium">Quantidade: {ev.quantidade}</div>
                    )}
                    {ev.motivo && <div className="text-[11px] text-muted-foreground">Motivo: {ev.motivo}</div>}
                    {ev.observacao && <div className="text-[11px] text-muted-foreground">{ev.observacao}</div>}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
