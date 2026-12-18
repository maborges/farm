"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Eye, Plus, RefreshCw, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  formatPondaxisOrderCreator,
  formatPondaxisOrderLabel,
  formatPondaxisOrderOrigin,
  formatPondaxisScaleType,
  formatPondaxisWeighingType,
  getPondaxisErrorMessage,
  toArray,
  toPaginated,
  type PondaxisConfig,
  type PondaxisOrder,
  type PondaxisStation,
} from "@/lib/pondaxis";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { CreateOrderDialog } from "./create-order-dialog";
import { CancelOrderDialog, RedirectStationDialog } from "./order-action-dialogs";
import { OrderDetailDialog } from "./order-detail-dialog";
import { OrderFiltersBar } from "./order-filters-bar";
import {
  EMPTY_ORDER_FILTERS,
  createInitialOrderFilters,
  extractLocalDateOnly,
  formatDateTime,
  formatOrderNature,
  formatOrderStatus,
  formatOrderSubject,
  getOrderStatusBadgeClass,
  hasActiveFilters,
  isOrderActiveStatus,
  resolveOrderNature,
  type OrderFilters,
} from "./order-utils";

export function TaraOrders() {
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<(string | null)[]>([]);
  const [draftFilters, setDraftFilters] = useState<OrderFilters>(createInitialOrderFilters);
  const [appliedFilters, setAppliedFilters] = useState<OrderFilters>(createInitialOrderFilters);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [redirectTarget, setRedirectTarget] = useState<PondaxisOrder | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PondaxisOrder | null>(null);

  const stationsQuery = useQuery({
    queryKey: ["tara-stations"],
    queryFn: async () =>
      toArray<PondaxisStation>(
        await apiFetch<unknown>("/integracoes/tara/stations", { suppressErrorLog: true })
      ),
    retry: false,
  });

  const configQuery = useQuery({
    queryKey: ["tara-config"],
    queryFn: () =>
      apiFetch<PondaxisConfig>("/integracoes/tara/config", { suppressErrorLog: true }),
    retry: false,
  });

  const singleServerStatus =
    appliedFilters.status.length === 1 ? appliedFilters.status[0] : "";

  const ordersQuery = useQuery({
    queryKey: ["tara-orders", cursor, singleServerStatus || "ALL"],
    queryFn: async () =>
      toPaginated<PondaxisOrder>(
        await apiFetch<unknown>("/integracoes/tara/orders", {
          params: {
            limit: 100,
            ...(cursor ? { cursor } : {}),
            ...(singleServerStatus ? { status: singleServerStatus } : {}),
          },
        })
      ),
  });

  const handleApplyFilters = () => {
    setCursor(null);
    setHistory([]);
    setAppliedFilters({
      dateField: draftFilters.dateField,
      dateFrom: draftFilters.dateFrom,
      dateTo: draftFilters.dateTo,
      status: [...draftFilters.status],
      nature: [...draftFilters.nature],
      subject: [...draftFilters.subject],
    });
  };

  const handleClearFilters = () => {
    setCursor(null);
    setHistory([]);
    setDraftFilters(EMPTY_ORDER_FILTERS);
    setAppliedFilters(EMPTY_ORDER_FILTERS);
  };

  const filteredItems = useMemo(() => {
    const items = toArray<PondaxisOrder>(ordersQuery.data?.items);
    return items.filter((row) => {
      if (
        appliedFilters.status.length > 0 &&
        !appliedFilters.status.includes((row.status || "").toUpperCase())
      ) {
        return false;
      }
      if (
        appliedFilters.nature.length > 0 &&
        (!resolveOrderNature(row) ||
          !appliedFilters.nature.includes(resolveOrderNature(row)!))
      ) {
        return false;
      }
      if (
        appliedFilters.subject.length > 0 &&
        (!row.subject_type ||
          !appliedFilters.subject.includes(row.subject_type.toUpperCase()))
      ) {
        return false;
      }
      if (appliedFilters.dateFrom || appliedFilters.dateTo) {
        const rawDate =
          appliedFilters.dateField === "created_at" ? row.created_at : row.data_agendada;
        const targetDate = extractLocalDateOnly(rawDate);
        if (!targetDate) return false;
        if (appliedFilters.dateFrom && targetDate < appliedFilters.dateFrom) return false;
        if (appliedFilters.dateTo && targetDate > appliedFilters.dateTo) return false;
      }
      return true;
    });
  }, [ordersQuery.data, appliedFilters]);

  const columns = useMemo<ColumnDef<PondaxisOrder>[]>(
    () => [
      {
        id: "ordem",
        header: "Ordem / Identificação",
        accessorFn: (row) =>
          [
            formatPondaxisOrderLabel(row),
            row.external_reference,
            row.referencia_externa,
            row.correlation_id,
            row.contexto?.placa,
            row.numero_documento_fiscal,
            row.contexto?.produto_codigo,
            row.contexto?.lote_codigo,
          ]
            .filter(Boolean)
            .join(" "),
        exportFormat: (_value, row) => formatPondaxisOrderLabel(row),
        cell: (_value, row) => (
          <div className="min-w-48 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{formatPondaxisOrderLabel(row)}</span>
              {row.contexto?.placa && (
                <Badge variant="outline" className="rounded-sm font-mono text-[11px]">
                  {row.contexto.placa}
                </Badge>
              )}
              {row.numero_documento_fiscal && (
                <Badge variant="outline" className="rounded-sm text-[11px]">
                  NF {row.numero_documento_fiscal}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Processo gerador: {formatPondaxisOrderOrigin(row)}
            </p>
          </div>
        ),
      },
      {
        id: "objeto",
        header: "Objeto",
        accessorFn: (row) => formatOrderSubject(row.subject_type),
        exportFormat: (_value, row) => formatOrderSubject(row.subject_type),
        cell: (_value, row) => (
          <span className="whitespace-nowrap text-xs">
            {formatOrderSubject(row.subject_type)}
          </span>
        ),
      },
      {
        id: "natureza",
        header: "Natureza",
        accessorFn: (row) => formatOrderNature(resolveOrderNature(row)),
        exportFormat: (_value, row) => formatOrderNature(resolveOrderNature(row)),
        cell: (_value, row) => (
          <span className="whitespace-nowrap text-xs">
            {formatOrderNature(resolveOrderNature(row))}
          </span>
        ),
      },
      {
        id: "operacao",
        header: "Balança / Pesagem",
        accessorFn: (row) =>
          `${formatPondaxisScaleType(row.contexto, row.subject_type)} · ${formatPondaxisWeighingType(
            row.tipo_pesagem
          )}`,
        cell: (_value, row) => (
          <div className="min-w-44 space-y-0.5 text-xs">
            <p>
              {formatPondaxisScaleType(row.contexto, row.subject_type)} ·{" "}
              {formatPondaxisWeighingType(row.tipo_pesagem)}
            </p>
            {(row.contexto?.produto_codigo ||
              row.contexto?.lote_codigo ||
              row.contexto?.safra_nome ||
              row.contexto?.talhao_nome ||
              ((row.external_reference || row.referencia_externa || "").startsWith(
                "agricola:romaneio:"
              ) &&
                (row.contexto?.commodity_nome || row.contexto?.produto_nome))) && (
              <p className="text-muted-foreground">
                {[
                  row.contexto?.produto_codigo ? `Produto: ${row.contexto.produto_codigo}` : null,
                  row.contexto?.lote_codigo ? `Lote: ${row.contexto.lote_codigo}` : null,
                  row.contexto?.safra_nome ? `Safra: ${row.contexto.safra_nome}` : null,
                  row.contexto?.talhao_nome ? `Talhão: ${row.contexto.talhao_nome}` : null,
                  (row.external_reference || row.referencia_externa || "").startsWith(
                    "agricola:romaneio:"
                  ) &&
                  (row.contexto?.commodity_nome || row.contexto?.produto_nome)
                    ? `Commodity: ${
                        row.contexto.commodity_nome || row.contexto.produto_nome
                      }${
                        row.contexto.commodity_codigo ? ` (${row.contexto.commodity_codigo})` : ""
                      }`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
        ),
      },
      {
        id: "data_agendada",
        header: "Previsão de pesagem",
        accessorFn: (row) => (row.data_agendada ? new Date(row.data_agendada).getTime() : 0),
        exportFormat: (_value, row) => formatDateTime(row.data_agendada),
        cell: (_value, row) => (
          <span className="whitespace-nowrap text-xs">{formatDateTime(row.data_agendada)}</span>
        ),
      },
      {
        id: "created_at",
        header: "Criada em",
        accessorFn: (row) => (row.created_at ? new Date(row.created_at).getTime() : 0),
        exportFormat: (_value, row) => formatDateTime(row.created_at),
        cell: (_value, row) => (
          <span className="whitespace-nowrap text-xs">{formatDateTime(row.created_at)}</span>
        ),
      },
      {
        id: "criado_por",
        header: "Solicitante",
        accessorFn: (row) => formatPondaxisOrderCreator(row),
        exportFormat: (_value, row) => formatPondaxisOrderCreator(row),
        cell: (_value, row) => (
          <span className="text-xs">{formatPondaxisOrderCreator(row)}</span>
        ),
      },
      {
        id: "status",
        header: "Status",
        accessorFn: (row) => formatOrderStatus(row.status),
        exportFormat: (_value, row) => formatOrderStatus(row.status),
        cell: (_value, row) => (
          <Badge
            variant="outline"
            className={`whitespace-nowrap rounded-sm text-xs ${getOrderStatusBadgeClass(
              row.status
            )}`}
          >
            {formatOrderStatus(row.status)}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        isActionColumn: true,
        exportable: false,
        sortable: false,
        cell: (_value, row) => (
          <div className="flex items-center justify-end gap-0">
            {isOrderActiveStatus(row.status) && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 rounded-sm border-0 p-0"
                  title="Redirecionar estação"
                  onClick={() => setRedirectTarget(row)}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 rounded-sm border-0 p-0 text-destructive hover:text-destructive"
                  title="Cancelar ordem"
                  onClick={() => setCancelTarget(row)}
                >
                  <XCircle className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 rounded-sm border-0 p-0 text-primary"
              title="Detalhes da ordem"
              onClick={() => setSelectedOrderId(row.id)}
            >
              <Eye className="h-3.5 w-3.5" />
            </Button>
          </div>
        ),
      },
    ],
    []
  );

  const showPaginationScopeNotice =
    Boolean(ordersQuery.data?.next_cursor) && hasActiveFilters(appliedFilters);

  return (
    <div className="space-y-6">
      <Card className="rounded-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Ordens de Pesagem (Pondaxis)</CardTitle>
            <CardDescription className="text-xs">
              Gerencie ordens agrícolas e pecuárias sincronizadas com a balança.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              onClick={() => ordersQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Atualizar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-sm gap-1.5 text-xs"
              onClick={() => setShowCreateDialog(true)}
            >
              <Plus className="h-3.5 w-3.5" /> Nova Ordem de Pesagem
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <OrderFiltersBar
            draftFilters={draftFilters}
            appliedFilters={appliedFilters}
            onDraftChange={setDraftFilters}
            onApply={handleApplyFilters}
            onClear={handleClearFilters}
          />

          {showPaginationScopeNotice && (
            <p className="text-[11px] text-muted-foreground">
              Existem mais páginas no Pondaxis; filtros avançados (natureza, objeto, data e
              múltiplos status) atuam sobre a página atual carregada.
            </p>
          )}

          {ordersQuery.isError ? (
            <Alert variant="destructive" className="rounded-sm">
              <AlertTitle>Falha na consulta de ordens</AlertTitle>
              <AlertDescription className="text-xs">
                {getPondaxisErrorMessage(ordersQuery.error)}
              </AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={filteredItems}
              columns={columns}
              isLoading={ordersQuery.isLoading}
              searchable
              searchPlaceholder="Buscar por placa, referência, NF, produto ou lote..."
              exportable
              exportFileName="ordens-balanca"
              emptyMessage="Nenhuma ordem encontrada para os filtros selecionados."
            />
          )}

          {(history.length > 0 || Boolean(ordersQuery.data?.next_cursor)) && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="rounded-sm text-xs"
                disabled={history.length === 0}
                onClick={() => {
                  setCursor(history.at(-1) ?? null);
                  setHistory(history.slice(0, -1));
                }}
              >
                Anterior
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-sm text-xs"
                disabled={!ordersQuery.data?.next_cursor}
                onClick={() => {
                  setHistory([...history, cursor]);
                  setCursor(ordersQuery.data?.next_cursor ?? null);
                }}
              >
                Próxima
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <CreateOrderDialog
        open={showCreateDialog}
        onOpenChange={setShowCreateDialog}
        stations={stationsQuery.data ?? []}
        config={configQuery.data}
        onCreated={() => {
          setCursor(null);
          setHistory([]);
        }}
      />

      <RedirectStationDialog
        order={redirectTarget}
        stations={stationsQuery.data ?? []}
        onClose={() => setRedirectTarget(null)}
      />

      <CancelOrderDialog
        order={cancelTarget}
        onClose={() => setCancelTarget(null)}
      />

      <OrderDetailDialog
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
      />
    </div>
  );
}
