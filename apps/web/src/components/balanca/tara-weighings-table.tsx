"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  getPondaxisErrorMessage,
  type PondaxisAxleGroup,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type UnknownRecord = Record<string, unknown>;

const pesoFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

const dataHoraFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numericValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatPeso(value: unknown): string {
  const parsed = numericValue(value);
  return parsed === null ? "—" : `${pesoFormatter.format(parsed)} kg`;
}

function formatDataHora(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dataHoraFormatter.format(date);
}

function readContextString(ctx: UnknownRecord | null | undefined, path: string[]): string | null {
  let curr: unknown = ctx;
  for (const key of path) {
    if (!isRecord(curr)) return null;
    curr = curr[key];
  }
  return asText(curr);
}

function codeDescription(row: PondaxisWeighing): string {
  const ctx = row.contexto;
  return (
    readContextString(ctx, ["carga", "produto_codigo"]) ??
    readContextString(ctx, ["produto_codigo"]) ??
    readContextString(ctx, ["animal", "lote"]) ??
    readContextString(ctx, ["descricao"]) ??
    row.etapa ??
    row.subject_type ??
    "Pesagem"
  );
}

function rowTimestamp(row: PondaxisWeighing): string {
  return row.captured_at || row.created_at || "";
}

function reconciliationBadgeVariant(status?: string | null): "default" | "secondary" | "destructive" | "outline" {
  if (status === "VINCULADA") return "default";
  if (status === "REJEITADA") return "destructive";
  if (status === "NAO_RECONCILIADA" || status === "PENDENTE_RECONCILIACAO") return "outline";
  return "secondary";
}

