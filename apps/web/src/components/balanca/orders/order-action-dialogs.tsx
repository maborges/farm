"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Loader2, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  filterCompatibleStations,
  formatPondaxisOrderLabel,
  getPondaxisErrorMessage,
  type PondaxisOrder,
  type PondaxisStation,
} from "@/lib/pondaxis";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { isOrderInProgressStatus } from "./order-utils";

interface RedirectStationDialogProps {
  order: PondaxisOrder | null;
  stations: PondaxisStation[];
  onClose: () => void;
}

export function RedirectStationDialog({
  order,
  stations,
  onClose,
}: RedirectStationDialogProps) {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [stationId, setStationId] = useState("");

  const redirectStation = useMutation({
    mutationFn: ({ orderId, estacaoId }: { orderId: string; estacaoId: string | null }) =>
      apiFetch(`/integracoes/tara/orders/${encodeURIComponent(orderId)}/station`, {
        method: "PATCH",
        body: { estacao_id: estacaoId },
      }),
    onSuccess: () => {
      setStationId("");
      onClose();
      cache.invalidateQueries({ queryKey: ["tara-orders"] });
      toast({ title: "Ordem redirecionada para a nova estação." });
    },
    onError: (err) => {
      toast({
        title: "Não foi possível redirecionar estação",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const currentStationId =
    typeof order?.contexto?.estacao_id === "string" ? order.contexto.estacao_id : null;
  const currentStation = currentStationId
    ? stations.find((st) => st.id === currentStationId)
    : undefined;

  const compatibleStations = order
    ? filterCompatibleStations(
        stations,
        order.contexto?.tipo_balanca ||
          (order.subject_type === "ANIMAL"
            ? "CURRAL"
            : order.subject_type === "PRODUTO" || order.subject_type === "VOLUME"
              ? "ESTOQUE"
              : "RODOVIARIA"),
        order.contexto?.peso_previsto_kg ?? null,
        Boolean(order.contexto?.fracionado)
      )
    : [];

  return (
    <Dialog open={Boolean(order)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md gap-0 rounded-sm p-0">
        <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
          <DialogTitle>Redirecionar Estação</DialogTitle>
          <DialogDescription>{order ? formatPondaxisOrderLabel(order) : ""}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3 px-4 py-4 sm:px-6">
          {currentStation && (
            <p className="text-xs text-muted-foreground">
              Estação atual:{" "}
              <strong>{currentStation.nome || currentStation.codigo || currentStation.id}</strong>
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Nova estação compatível
            </Label>
            <Select
              value={stationId || "__AUTO__"}
              onValueChange={(v) => setStationId(v === "__AUTO__" ? "" : v)}
            >
              <SelectTrigger className="h-8 text-xs rounded-sm">
                <SelectValue placeholder="Liberar para qualquer estação compatível" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__AUTO__">Qualquer estação compatível</SelectItem>
                {compatibleStations.map((st) => (
                  <SelectItem key={st.id} value={st.id}>
                    {st.nome || st.codigo || "Estação"}
                    {st.capacidade_maxima_kg != null
                      ? ` (${Number(st.capacidade_maxima_kg).toLocaleString("pt-BR")} kg)`
                      : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </DialogBody>
        <DialogFooter className="shrink-0 px-4 sm:px-6">
          <Button
            size="sm"
            variant="outline"
            className="rounded-sm text-xs"
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="rounded-sm gap-1 text-xs"
            disabled={redirectStation.isPending}
            onClick={() =>
              order &&
              redirectStation.mutate({
                orderId: order.id,
                estacaoId: stationId || null,
              })
            }
          >
            {redirectStation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowLeftRight className="h-3.5 w-3.5" />
            )}
            Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface CancelOrderDialogProps {
  order: PondaxisOrder | null;
  onClose: () => void;
}

export function CancelOrderDialog({ order, onClose }: CancelOrderDialogProps) {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const [abortInProgress, setAbortInProgress] = useState(false);

  const cancelOrder = useMutation({
    mutationFn: ({
      orderId,
      cancelMotivo,
      abort,
    }: {
      orderId: string;
      cancelMotivo: string;
      abort: boolean;
    }) =>
      apiFetch(`/integracoes/tara/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        body: {
          ...(cancelMotivo.trim() ? { motivo: cancelMotivo.trim() } : {}),
          abort_in_progress: abort,
        },
      }),
    onSuccess: () => {
      setMotivo("");
      setAbortInProgress(false);
      onClose();
      cache.invalidateQueries({ queryKey: ["tara-orders"] });
      toast({ title: "Ordem cancelada no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Não foi possível cancelar a ordem",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const isInProgress = isOrderInProgressStatus(order?.status);

  return (
    <Dialog open={Boolean(order)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md gap-0 rounded-sm p-0">
        <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
          <DialogTitle>Cancelar Ordem de Pesagem</DialogTitle>
          <DialogDescription>{order ? formatPondaxisOrderLabel(order) : ""}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3 px-4 py-4 sm:px-6">
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="cancel-motivo"
              className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
            >
              Motivo do cancelamento (opcional)
            </Label>
            <Input
              id="cancel-motivo"
              maxLength={500}
              placeholder="Ex.: Caminhão não compareceu / pedido cancelado"
              className="h-8 text-xs rounded-sm"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
          {isInProgress && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="cancel-abort"
                checked={abortInProgress}
                onCheckedChange={(checked) => setAbortInProgress(Boolean(checked))}
              />
              <Label htmlFor="cancel-abort" className="cursor-pointer text-xs">
                Abortar pesagem já em andamento (preserva capturas intermediárias)
              </Label>
            </div>
          )}
        </DialogBody>
        <DialogFooter className="shrink-0 px-4 sm:px-6">
          <Button
            size="sm"
            variant="outline"
            className="rounded-sm text-xs"
            onClick={onClose}
          >
            Voltar
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="rounded-sm gap-1 border-destructive/40 text-xs text-destructive hover:bg-destructive/10"
            disabled={cancelOrder.isPending}
            onClick={() =>
              order &&
              cancelOrder.mutate({
                orderId: order.id,
                cancelMotivo: motivo,
                abort: isInProgress ? abortInProgress : false,
              })
            }
          >
            {cancelOrder.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <XCircle className="h-3.5 w-3.5" />
            )}
            Confirmar Cancelamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
