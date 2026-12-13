"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, FilePlus2, History, Link2, RefreshCw, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  formatPondaxisOrderLabel,
  formatPondaxisScaleType,
  getPondaxisErrorMessage,
  type PondaxisConfig,
  type PondaxisOrder,
  type PondaxisReconciliationAudit,
  type PondaxisWeighing,
  toArray,
  toPaginated,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

export function PondaxisReconciliation() {
  const { toast } = useToast();
  const cache = useQueryClient();
  const [linkTarget, setLinkTarget] = useState<PondaxisWeighing | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [createTarget, setCreateTarget] = useState<PondaxisWeighing | null>(null);
  const [retroRef, setRetroRef] = useState("");
  const [auditOrderId, setAuditOrderId] = useState<string | null>(null);

  const configQuery = useQuery({
    queryKey: ["tara-config"],
    queryFn: () => apiFetch<PondaxisConfig>("/integracoes/tara/config", { suppressErrorLog: true }),
    retry: false,
  });

  const unlinkedQuery = useQuery({
    queryKey: ["tara-weighings-unlinked"],
    queryFn: async () => {
      const [naoRec, pendente] = await Promise.all([
        toPaginated<PondaxisWeighing>(
          await apiFetch<unknown>("/integracoes/tara/weighings", {
            params: { status: "NAO_RECONCILIADA", limit: 100 },
          })
        ),
        toPaginated<PondaxisWeighing>(
          await apiFetch<unknown>("/integracoes/tara/weighings", {
            params: { status: "PENDENTE_RECONCILIACAO", limit: 100 },
          })
        ),
      ]);
      const merged = new Map<string, PondaxisWeighing>();
      for (const item of [...naoRec.items, ...pendente.items]) {
        merged.set(item.id, item);
      }
      return Array.from(merged.values());
    },
  });

  const openOrdersQuery = useQuery({
    queryKey: ["tara-orders-open"],
    queryFn: async () =>
      toPaginated<PondaxisOrder>(
        await apiFetch<unknown>("/integracoes/tara/orders", {
          params: { status: "ABERTA", limit: 100 },
        })
      ),
  });

  const auditQuery = useQuery({
    queryKey: ["tara-reconciliation-audit", auditOrderId],
    queryFn: async () =>
      toArray<PondaxisReconciliationAudit>(
        await apiFetch<unknown>(`/integracoes/tara/orders/${encodeURIComponent(auditOrderId!)}/reconciliation-audit`)
      ),
    enabled: Boolean(auditOrderId),
  });

  const reconcileMutation = useMutation({
    mutationFn: ({
      weighingId,
      body,
    }: {
      weighingId: string;
      body: Record<string, unknown>;
    }) =>
      apiFetch(`/integracoes/tara/weighings/${encodeURIComponent(weighingId)}/reconcile`, {
        method: "POST",
        body,
      }),
    onSuccess: () => {
      setLinkTarget(null);
      setCreateTarget(null);
      setSelectedOrderId("");
      setRetroRef("");
      cache.invalidateQueries({ queryKey: ["tara-weighings-unlinked"] });
      cache.invalidateQueries({ queryKey: ["tara-weighings"] });
      toast({ title: "Conciliação registrada no Pondaxis." });
    },
    onError: (err) => {
      toast({
        title: "Falha ao conciliar pesagem",
        description: getPondaxisErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const queue = useMemo(() => toArray<PondaxisWeighing>(unlinkedQuery.data), [unlinkedQuery.data]);
  const openOrders = useMemo(() => toArray<PondaxisOrder>(openOrdersQuery.data?.items), [openOrdersQuery.data]);

  const columns: ColumnDef<PondaxisWeighing>[] = [
    {
      id: "peso_aferido_kg",
      header: "Peso / Placa",
      accessorFn: (row) => Number(row.peso_aferido_kg) || 0,
      cell: (_value, row) => {
        const placa = typeof row.contexto?.placa === "string" ? row.contexto.placa : null;
        return (
          <div className="flex items-center gap-2">
            <span className="font-semibold">{row.peso_aferido_kg} kg</span>
            {placa && (
              <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
                {placa}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      id: "subject_type",
      header: "Balança / Captura",
      accessorFn: (row) => `${formatPondaxisScaleType(row.contexto, row.subject_type)} · ${row.captured_via || "—"}`,
      cell: (_value, row) => (
        <span className="text-xs text-muted-foreground">
          {formatPondaxisScaleType(row.contexto, row.subject_type)} · {row.captured_via || "—"}
        </span>
      ),
    },
    {
      id: "captured_at",
      header: "Data/hora",
      accessorFn: (row) => new Date(row.captured_at || row.created_at || "").getTime() || 0,
      exportFormat: (_value, row) =>
        new Date(row.captured_at || row.created_at || "").toLocaleString("pt-BR"),
      cell: (_value, row) => (
        <span className="text-xs">
          {new Date(row.captured_at || row.created_at || "").toLocaleString("pt-BR")}
        </span>
      ),
    },
    {
      id: "reconciliation_status",
      header: "Status",
      accessorFn: (row) => row.reconciliation_status || "—",
      cell: (_value, row) => (
        <Badge variant="secondary" className="rounded-sm text-[11px]">
          {row.reconciliation_status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: (_value, row) => (
        <div className="flex items-center justify-end gap-0">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 border-0 text-primary"
            title="Vincular a Ordem Existente"
            onClick={() => {
              setLinkTarget(row);
              setSelectedOrderId(openOrders[0]?.id ?? "");
            }}
          >
            <Link2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 border-0 text-emerald-600"
            title="Gerar Ordem Retroativa"
            onClick={() => {
              setCreateTarget(row);
              setRetroRef(`RETRO-${row.id.slice(0, 8).toUpperCase()}`);
            }}
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 border-0 text-amber-600"
            title="Colocar em Análise"
            disabled={reconcileMutation.isPending}
            onClick={() =>
              reconcileMutation.mutate({
                weighingId: row.id,
                body: { status: "PENDENTE_RECONCILIACAO" },
              })
            }
          >
            <Clock className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 border-0 text-destructive"
            title="Rejeitar Pesagem"
            disabled={reconcileMutation.isPending}
            onClick={() =>
              reconcileMutation.mutate({
                weighingId: row.id,
                body: { status: "REJEITADA" },
              })
            }
          >
            <XCircle className="h-3.5 w-3.5" />
          </Button>
          {row.ordem_id && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 border-0 text-muted-foreground"
              title="Trilha de Auditoria"
              onClick={() => setAuditOrderId(row.ordem_id!)}
            >
              <History className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card className="rounded-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Fila de Conciliação de Pesagens Avulsas</CardTitle>
            <CardDescription className="text-xs">
              Pesagens realizadas offline na guarita ou curral sem ordem prévia (`NAO_RECONCILIADA` / `PENDENTE_RECONCILIACAO`).
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="rounded-sm gap-1.5 text-xs"
            onClick={() => unlinkedQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Atualizar Fila
          </Button>
        </CardHeader>

        <CardContent>
          {unlinkedQuery.isError ? (
            <Alert variant="destructive" className="rounded-sm">
              <AlertTitle>Falha ao carregar fila</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(unlinkedQuery.error)}</AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={queue}
              columns={columns}
              isLoading={unlinkedQuery.isLoading}
              searchPlaceholder="Buscar por placa, peso ou status..."
              exportFileName="conciliacao-pondaxis"
              emptyMessage="Nenhuma pesagem avulsa pendente de conciliação."
            />
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(linkTarget)} onOpenChange={(open) => !open && setLinkTarget(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Vincular Pesagem a Ordem Existente</DialogTitle>
            <DialogDescription>
              Selecione uma ordem aberta no Pondaxis para vincular esta pesagem.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Ordem Aberta</Label>
              <Select value={selectedOrderId} onValueChange={setSelectedOrderId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione uma ordem..." />
                </SelectTrigger>
                <SelectContent>
                  {openOrders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {formatPondaxisOrderLabel(o)} · {formatPondaxisScaleType(o.contexto, o.subject_type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setLinkTarget(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1 text-xs"
              disabled={!selectedOrderId || reconcileMutation.isPending}
              onClick={() =>
                linkTarget &&
                reconcileMutation.mutate({
                  weighingId: linkTarget.id,
                  body: { status: "VINCULADA", ordem_id: selectedOrderId },
                })
              }
            >
              <Check className="h-3.5 w-3.5" /> Confirmar Vínculo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(createTarget)} onOpenChange={(open) => !open && setCreateTarget(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Gerar Ordem Retroativa</DialogTitle>
            <DialogDescription>
              Cria uma nova ordem no Pondaxis e vincula automaticamente esta pesagem avulsa.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Referência Externa *</Label>
              <Input
                className="h-8 text-xs rounded-sm"
                value={retroRef}
                onChange={(e) => setRetroRef(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setCreateTarget(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1 text-xs"
              disabled={!retroRef.trim() || reconcileMutation.isPending}
              onClick={() =>
                createTarget &&
                reconcileMutation.mutate({
                  weighingId: createTarget.id,
                  body: {
                    status: "CRIAR_ORDEM",
                    ordem: {
                      client_system: configQuery.data?.client_system || "DeepFarms",
                      client_tenant_id: configQuery.data?.client_tenant_id || configQuery.data?.tenant_id || "default",
                      external_reference: retroRef.trim(),
                      subject_type: createTarget.subject_type === "ANIMAL" ? "ANIMAL" : "VEICULO",
                      tipo_pesagem: "UNICA",
                      contexto: createTarget.contexto ?? {},
                    },
                  },
                })
              }
            >
              <Check className="h-3.5 w-3.5" /> Criar e Vincular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(auditOrderId)} onOpenChange={(open) => !open && setAuditOrderId(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Trilha de Auditoria de Conciliação</DialogTitle>
            <DialogDescription>Histórico de ações de conciliação da ordem.</DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6">
          {auditQuery.isLoading ? (
            <Skeleton className="h-20 w-full" />
          ) : toArray<PondaxisReconciliationAudit>(auditQuery.data).length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhum registro de auditoria encontrado.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {toArray<PondaxisReconciliationAudit>(auditQuery.data).map((a, i) => (
                <div key={a.id ?? i} className="rounded-sm border p-2">
                  <p className="font-medium">{a.acao || a.status || "Evento"}</p>
                  {a.observacao && <p className="text-muted-foreground">{a.observacao}</p>}
                  <p className="text-muted-foreground">{a.created_at ? new Date(a.created_at).toLocaleString("pt-BR") : ""}</p>
                </div>
              ))}
            </div>
          )}
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setAuditOrderId(null)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
