"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, PackageCheck, Scale, Search, AlertTriangle } from "lucide-react";
import { ReceberPedidoDrawer, type PedidoParaReceber } from "@/components/compras/ReceberPedidoDrawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/api";

export interface PedidoExpedicao extends PedidoParaReceber {
  status: string;
  created_at: string;
  recebimentos?: Array<{
    id: string;
    status_conferencia: string;
    numero_nf?: string | null;
  }>;
}

export function RecebimentosClient({ initialPedidos }: { initialPedidos: PedidoExpedicao[] }) {
  const [search, setSearch] = useState("");
  const [drawerState, setDrawerState] = useState<{ open: boolean; pedidoId: string | null }>({
    open: false,
    pedidoId: null,
  });

  const { data: pedidos = initialPedidos } = useQuery<PedidoExpedicao[]>({
    queryKey: ["expedicao-fila"],
    queryFn: () => apiFetch<PedidoExpedicao[]>("/compras/expedicao/fila"),
    initialData: initialPedidos,
  });

  const filtrados = pedidos.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (p.numero || "").toLowerCase().includes(q) ||
      p.fornecedor_nome.toLowerCase().includes(q) ||
      p.itens.some((i) => (i.produto_nome || "").toLowerCase().includes(q))
    );
  });

  const pedidoSelecionado = pedidos.find((p) => p.id === drawerState.pedidoId) ?? null;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Recebimento — Expedição</h1>
          <p className="text-xs text-muted-foreground">
            Conferência física de entregas, pesagem na balança e registro de recusas sem exposição de valores.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar pedido, fornecedor ou produto..."
            className="h-8 pl-8 rounded-sm text-xs"
          />
        </div>
      </div>

      {filtrados.length === 0 ? (
        <Card className="rounded-sm">
          <CardContent className="py-10 text-center text-xs text-muted-foreground">
            Nenhum pedido aguardando conferência na expedição.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtrados.map((pedido) => {
            const requerPesagemPendente = pedido.itens.some(
              (i) => i.requer_pesagem && i.peso_liquido_kg == null && pedido.peso_liquido_kg == null
            );
            const aguardandoFiscal = (pedido.recebimentos || []).some(
              (r) => r.status_conferencia === "AGUARDANDO_FECHAMENTO"
            );
            return (
              <Card key={pedido.id} className="rounded-sm flex flex-col justify-between">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-semibold">
                        {pedido.numero || pedido.id.slice(0, 8)}
                      </CardTitle>
                      <p className="text-xs text-muted-foreground">{pedido.fornecedor_nome}</p>
                    </div>
                    <Badge variant="outline" className="rounded-sm text-[10px]">
                      {pedido.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1 text-xs">
                    {pedido.itens.map((item) => {
                      const saldo = Math.max(0, item.quantidade_solicitada - item.quantidade_recebida);
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-2 border-b pb-1 last:border-b-0">
                          <span className="truncate">{item.produto_nome || "Item"}</span>
                          <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                            {saldo} / {item.quantidade_solicitada} {item.unidade}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {pedido.data_previsao_entrega && (
                      <Badge
                        variant={new Date(pedido.data_previsao_entrega) < new Date() ? "destructive" : "outline"}
                        className="rounded-sm text-[10px] gap-1"
                      >
                        <CalendarClock className="h-3 w-3" />
                        Prev: {new Date(pedido.data_previsao_entrega).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                      </Badge>
                    )}
                    {requerPesagemPendente && (
                      <Badge variant="destructive" className="rounded-sm text-[10px] gap-1">
                        <Scale className="h-3 w-3" /> Pesagem obrigatória
                      </Badge>
                    )}
                    {aguardandoFiscal && (
                      <Badge variant="outline" className="rounded-sm text-[10px] gap-1 text-amber-700 border-amber-300">
                        <AlertTriangle className="h-3 w-3" /> Aguardando fechamento fiscal
                      </Badge>
                    )}
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full rounded-sm gap-1.5"
                    onClick={() => setDrawerState({ open: true, pedidoId: pedido.id })}
                  >
                    <PackageCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Conferir / Recusar
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <ReceberPedidoDrawer
        pedido={pedidoSelecionado}
        open={drawerState.open}
        onOpenChange={(open) => setDrawerState((prev) => ({ ...prev, open }))}
        modo="expedicao"
      />
    </div>
  );
}