export function TaraWeighingsTable() {
  const [statusFilter, setStatusFilter] = useState("");
  const [captureFilter, setCaptureFilter] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedWeighing, setSelectedWeighing] = useState<PondaxisWeighing | null>(null);

  const weighingsQuery = useQuery({
    queryKey: ["tara-weighings", statusFilter],
    queryFn: async () =>
      toPaginated<PondaxisWeighing>(
        await apiFetch<unknown>("/integracoes/tara/weighings", {
          params: { limit: 100, ...(statusFilter ? { status: statusFilter } : {}) },
        })
      ),
  });

  const filteredData = useMemo(() => {
    const rows = toArray<PondaxisWeighing>(weighingsQuery.data?.items);
    const term = searchFilter.trim().toLowerCase();
    return rows.filter((row) => {
      if (captureFilter && row.captured_via !== captureFilter) return false;
      const ts = rowTimestamp(row);
      if (dateFrom && ts && ts.slice(0, 10) < dateFrom) return false;
      if (dateTo && ts && ts.slice(0, 10) > dateTo) return false;
      if (!term) return true;
      const ctx = row.contexto;
      const haystack = [
        row.id,
        row.local_id,
        row.ordem_id,
        readContextString(ctx, ["placa"]),
        readContextString(ctx, ["identificacao_automatica", "lpr_placa"]),
        readContextString(ctx, ["carga", "produto_codigo"]),
        readContextString(ctx, ["animal", "lote"]),
        readContextString(ctx, ["animal", "brinco_sisbov"]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [weighingsQuery.data, captureFilter, searchFilter, dateFrom, dateTo]);

  const columns: ColumnDef<PondaxisWeighing>[] = [
    {
      id: "descricao_codigo",
      header: "Produto / Lote",
      accessorFn: codeDescription,
      exportFormat: (_value, row) => `${codeDescription(row)} (${row.local_id || row.id})`,
      cell: (_value, row) => {
        const placa =
          readContextString(row.contexto, ["placa"]) ??
          readContextString(row.contexto, ["identificacao_automatica", "lpr_placa"]);
        return (
          <div className="flex min-w-40 flex-col">
            <span className="font-medium">{codeDescription(row)}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {placa ? `${placa} · ` : ""}
              {row.local_id || row.id.slice(0, 8)}
            </span>
          </div>
        );
      },
    },
    {
      id: "captured_at",
      header: "Data/hora",
      accessorFn: (row) => new Date(rowTimestamp(row)).getTime() || 0,
      exportFormat: (_value, row) => formatDataHora(rowTimestamp(row)),
      cell: (_value, row) => formatDataHora(rowTimestamp(row)),
    },
    {
      id: "peso_aferido_kg",
      header: "Peso aferido",
      accessorFn: (row) => numericValue(row.peso_aferido_kg),
      exportFormat: (_value, row) => formatPeso(row.peso_aferido_kg),
      cell: (_value, row) => formatPeso(row.peso_aferido_kg),
    },
    {
      id: "peso_tara_kg",
      header: "Tara",
      accessorFn: (row) => numericValue(row.peso_tara_kg),
      exportFormat: (_value, row) => formatPeso(row.peso_tara_kg),
      cell: (_value, row) => formatPeso(row.peso_tara_kg),
    },
    {
      id: "captured_via",
      header: "Captura",
      accessorFn: (row) => row.captured_via ?? "—",
      cell: (_value, row) => (
        <Badge variant="outline" className="rounded-sm text-[11px]">
          {row.captured_via || "—"}
        </Badge>
      ),
    },
    {
      id: "reconciliation_status",
      header: "Conciliação",
      accessorFn: (row) => row.reconciliation_status ?? "—",
      cell: (_value, row) => (
        <Badge variant={reconciliationBadgeVariant(row.reconciliation_status)} className="rounded-sm text-[11px]">
          {row.reconciliation_status || "—"}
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
            title="Ver romaneio / detalhes"
            onClick={() => setSelectedWeighing(row)}
          >
            <Eye className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  const ctx = selectedWeighing?.contexto;
  const carga = isRecord(ctx?.carga) ? ctx.carga : null;
  const descontos = carga && isRecord(carga.descontos) ? carga.descontos : null;
  const animal = isRecord(ctx?.animal) ? ctx.animal : null;
  const eixos = isRecord(ctx?.pesagem_eixos) ? ctx.pesagem_eixos : null;
  const autoId = isRecord(ctx?.identificacao_automatica) ? ctx.identificacao_automatica : null;
  const axleGroups = eixos ? toArray<PondaxisAxleGroup>(eixos.grupos) : [];

  return (
    <>
      <Card className="rounded-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Pesagens & Romaneios (Pondaxis)</CardTitle>
            <CardDescription className="text-xs">
              Consulta de pesagens com classificação de carga, lote animal, LPR/UHF e conformidade CONTRAN.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="rounded-sm gap-1.5 text-xs"
            onClick={() => weighingsQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Atualizar
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-5">
            <Input
              placeholder="Placa, produto, lote, brinco..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="h-8 text-xs rounded-sm"
            />
            <Select
              value={captureFilter || "__ALL__"}
              onValueChange={(v) => setCaptureFilter(v === "__ALL__" ? "" : v)}
            >
              <SelectTrigger aria-label="Filtrar por modo de captura">
                <SelectValue placeholder="Todas as capturas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__ALL__">Todas as capturas</SelectItem>
                <SelectItem value="SERIAL">Serial</SelectItem>
                <SelectItem value="REDE">Rede</SelectItem>
                <SelectItem value="BLUETOOTH">Bluetooth</SelectItem>
                <SelectItem value="MANUAL">Manual</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={statusFilter || "__ALL__"}
              onValueChange={(v) => setStatusFilter(v === "__ALL__" ? "" : v)}
            >
              <SelectTrigger aria-label="Filtrar por conciliação">
                <SelectValue placeholder="Todos os status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__ALL__">Todos os status</SelectItem>
                <SelectItem value="VINCULADA">Vinculada</SelectItem>
                <SelectItem value="NAO_RECONCILIADA">Não reconciliada</SelectItem>
                <SelectItem value="PENDENTE_RECONCILIACAO">Pendente</SelectItem>
                <SelectItem value="REJEITADA">Rejeitada</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="date"
              aria-label="Data inicial"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-8 text-xs rounded-sm"
            />
            <Input
              type="date"
              aria-label="Data final"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-8 text-xs rounded-sm"
            />
          </div>

          {weighingsQuery.isError ? (
            <Alert variant="destructive" className="rounded-sm">
              <AlertTitle>Falha na consulta</AlertTitle>
              <AlertDescription className="text-xs">{getPondaxisErrorMessage(weighingsQuery.error)}</AlertDescription>
            </Alert>
          ) : (
            <DataTable
              data={filteredData}
              columns={columns}
              isLoading={weighingsQuery.isLoading}
              searchPlaceholder="Filtrar na tabela..."
              exportFileName="pesagens-pondaxis"
              emptyMessage="Nenhuma pesagem encontrada."
            />
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(selectedWeighing)} onOpenChange={(open) => !open && setSelectedWeighing(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-3xl gap-0 rounded-sm p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>Detalhe / Romaneio da Pesagem</DialogTitle>
            <DialogDescription>
              {selectedWeighing ? `${formatDataHora(rowTimestamp(selectedWeighing))} · ${selectedWeighing.id}` : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="px-4 py-4 sm:px-6">
          {selectedWeighing && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 rounded-sm border p-3">
                <div>
                  <span className="text-muted-foreground block">Peso Aferido / Bruto</span>
                  <strong className="text-sm">{formatPeso(selectedWeighing.peso_aferido_kg)}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Tara</span>
                  <strong className="text-sm">{formatPeso(selectedWeighing.peso_tara_kg)}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Peso Líquido Corrigido</span>
                  <strong className="text-sm text-emerald-600">
                    {formatPeso(descontos?.peso_liquido_corrigido_kg ?? selectedWeighing.peso_aferido_kg)}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Captura / Conciliação</span>
                  <span>{selectedWeighing.captured_via || "—"} · {selectedWeighing.reconciliation_status || "—"}</span>
                </div>
              </div>

              {carga && (
                <div className="rounded-sm border p-3 space-y-2">
                  <h4 className="font-semibold">Classificação de Carga & Sacaria</h4>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div>Produto: <strong>{asText(carga.produto_codigo) ?? "—"}</strong></div>
                    <div>Sacaria: <strong>{asText(carga.sacaria_codigo) ?? "—"}</strong> ({String(carga.quantidade_sacaria ?? 0)})</div>
                    <div>Tara Sacaria: <strong>{formatPeso(descontos?.tara_sacaria_kg)}</strong></div>
                    <div>Umidade: <strong>{descontos?.umidade_percentual !== undefined ? `${descontos.umidade_percentual}%` : "—"}</strong></div>
                    <div>Impureza: <strong>{descontos?.impureza_percentual !== undefined ? `${descontos.impureza_percentual}%` : "—"}</strong></div>
                    <div>Avariados: <strong>{descontos?.avariados_percentual !== undefined ? `${descontos.avariados_percentual}%` : "—"}</strong></div>
                  </div>
                </div>
              )}

              {animal && (
                <div className="rounded-sm border p-3 space-y-2">
                  <h4 className="font-semibold">Manejo Animal ({asText(animal.modo_captura) ?? "ANIMAL"})</h4>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                    <div>Brinco SISBOV: <strong>{asText(animal.brinco_sisbov) ?? "—"}</strong></div>
                    <div>RFID FDX: <strong>{asText(animal.rfid_fdx) ?? "—"}</strong></div>
                    <div>Lote: <strong>{asText(animal.lote) ?? "—"}</strong></div>
                    <div>Categoria: <strong>{asText(animal.categoria) ?? "—"}</strong></div>
                    <div>Cabeças: <strong>{animal.quantidade_cabecas !== undefined ? String(animal.quantidade_cabecas) : "—"}</strong></div>
                    <div>Peso Médio/Cab: <strong>{formatPeso(animal.peso_medio_cabeca_kg)}</strong></div>
                  </div>
                </div>
              )}

              {eixos && (
                <div className="rounded-sm border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold">
                      Conformidade CONTRAN / Lei da Balança ({asText(eixos.perfil_nome) ?? asText(eixos.perfil_codigo) ?? "Eixos"})
                    </h4>
                    <Badge variant={eixos.conforme_contran ? "default" : "destructive"} className="rounded-sm text-[11px]">
                      {eixos.conforme_contran ? "CONFORME" : "EXCESSO DETECTADO"}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div>PBT Medido: <strong>{formatPeso(eixos.pbt_medido_kg)}</strong></div>
                    <div>Limite Legal: <strong>{formatPeso(eixos.pbt_limite_kg)}</strong></div>
                    <div>Com Tolerância: <strong>{formatPeso(eixos.pbt_tolerancia_kg)}</strong></div>
                    <div>Excesso PBT: <strong>{formatPeso(eixos.pbt_excesso_kg)}</strong></div>
                  </div>
                  {axleGroups.length > 0 && (
                    <Table className="mt-2 text-xs">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Grupo</TableHead>
                          <TableHead>Tipo</TableHead>
                          <TableHead>Medido</TableHead>
                          <TableHead>Limite + Tol.</TableHead>
                          <TableHead>Excesso</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {axleGroups.map((g) => (
                          <TableRow key={g.indice}>
                            <TableCell>{g.descricao}</TableCell>
                            <TableCell>{g.tipo_eixo}</TableCell>
                            <TableCell>{formatPeso(g.peso_kg)}</TableCell>
                            <TableCell>{formatPeso(g.limite_tolerancia_kg)}</TableCell>
                            <TableCell>{formatPeso(g.excesso_kg)}</TableCell>
                            <TableCell>
                              <Badge
                                variant={g.status === "OK" ? "default" : g.status === "TOLERANCIA" ? "secondary" : "destructive"}
                                className="rounded-sm text-[10px]"
                              >
                                {g.status}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              )}

              {autoId && (
                <div className="rounded-sm border p-3 space-y-1">
                  <h4 className="font-semibold">Identificação Automática (Guarita)</h4>
                  <div className="flex flex-wrap gap-4">
                    <span>Placa LPR/OCR: <strong className="font-mono">{asText(autoId.lpr_placa) ?? "—"}</strong></span>
                    <span>Confiança LPR: <strong>{autoId.lpr_confianca !== undefined ? `${autoId.lpr_confianca}%` : "—"}</strong></span>
                    <span>Tag UHF EPC: <strong className="font-mono">{asText(autoId.uhf_epc) ?? "—"}</strong></span>
                  </div>
                </div>
              )}
            </div>
          )}
          </DialogBody>
          <DialogFooter className="shrink-0 px-4 sm:px-6">
            <Button size="sm" variant="outline" className="rounded-sm text-xs" onClick={() => setSelectedWeighing(null)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
