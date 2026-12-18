"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Stamp } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  formatPondaxisOrderCreator,
  formatPondaxisOrderOrigin,
  formatPondaxisScaleType,
  formatPondaxisWeighingType,
  getPondaxisErrorMessage,
  toArray,
  type PondaxisOfficialMark,
  type PondaxisOrder,
  type PondaxisResultHistory,
} from "@/lib/pondaxis";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  formatDateTime,
  formatOrderNature,
  formatOrderStatus,
  formatOrderSubject,
  getOrderStatusBadgeClass,
  resolveOrderNature,
} from "./order-utils";

interface OrderDetailDialogProps {
  orderId: string | null;
  onClose: () => void;
}

export function OrderDetailDialog({ orderId, onClose }: OrderDetailDialogProps) {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [markForm, setMarkForm] = useState({
    pesagem_entrada_id: "",
    pesagem_saida_id: "",
    justificativa: "",
  });

  const orderDetailQuery = useQuery({
    queryKey: ["tara-order-detail", orderId],
    queryFn: () =>
      apiFetch<PondaxisOrder>(`/integracoes/tara/orders/${encodeURIComponent(orderId!)}`),
    enabled: Boolean(orderId),
  });

  const officialMarksQuery = useQuery({
    queryKey: ["tara-order-marks", orderId],
    queryFn: async () =>
      toArray<PondaxisOfficialMark>(
        await apiFetch<unknown>(
          `/integracoes/tara/orders/${encodeURIComponent(orderId!)}/official-marks`
        )
      ),
    enabled: Boolean(orderId),
  });

  const resultHistoryQuery = useQuery({
    queryKey: ["tara-order-history", orderId],
    queryFn: async () =>
      toArray<PondaxisResultHistory>(
        await apiFetch<unknown>(
          `/integracoes/tara/orders/${encodeURIComponent(orderId!)}/result-history`
        )
      ),
    enabled: Boolean(orderId),
  });

  const createMark = useMutation({
    mutationFn: () =>
      apiFetch(`/integracoes/tara/orders/${encodeURIComponent(orderId!)}/official-marks`, {
        method: "POST",
        body: {
          ...(markForm.pesagem_entrada_id
            ? { pesagem_entrada_id: markForm.pesagem_entrada_id.trim() }
            : {}),
          ...(markForm.pesagem_saida_id
            ? { pesagem_saida_id: markForm.pesagem_saida_id.trim() }
            : {}),
          justificativa: markForm.justificativa.trim(),
        },
      }),
    onSuccess: () => {
      setMarkForm({ pesagem_entrada_id: "", pesagem_saida_id: "", justificativa: "" });
      cache.invalidateQueries({ queryKey: ["tara-order-marks", orderId] });
      cache.invalidateQueries({ queryKey: ["tara-order-history", orderId] });
      toast({ title: "Marco oficial registrado no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Erro ao registrar marco oficial",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const order = orderDetailQuery.data;
  const officialMarks = toArray<PondaxisOfficialMark>(officialMarksQuery.data);
  const resultHistory = toArray<PondaxisResultHistory>(resultHistoryQuery.data);
  const showOfficialMarks =
    order?.tipo_pesagem === "MULTIPLA" || officialMarks.length > 0;

  return (
    <Dialog open={Boolean(orderId)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl gap-0 rounded-sm p-0">
        <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
          <DialogTitle>Detalhes da Ordem</DialogTitle>
          <DialogDescription>
            Dados completos, histórico de resultados e marcos oficiais no Pondaxis.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="px-4 py-4 sm:px-6">
          {orderDetailQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : order ? (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-2 rounded-sm border p-3 sm:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">Processo gerador:</span>{" "}
                  <strong>{formatPondaxisOrderOrigin(order)}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Status:</span>{" "}
                  <Badge
                    variant="outline"
                    className={`rounded-sm text-[11px] ${getOrderStatusBadgeClass(order.status)}`}
                  >
                    {formatOrderStatus(order.status)}
                  </Badge>
                </div>
                <div>
                  <span className="text-muted-foreground">Balança / Pesagem:</span>{" "}
                  {formatPondaxisScaleType(order.contexto, order.subject_type)} ·{" "}
                  {formatPondaxisWeighingType(order.tipo_pesagem)}
                </div>
                <div>
                  <span className="text-muted-foreground">Objeto:</span>{" "}
                  {formatOrderSubject(order.subject_type)}
                </div>
                <div>
                  <span className="text-muted-foreground">Natureza:</span>{" "}
                  {formatOrderNature(resolveOrderNature(order))}
                </div>
                <div>
                  <span className="text-muted-foreground">Solicitante:</span>{" "}
                  {formatPondaxisOrderCreator(order)}
                </div>
                <div>
                  <span className="text-muted-foreground">Previsão de pesagem:</span>{" "}
                  {formatDateTime(order.data_agendada)}
                </div>
                <div>
                  <span className="text-muted-foreground">Criada em:</span>{" "}
                  {formatDateTime(order.created_at)}
                </div>
                {order.contexto?.pedido_numero && (
                  <div>
                    <span className="text-muted-foreground">Código do pedido:</span>{" "}
                    <strong>{order.contexto.pedido_numero}</strong>
                  </div>
                )}
                {order.contexto?.placa && (
                  <div>
                    <span className="text-muted-foreground">Placa:</span>{" "}
                    <span className="font-mono">{order.contexto.placa}</span>
                  </div>
                )}
                {order.numero_documento_fiscal && (
                  <div>
                    <span className="text-muted-foreground">NF-e:</span>{" "}
                    {order.numero_documento_fiscal}
                  </div>
                )}
                {order.contexto?.peso_previsto_kg != null && (
                  <div>
                    <span className="text-muted-foreground">Peso previsto:</span>{" "}
                    {Number(order.contexto.peso_previsto_kg).toLocaleString("pt-BR")} kg
                  </div>
                )}
                {(order.contexto?.produto_nome || order.contexto?.produto_codigo) && (
                  <div>
                    <span className="text-muted-foreground">Produto:</span>{" "}
                    {order.contexto.produto_nome || order.contexto.produto_codigo}
                  </div>
                )}
                {(order.contexto?.lote_nome || order.contexto?.lote_codigo) && (
                  <div>
                    <span className="text-muted-foreground">Lote:</span>{" "}
                    {order.contexto.lote_nome || order.contexto.lote_codigo}
                  </div>
                )}
                {order.contexto?.observacoes && (
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground">Observações:</span>{" "}
                    {order.contexto.observacoes}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="flex items-center gap-1.5 font-semibold">
                  <History className="h-3.5 w-3.5" /> Histórico de Resultados
                </h4>
                {resultHistory.length === 0 ? (
                  <p className="rounded-sm border border-dashed p-3 text-muted-foreground">
                    Nenhum resultado apurado ainda.
                  </p>
                ) : (
                  resultHistory.map((h, idx) => (
                    <div
                      key={h.id ?? idx}
                      className="flex items-center justify-between rounded-sm border p-2"
                    >
                      <span>
                        Bruto: {h.peso_bruto_kg ?? "—"} kg · Tara: {h.peso_tara_kg ?? "—"} kg ·
                        Líquido: <strong>{h.peso_liquido_kg ?? "—"} kg</strong>
                      </span>
                      <span className="text-muted-foreground">{formatDateTime(h.created_at)}</span>
                    </div>
                  ))
                )}
              </div>

              {showOfficialMarks && (
                <div className="space-y-2">
                  <h4 className="flex items-center gap-1.5 font-semibold">
                    <Stamp className="h-3.5 w-3.5" /> Marcos Oficiais (Pesagem Múltipla)
                  </h4>
                  {officialMarks.length === 0 ? (
                    <p className="rounded-sm border border-dashed p-3 text-muted-foreground">
                      Nenhum marco oficial eleito.
                    </p>
                  ) : (
                    officialMarks.map((m) => (
                      <div key={m.id} className="rounded-sm border p-2">
                        <p className="font-medium">{m.justificativa}</p>
                        <p className="text-muted-foreground">
                          Entrada: {m.pesagem_entrada_id || "—"} · Saída:{" "}
                          {m.pesagem_saida_id || "—"}
                        </p>
                      </div>
                    ))
                  )}

                  {order.tipo_pesagem === "MULTIPLA" && (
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
                        onChange={(e) =>
                          setMarkForm({ ...markForm, pesagem_entrada_id: e.target.value })
                        }
                      />
                      <Input
                        placeholder="ID pesagem saída (opcional)"
                        className="h-8 text-xs rounded-sm"
                        value={markForm.pesagem_saida_id}
                        onChange={(e) =>
                          setMarkForm({ ...markForm, pesagem_saida_id: e.target.value })
                        }
                      />
                      <Input
                        required
                        placeholder="Justificativa do marco oficial *"
                        className="h-8 text-xs rounded-sm md:col-span-2"
                        value={markForm.justificativa}
                        onChange={(e) =>
                          setMarkForm({ ...markForm, justificativa: e.target.value })
                        }
                      />
                      <div className="md:col-span-2">
                        <Button
                          type="submit"
                          size="sm"
                          variant="outline"
                          className="rounded-sm text-xs"
                          disabled={createMark.isPending}
                        >
                          Eleger Marco Oficial
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter className="shrink-0 px-4 sm:px-6">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-sm text-xs"
            onClick={onClose}
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
