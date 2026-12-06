"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Check,
  CircleDashed,
  Copy,
  Database,
  FileText,
  LandPlot,
  Layers,
  Map as MapIcon,
  MapPinned,
  RefreshCw,
  Search,
  ShieldCheck,
  Trees,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import {
  useVisaoFundiaria,
  useVisaoTerritorial,
  type AreaOperacionalResumo,
  type DocumentoFundiarioResumo,
  type ExploracaoRuralResumo,
  type ImovelFundiarioResumo,
  type MatriculaFundiariaResumo,
  type VinculoTerritorialResumo,
} from "@/lib/hooks/use-territorial-visao";
import { cn } from "@/lib/utils";

const TIPO_AREA_MAP: Record<string, string> = {
  AREA_RURAL: "Área Rural",
  INFRAESTRUTURA: "Infraestrutura",
  GLEBA: "Gleba",
  TALHAO: "Talhão",
  AREA_AMBIENTAL: "Área Ambiental",
  AREA_OPERACIONAL: "Área Operacional",
  PIQUETE: "Piquete",
  ZONA_MANEJO: "Zona de Manejo",
  SUBTALHAO: "Subtalhão",
  APP: "Área de Preservação (APP)",
  RESERVA_LEGAL: "Reserva Legal",
  SEDE: "Sede",
  ARMAZEM: "Armazém",
  CURRAL: "Curral",
  OUTROS: "Outros",
  FAZENDA: "Fazenda",
  RETIRO: "Retiro",
  PASTO: "Pasto",
  RESERVA: "Reserva Legal",
};

const AREA_COLOR_PALETTE = [
  "bg-emerald-600 dark:bg-emerald-500",
  "bg-teal-600 dark:bg-teal-500",
  "bg-amber-600 dark:bg-amber-500",
  "bg-lime-600 dark:bg-lime-500",
  "bg-stone-500 dark:bg-stone-400",
  "bg-cyan-600 dark:bg-cyan-500",
];

function toNumber(value?: string | number | null): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function fmtArea(value?: string | number | null): string {
  const n = toNumber(value);
  return n !== null ? `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ha` : "—";
}

function fmtPercent(value?: string | number | null): string {
  const n = toNumber(value);
  return n !== null ? `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—";
}

function fmtCurrency(value?: string | number | null): string {
  const n = toNumber(value);
  return n !== null
    ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";
}

function fmtDate(value?: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString("pt-BR");
}

function formatEnumLabel(value?: string | null): string {
  if (!value) return "—";
  return value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function formatTipoArea(tipo?: string | null): string {
  if (!tipo) return "—";
  const upper = tipo.toUpperCase();
  return TIPO_AREA_MAP[upper] || formatEnumLabel(tipo);
}

function sumAreas(values: Array<string | number | null | undefined>): number {
  return values.reduce<number>((acc, val) => {
    const n = toNumber(val);
    return n !== null ? acc + n : acc;
  }, 0);
}

function CopyableCode({ value, label }: { value?: string | null; label?: string }) {
  const [copied, setCopied] = useState(false);

  if (!value) {
    return <span className="text-sm text-muted-foreground">—</span>;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(label ? `${label} copiado` : "Código copiado");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Não foi possível copiar para a área de transferência");
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-foreground">
      <span className="truncate">{value}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleCopy}
        className="h-6 w-6 shrink-0 rounded-sm p-0 text-muted-foreground hover:text-foreground"
        aria-label={label ? `Copiar ${label}` : "Copiar código"}
        title="Copiar"
      >
        {copied ? <Check className="size-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="size-3" />}
      </Button>
    </span>
  );
}

function SourceBadge({ label }: { label: string }) {
  return (
    <Badge variant="outline" className="rounded-sm text-[10px] font-medium uppercase tracking-wide">
      {label}
    </Badge>
  );
}

function RelationBadge({ children }: { children: ReactNode }) {
  return (
    <Badge variant="secondary" className="rounded-sm text-[10px] font-medium uppercase">
      {children}
    </Badge>
  );
}

function SpecItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

function RelationMeta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-sm border bg-muted/20 px-2.5 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-medium tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function SectionCard({
  icon,
  title,
  description,
  headerAction,
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="rounded-sm shadow-sm">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-primary">{icon}</span>
            <CardTitle className="text-base">{title}</CardTitle>
          </div>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

function LoadingState() {
  return (
    <div className="space-y-6 p-6">
      <Skeleton className="h-10 w-80 rounded-sm" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-sm" />
        ))}
      </div>
      <Skeleton className="h-10 w-full max-w-md rounded-sm" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-sm" />
        <Skeleton className="h-64 rounded-sm" />
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="space-y-4 p-6">
      <Alert variant="destructive" className="rounded-sm">
        <AlertTriangle className="size-4" />
        <AlertDescription>{message}</AlertDescription>
      </Alert>
      <Button variant="outline" size="sm" className="rounded-sm gap-2" onClick={onRetry}>
        <RefreshCw className="size-4" /> Tentar novamente
      </Button>
    </div>
  );
}

interface KpiTileItem {
  label: string;
  value: string;
  hint: string;
  icon: ReactNode;
}

function KpiStrip({ items }: { items: KpiTileItem[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="flex items-start justify-between gap-3 rounded-sm border bg-card p-4 shadow-xs"
        >
          <div className="min-w-0 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {item.label}
            </p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {item.value}
            </p>
            <p className="truncate text-xs text-muted-foreground">{item.hint}</p>
          </div>
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-sm border border-primary/15 bg-primary/10 text-primary">
            {item.icon}
          </span>
        </div>
      ))}
    </div>
  );
}

function StatGrid({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <Card key={item.label} className="rounded-sm shadow-sm">
          <CardContent className="pt-6">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              {item.label}
            </p>
            <p className="mt-2 text-lg font-semibold tabular-nums text-foreground">{item.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function AreaDistributionBar({ areas }: { areas: AreaOperacionalResumo[] }) {
  const breakdown = useMemo(() => {
    const byType = new Map<string, number>();
    let total = 0;

    for (const area of areas) {
      const ha = toNumber(area.area_hectares);
      if (ha !== null && ha > 0) {
        const label = formatTipoArea(area.tipo);
        byType.set(label, (byType.get(label) ?? 0) + ha);
        total += ha;
      }
    }

    if (total <= 0) return null;

    const segments = Array.from(byType.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, hectares], index) => ({
        label,
        hectares,
        percent: (hectares / total) * 100,
        colorClass: AREA_COLOR_PALETTE[index % AREA_COLOR_PALETTE.length],
      }));

    return { total, segments };
  }, [areas]);

  if (!breakdown) return null;

  return (
    <div className="space-y-3 rounded-sm border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Composição da Área Operacional</h3>
          <p className="text-xs text-muted-foreground">
            Distribuição por tipo de área com superfície informada
          </p>
        </div>
        <span className="text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
          {fmtArea(breakdown.total)}
        </span>
      </div>

      <div className="flex h-3 w-full overflow-hidden rounded-sm bg-muted">
        {breakdown.segments.map((seg) => (
          <div
            key={seg.label}
            className={cn("h-full transition-all", seg.colorClass)}
            style={{ width: `${Math.max(seg.percent, 1.5)}%` }}
            title={`${seg.label}: ${fmtArea(seg.hectares)} (${fmtPercent(seg.percent)})`}
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {breakdown.segments.map((seg) => (
          <div key={seg.label} className="flex items-center gap-2 text-xs">
            <span className={cn("size-2.5 shrink-0 rounded-xs", seg.colorClass)} />
            <span className="font-medium text-foreground">{seg.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {fmtArea(seg.hectares)} ({fmtPercent(seg.percent)})
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AreasOperacionaisTable({ areas }: { areas: AreaOperacionalResumo[] }) {
  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState<string>("ALL");

  const tiposDisponiveis = useMemo(() => {
    const set = new Set<string>();
    for (const area of areas) {
      if (area.tipo) set.add(area.tipo);
    }
    return Array.from(set);
  }, [areas]);

  const filteredAreas = useMemo(() => {
    const term = search.trim().toLowerCase();
    return areas.filter((area) => {
      if (selectedType !== "ALL" && area.tipo !== selectedType) return false;
      if (!term) return true;
      const tipoLabel = formatTipoArea(area.tipo).toLowerCase();
      return (
        area.nome.toLowerCase().includes(term) ||
        (area.codigo?.toLowerCase().includes(term) ?? false) ||
        tipoLabel.includes(term)
      );
    });
  }, [areas, search, selectedType]);

  const totalFilteredHa = useMemo(
    () => sumAreas(filteredAreas.map((a) => a.area_hectares)),
    [filteredAreas],
  );

  if (areas.length === 0) {
    return (
      <EmptyState
        icon={<LandPlot />}
        title="Sem áreas operacionais"
        description="Não há áreas operacionais agregadas para esta propriedade."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por nome, código ou tipo..."
            className="pl-8 text-xs"
            aria-label="Filtrar áreas operacionais"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSelectedType("ALL")}
            className={cn(
              "h-7 rounded-sm text-xs",
              selectedType === "ALL" && "border-primary bg-primary/10 text-primary",
            )}
          >
            Todas ({areas.length})
          </Button>
          {tiposDisponiveis.map((tipo) => (
            <Button
              key={tipo}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedType(tipo)}
              className={cn(
                "h-7 rounded-sm text-xs",
                selectedType === tipo && "border-primary bg-primary/10 text-primary",
              )}
            >
              {formatTipoArea(tipo)}
            </Button>
          ))}
        </div>
      </div>

      {filteredAreas.length === 0 ? (
        <EmptyState
          icon={<Search />}
          title="Nenhuma área encontrada"
          description="Ajuste o termo de busca ou o filtro de tipo para visualizar as áreas."
          action={{
            label: "Limpar filtros",
            onClick: () => {
              setSearch("");
              setSelectedType("ALL");
            },
          }}
        />
      ) : (
        <div className="rounded-sm border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Área</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Código</TableHead>
                <TableHead className="text-right">Superfície</TableHead>
                <TableHead className="text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredAreas.map((area) => (
                <TableRow key={area.id}>
                  <TableCell className="font-medium text-foreground">{area.nome}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="rounded-sm text-[11px] font-normal">
                      {formatTipoArea(area.tipo)}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {area.codigo || "—"}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {fmtArea(area.area_hectares)}
                  </TableCell>
                  <TableCell className="text-right">
                    <StatusBadge status={area.ativo ? "ativo" : "inativo"} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between border-t bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span>
              Exibindo <strong className="text-foreground">{filteredAreas.length}</strong> de{" "}
              <strong className="text-foreground">{areas.length}</strong> áreas
            </span>
            <span className="tabular-nums">
              Total filtrado: <strong className="text-foreground">{fmtArea(totalFilteredHa)}</strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function ExploracoesTable({ exploracoes }: { exploracoes: ExploracaoRuralResumo[] }) {
  if (exploracoes.length === 0) {
    return (
      <EmptyState
        icon={<Layers />}
        title="Sem explorações rurais"
        description="Nenhuma exploração foi vinculada a esta propriedade."
      />
    );
  }

  return (
    <div className="rounded-sm border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Natureza</TableHead>
            <TableHead>Contrato</TableHead>
            <TableHead>Vigência</TableHead>
            <TableHead className="text-right">Área Explorada</TableHead>
            <TableHead className="text-right">Valor / Participação</TableHead>
            <TableHead className="text-right">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {exploracoes.map((exploracao) => (
            <TableRow key={exploracao.id}>
              <TableCell className="font-medium text-foreground">
                {formatEnumLabel(exploracao.natureza)}
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {exploracao.numero_contrato || "—"}
              </TableCell>
              <TableCell className="text-xs tabular-nums text-muted-foreground">
                {fmtDate(exploracao.data_inicio)} →{" "}
                {exploracao.data_fim ? fmtDate(exploracao.data_fim) : "Em aberto"}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {fmtArea(exploracao.area_explorada_ha)}
              </TableCell>
              <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                {exploracao.valor_anual
                  ? fmtCurrency(exploracao.valor_anual)
                  : exploracao.percentual_producao
                    ? fmtPercent(exploracao.percentual_producao)
                    : "—"}
              </TableCell>
              <TableCell className="text-right">
                <StatusBadge status={exploracao.ativo ? "ativo" : "inativo"} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ImovelFundiarioBlock({
  imovel,
  vinculos,
}: {
  imovel: ImovelFundiarioResumo;
  vinculos: VinculoTerritorialResumo[];
}) {
  return (
    <div className="rounded-sm border bg-card p-4 space-y-4">
      <div className="flex flex-col gap-3 border-b pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-base font-semibold text-foreground">{imovel.nome}</h4>
            <SourceBadge label="Imóvel Rural" />
          </div>
          <p className="text-xs text-muted-foreground">
            {imovel.municipio}/{imovel.uf} • Área total:{" "}
            <strong className="tabular-nums text-foreground">{fmtArea(imovel.area_total_ha)}</strong>
            {imovel.area_app_ha ? ` • APP: ${fmtArea(imovel.area_app_ha)}` : ""}
            {imovel.area_rl_ha ? ` • RL: ${fmtArea(imovel.area_rl_ha)}` : ""}
          </p>
        </div>

        <Button asChild size="sm" variant="outline" className="rounded-sm gap-1.5 shrink-0">
          <Link href={`/cadastros/imoveis/${imovel.id}/visao-fundiaria`}>
            Abrir visão fundiária
            <ArrowUpRight className="size-3.5" />
          </Link>
        </Button>
      </div>

      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SpecItem label="CAR">
          <CopyableCode value={imovel.car_numero} label="CAR" />
        </SpecItem>
        <SpecItem label="NIRF">
          <CopyableCode value={imovel.nirf} label="NIRF" />
        </SpecItem>
        <SpecItem label="CCIR">
          <CopyableCode value={imovel.ccir_numero} label="CCIR" />
        </SpecItem>
        <SpecItem label="Matrícula">
          <CopyableCode value={imovel.numero_matricula} label="Matrícula" />
        </SpecItem>
        <SpecItem label="SIGEF">
          <CopyableCode value={imovel.sigef_codigo} label="SIGEF" />
        </SpecItem>
        <SpecItem label="Cartório">
          <span className="text-sm font-normal text-muted-foreground">
            {imovel.cartorio
              ? `${imovel.cartorio.nome} • ${imovel.cartorio.comarca}/${imovel.cartorio.uf}`
              : "Cartório não informado"}
          </span>
        </SpecItem>
      </dl>

      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Documentos resumidos ({imovel.documentos_resumo.length})
        </p>
        {imovel.documentos_resumo.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sem documentos disponíveis.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {imovel.documentos_resumo.map((doc) => (
              <div
                key={doc.id}
                className="inline-flex items-center gap-2 rounded-sm border bg-muted/25 px-2.5 py-1 text-xs"
              >
                <FileText className="size-3.5 text-muted-foreground" />
                <span className="font-medium text-foreground">{formatEnumLabel(doc.tipo)}</span>
                {doc.numero_documento && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    #{doc.numero_documento}
                  </span>
                )}
                <Badge variant="secondary" className="rounded-sm text-[10px] uppercase">
                  {doc.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Vínculos desta propriedade neste imóvel ({vinculos.length})
        </p>
        {vinculos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sem vínculo oficial registrado para esta propriedade.
          </p>
        ) : (
          <div className="divide-y rounded-sm border bg-muted/15">
            {vinculos.map((vinculo) => (
              <div
                key={vinculo.id}
                className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <RelationBadge>{formatEnumLabel(vinculo.tipo_vinculo)}</RelationBadge>
                    {vinculo.vinculo_principal && (
                      <Badge className="rounded-sm bg-emerald-600 text-[10px] uppercase text-white">
                        Principal
                      </Badge>
                    )}
                    <StatusBadge status={vinculo.ativo ? "ativo" : "inativo"} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Origem: <span className="text-foreground">{vinculo.origem_documental}</span>
                    {vinculo.origem_referencia ? ` • Ref: ${vinculo.origem_referencia}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                  <div>
                    <span className="text-muted-foreground">Vigência: </span>
                    <span className="font-medium text-foreground">
                      {fmtDate(vinculo.data_inicio)} →{" "}
                      {vinculo.data_fim ? fmtDate(vinculo.data_fim) : "Indeterminado"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Área: </span>
                    <span className="font-semibold text-foreground">
                      {fmtArea(vinculo.area_vinculada)}
                    </span>
                    {vinculo.percentual_vinculado !== null &&
                      vinculo.percentual_vinculado !== undefined && (
                        <span className="text-muted-foreground">
                          {" "}
                          ({fmtPercent(vinculo.percentual_vinculado)})
                        </span>
                      )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DocumentosList({ documentos }: { documentos: DocumentoFundiarioResumo[] }) {
  if (documentos.length === 0) {
    return (
      <EmptyState
        icon={<FileText />}
        title="Sem documentos disponíveis"
        description="Não há documentos resumidos vinculados a este imóvel."
      />
    );
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {documentos.map((doc) => (
        <div key={doc.id} className="rounded-sm border bg-muted/20 p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <strong className="text-sm">{formatEnumLabel(doc.tipo)}</strong>
            <Badge variant="secondary" className="rounded-sm text-[10px] uppercase">
              {doc.status}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{doc.descricao || "Documento resumido"}</p>
          <div className="flex flex-wrap gap-2 text-[11px] tabular-nums text-muted-foreground">
            <span>Número: {doc.numero_documento || "—"}</span>
            <span>Versão: {doc.versao}</span>
            <span>Emissão: {fmtDate(doc.data_emissao)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function MatriculasList({ matriculas }: { matriculas: MatriculaFundiariaResumo[] }) {
  if (matriculas.length === 0) {
    return (
      <EmptyState
        icon={<Building2 />}
        title="Sem matrículas disponíveis"
        description="Nenhuma matrícula foi resumida para este imóvel."
      />
    );
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {matriculas.map((matricula) => (
        <div key={matricula.id} className="rounded-sm border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <strong className="text-sm font-mono">{matricula.numero_matricula}</strong>
            <Badge variant="outline" className="rounded-sm text-[10px] uppercase">
              Matrícula
            </Badge>
          </div>
          <div className="text-sm text-muted-foreground space-y-1">
            <p>Cartório: {matricula.cartorio_nome || "—"}</p>
            <p className="tabular-nums">Área: {fmtArea(matricula.area_matricula_ha)}</p>
            <p className="tabular-nums">Transmissão: {fmtDate(matricula.data_transmissao)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function VinculosList({ vinculos }: { vinculos: VinculoTerritorialResumo[] }) {
  if (vinculos.length === 0) {
    return (
      <EmptyState
        icon={<Layers />}
        title="Sem vínculos registrados"
        description="A visão consolidada não encontrou vínculos PropriedadeImovel para esta entidade."
      />
    );
  }

  return (
    <div className="rounded-sm border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Entidade</TableHead>
            <TableHead>Tipo de Vínculo</TableHead>
            <TableHead>Vigência</TableHead>
            <TableHead className="text-right">Área / %</TableHead>
            <TableHead>Origem Documental</TableHead>
            <TableHead className="text-right">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {vinculos.map((vinculo) => (
            <TableRow key={vinculo.id}>
              <TableCell className="font-medium text-foreground">
                <div className="flex items-center gap-2">
                  <span>{vinculo.imovel_rural?.nome || vinculo.propriedade?.nome || "Vínculo"}</span>
                  {vinculo.vinculo_principal && (
                    <Badge className="rounded-sm bg-emerald-600 text-[10px] uppercase text-white">
                      Principal
                    </Badge>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant="outline" className="rounded-sm text-[10px] uppercase">
                  {formatEnumLabel(vinculo.tipo_vinculo)}
                </Badge>
              </TableCell>
              <TableCell className="text-xs tabular-nums text-muted-foreground">
                {fmtDate(vinculo.data_inicio)} →{" "}
                {vinculo.data_fim ? fmtDate(vinculo.data_fim) : "Indeterminado"}
              </TableCell>
              <TableCell className="text-right text-xs tabular-nums">
                <span className="font-medium text-foreground">{fmtArea(vinculo.area_vinculada)}</span>
                {vinculo.percentual_vinculado !== null &&
                  vinculo.percentual_vinculado !== undefined && (
                    <span className="block text-muted-foreground">
                      {fmtPercent(vinculo.percentual_vinculado)}
                    </span>
                  )}
              </TableCell>
              <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground">
                {vinculo.origem_documental}
                {vinculo.origem_referencia ? ` (${vinculo.origem_referencia})` : ""}
              </TableCell>
              <TableCell className="text-right">
                <StatusBadge status={vinculo.ativo ? "ativo" : "inativo"} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function VisaoTerritorialPropriedadeClient({ propriedadeId }: { propriedadeId: string }) {
  const query = useVisaoTerritorial(propriedadeId);
  const [activeTab, setActiveTab] = useState("visao-geral");

  if (query.isLoading) {
    return <LoadingState />;
  }

  if (query.isError) {
    return (
      <ErrorState
        message={
          query.error instanceof Error
            ? query.error.message
            : "Erro ao carregar visão territorial."
        }
        onRetry={() => query.refetch()}
      />
    );
  }

  const data = query.data;
  if (!data) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<CircleDashed />}
          title="Visão territorial indisponível"
          description="Não foi possível carregar a visão consolidada desta propriedade."
          action={{ label: "Recarregar", onClick: () => query.refetch() }}
        />
      </div>
    );
  }

  const vinculosPorImovel = new Map<string, VinculoTerritorialResumo[]>();
  for (const vinculo of data.vinculos) {
    if (vinculo.imovel_rural) {
      const lista = vinculosPorImovel.get(vinculo.imovel_rural.id) ?? [];
      lista.push(vinculo);
      vinculosPorImovel.set(vinculo.imovel_rural.id, lista);
    }
  }

  const totalAreaOperacionalHa = sumAreas(data.areas_operacionais.map((a) => a.area_hectares));
  const totalAreaFundiariaHa = sumAreas(data.imoveis_rurais.map((i) => i.area_total_ha));
  const exploracoesAtivas = data.exploracoes_rurais.filter((e) => e.ativo).length;
  const vinculosAtivos = data.vinculos.filter((v) => v.ativo).length;

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title={`Visão Territorial — ${data.propriedade.nome}`}
        description="Painel consolidado de leitura entre a operação da propriedade e sua base fundiária."
        icon={<MapIcon className="size-5" />}
        breadcrumbs={[
          { label: "Cadastros", href: "/cadastros" },
          { label: "Propriedades", href: "/cadastros/propriedades" },
          { label: data.propriedade.nome },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={data.propriedade.ativo ? "ativo" : "inativo"} />
            <Button asChild variant="outline" size="sm" className="rounded-sm gap-2">
              <Link href="/cadastros/propriedades">
                <ArrowLeft className="size-4" /> Voltar
              </Link>
            </Button>
          </div>
        }
      />

      <KpiStrip
        items={[
          {
            label: "Áreas operacionais",
            value: String(data.areas_operacionais.length),
            hint: totalAreaOperacionalHa > 0 ? `${fmtArea(totalAreaOperacionalHa)} mapeados` : "Sem área informada",
            icon: <LandPlot className="size-4" />,
          },
          {
            label: "Explorações rurais",
            value: String(data.exploracoes_rurais.length),
            hint: `${exploracoesAtivas} ativa${exploracoesAtivas === 1 ? "" : "s"} no momento`,
            icon: <Layers className="size-4" />,
          },
          {
            label: "Imóveis vinculados",
            value: String(data.imoveis_rurais.length),
            hint: totalAreaFundiariaHa > 0 ? `${fmtArea(totalAreaFundiariaHa)} fundiários` : "Domínio Imóvel Rural",
            icon: <Building2 className="size-4" />,
          },
          {
            label: "Vínculos oficiais",
            value: String(data.vinculos.length),
            hint: `${vinculosAtivos} vigente${vinculosAtivos === 1 ? "" : "s"}`,
            icon: <ShieldCheck className="size-4" />,
          },
        ]}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-sm p-1 sm:w-auto">
          <TabsTrigger value="visao-geral" className="rounded-sm text-xs">
            Visão Geral
          </TabsTrigger>
          <TabsTrigger value="areas" className="rounded-sm text-xs">
            Áreas Operacionais ({data.areas_operacionais.length})
          </TabsTrigger>
          <TabsTrigger value="exploracoes" className="rounded-sm text-xs">
            Explorações ({data.exploracoes_rurais.length})
          </TabsTrigger>
          <TabsTrigger value="fundiario" className="rounded-sm text-xs">
            Imóveis & Vínculos ({data.imoveis_rurais.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="visao-geral" className="space-y-6">
          <SectionCard
            icon={<Trees className="size-4" />}
            title="Identificação da Propriedade"
            description="Cadastro operacional principal"
            headerAction={<SourceBadge label="Domínio: Propriedade" />}
          >
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SpecItem label="Nome da Propriedade">{data.propriedade.nome}</SpecItem>
              <SpecItem label="Situação">
                <StatusBadge status={data.propriedade.ativo ? "ativo" : "inativo"} />
              </SpecItem>
              <SpecItem label="CPF / CNPJ">
                <CopyableCode value={data.propriedade.cpf_cnpj} label="CPF/CNPJ" />
              </SpecItem>
              <SpecItem label="Inscrição Estadual">
                <CopyableCode value={data.propriedade.inscricao_estadual} label="Inscrição Estadual" />
              </SpecItem>
            </dl>
          </SectionCard>

          <AreaDistributionBar areas={data.areas_operacionais} />

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              icon={<Building2 className="size-4" />}
              title="Base Fundiária Vinculada"
              description="Imóveis rurais que sustentam esta propriedade"
              headerAction={
                data.imoveis_rurais.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-sm text-xs"
                    onClick={() => setActiveTab("fundiario")}
                  >
                    Ver detalhes
                  </Button>
                ) : null
              }
            >
              {data.imoveis_rurais.length === 0 ? (
                <EmptyState
                  icon={<Building2 />}
                  title="Sem imóveis rurais vinculados"
                  description="Nenhum imóvel rural foi encontrado para esta propriedade."
                />
              ) : (
                <div className="divide-y rounded-sm border">
                  {data.imoveis_rurais.map((imovel) => (
                    <div
                      key={imovel.id}
                      className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {imovel.nome}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {imovel.municipio}/{imovel.uf} •{" "}
                          <span className="tabular-nums">{fmtArea(imovel.area_total_ha)}</span>
                          {imovel.car_numero ? ` • CAR ${imovel.car_numero}` : ""}
                        </p>
                      </div>
                      <Button asChild size="sm" variant="outline" className="rounded-sm gap-1 shrink-0">
                        <Link href={`/cadastros/imoveis/${imovel.id}/visao-fundiaria`}>
                          Visão fundiária
                          <ArrowUpRight className="size-3.5" />
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard
              icon={<Layers className="size-4" />}
              title="Explorações Rurais"
              description="Regime de uso e exploração econômica"
              headerAction={
                data.exploracoes_rurais.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-sm text-xs"
                    onClick={() => setActiveTab("exploracoes")}
                  >
                    Ver tabela
                  </Button>
                ) : null
              }
            >
              {data.exploracoes_rurais.length === 0 ? (
                <EmptyState
                  icon={<Layers />}
                  title="Sem explorações rurais"
                  description="Nenhuma exploração foi vinculada a esta propriedade."
                />
              ) : (
                <div className="divide-y rounded-sm border">
                  {data.exploracoes_rurais.slice(0, 5).map((exploracao) => (
                    <div
                      key={exploracao.id}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium text-foreground">
                          {formatEnumLabel(exploracao.natureza)}
                        </p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          Início: {fmtDate(exploracao.data_inicio)} •{" "}
                          {fmtArea(exploracao.area_explorada_ha)}
                        </p>
                      </div>
                      <StatusBadge status={exploracao.ativo ? "ativo" : "inativo"} />
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </TabsContent>

        <TabsContent value="areas">
          <SectionCard
            icon={<LandPlot className="size-4" />}
            title="Áreas Operacionais"
            description="Subdivisões territoriais da propriedade (talhões, glebas, pastos, reservas e infraestrutura)"
            headerAction={<SourceBadge label="Domínio: Propriedade" />}
          >
            <AreasOperacionaisTable areas={data.areas_operacionais} />
          </SectionCard>
        </TabsContent>

        <TabsContent value="exploracoes">
          <SectionCard
            icon={<Layers className="size-4" />}
            title="Explorações Rurais"
            description="Relações operacionais de uso e exploração vinculadas à propriedade"
            headerAction={<SourceBadge label="Domínio: Propriedade" />}
          >
            <ExploracoesTable exploracoes={data.exploracoes_rurais} />
          </SectionCard>
        </TabsContent>

        <TabsContent value="fundiario" className="space-y-6">
          <SectionCard
            icon={<Building2 className="size-4" />}
            title="Imóveis Rurais Vinculados"
            description="Resumo fundiário e documental vindo do domínio Imóvel Rural"
            headerAction={<SourceBadge label="Domínio: Imóvel Rural" />}
          >
            {data.imoveis_rurais.length === 0 ? (
              <EmptyState
                icon={<Building2 />}
                title="Sem imóveis rurais vinculados"
                description="Nenhum imóvel rural foi encontrado para esta propriedade."
              />
            ) : (
              <div className="space-y-4">
                {data.imoveis_rurais.map((imovel) => (
                  <ImovelFundiarioBlock
                    key={imovel.id}
                    imovel={imovel}
                    vinculos={vinculosPorImovel.get(imovel.id) ?? []}
                  />
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            icon={<ShieldCheck className="size-4" />}
            title="Vínculos PropriedadeImovel"
            description="Relação oficial consolidada entre o domínio operacional e o fundiário"
          >
            <VinculosList vinculos={data.vinculos} />
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function VisaoFundiariaImovelClient({ imovelId }: { imovelId: string }) {
  const query = useVisaoFundiaria(imovelId);

  if (query.isLoading) {
    return <LoadingState />;
  }

  if (query.isError) {
    return (
      <ErrorState
        message={
          query.error instanceof Error
            ? query.error.message
            : "Erro ao carregar visão fundiária."
        }
        onRetry={() => query.refetch()}
      />
    );
  }

  const data = query.data;
  if (!data) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<CircleDashed />}
          title="Visão fundiária indisponível"
          description="Não foi possível carregar a visão consolidada deste imóvel rural."
          action={{ label: "Recarregar", onClick: () => query.refetch() }}
        />
      </div>
    );
  }

  const imovel = data.imovel_rural;
  const vinculosPorPropriedade = new Map<string, VinculoTerritorialResumo[]>();
  for (const vinculo of data.vinculos) {
    if (vinculo.propriedade) {
      const lista = vinculosPorPropriedade.get(vinculo.propriedade.id) ?? [];
      lista.push(vinculo);
      vinculosPorPropriedade.set(vinculo.propriedade.id, lista);
    }
  }

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title={`Visão Fundiária — ${imovel.nome}`}
        description="Leitura consolidada, somente leitura, dos dados fundiários do imóvel rural."
        icon={<MapPinned className="size-5" />}
        breadcrumbs={[
          { label: "Cadastros", href: "/cadastros" },
          { label: "Imóveis Rurais", href: "/cadastros/imoveis" },
          { label: imovel.nome },
        ]}
        actions={
          <Button asChild variant="outline" size="sm" className="rounded-sm gap-2">
            <Link href="/cadastros/imoveis">
              <ArrowLeft className="size-4" /> Voltar
            </Link>
          </Button>
        }
      />

      <StatGrid
        items={[
          { label: "Propriedades vinculadas", value: String(data.propriedades_vinculadas.length) },
          { label: "Documentos resumidos", value: String(imovel.documentos_resumo.length) },
          { label: "Matrículas", value: String(imovel.matriculas_resumo.length) },
          { label: "Vínculos oficiais", value: String(data.vinculos.length) },
        ]}
      />

      <SectionCard icon={<Database className="size-4" />} title="Dados do Imóvel Rural" description="Origem oficial: Imóvel Rural">
        <div className="grid gap-3 md:grid-cols-3">
          <div><span className="text-xs text-muted-foreground">Nome</span><p className="font-medium">{imovel.nome}</p></div>
          <div><span className="text-xs text-muted-foreground">Município/UF</span><p className="font-medium">{imovel.municipio}/{imovel.uf}</p></div>
          <div><span className="text-xs text-muted-foreground">Área total</span><p className="font-medium tabular-nums">{fmtArea(imovel.area_total_ha)}</p></div>
          <div><span className="text-xs text-muted-foreground">CAR</span><p className="font-medium"><CopyableCode value={imovel.car_numero} label="CAR" /></p></div>
          <div><span className="text-xs text-muted-foreground">CCIR</span><p className="font-medium"><CopyableCode value={imovel.ccir_numero} label="CCIR" /></p></div>
          <div><span className="text-xs text-muted-foreground">NIRF</span><p className="font-medium"><CopyableCode value={imovel.nirf} label="NIRF" /></p></div>
          <div><span className="text-xs text-muted-foreground">Matrícula</span><p className="font-medium"><CopyableCode value={imovel.numero_matricula} label="Matrícula" /></p></div>
          <div><span className="text-xs text-muted-foreground">SIGEF</span><p className="font-medium"><CopyableCode value={imovel.sigef_codigo} label="SIGEF" /></p></div>
        </div>
      </SectionCard>

      <SectionCard icon={<FileText className="size-4" />} title="Documentos fundiários" description="Resumo documental do domínio fundiário">
        <DocumentosList documentos={imovel.documentos_resumo} />
      </SectionCard>

      <SectionCard icon={<Building2 className="size-4" />} title="Matrículas e cartório" description="Referências registrárias resumidas">
        <MatriculasList matriculas={imovel.matriculas_resumo} />
      </SectionCard>

      <SectionCard icon={<Trees className="size-4" />} title="Propriedades vinculadas" description="Operações vinculadas ao imóvel rural">
        {data.propriedades_vinculadas.length === 0 ? (
          <EmptyState
            icon={<Trees />}
            title="Sem propriedades vinculadas"
            description="Não há propriedades associadas a este imóvel rural."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.propriedades_vinculadas.map((propriedade) => {
              const vinculosDaPropriedade = vinculosPorPropriedade.get(propriedade.id) ?? [];
              return (
                <div key={propriedade.id} className="rounded-sm border p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <strong className="text-sm">{propriedade.nome}</strong>
                      <p className="text-xs text-muted-foreground">{propriedade.cpf_cnpj || "CPF/CNPJ não informado"}</p>
                    </div>
                    <Button asChild size="sm" variant="outline" className="rounded-sm gap-1.5">
                      <Link href={`/cadastros/propriedades/${propriedade.id}/visao-territorial`}>
                        Abrir visão territorial
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                    </Button>
                  </div>
                  <div className="grid gap-2">
                    {vinculosDaPropriedade.length === 0 ? (
                      <span className="text-sm text-muted-foreground">Sem vínculo oficial registrado para esta propriedade.</span>
                    ) : (
                      vinculosDaPropriedade.map((vinculo) => (
                        <div key={vinculo.id} className="rounded-sm border bg-muted/20 p-3 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <RelationBadge>{vinculo.tipo_vinculo}</RelationBadge>
                            {vinculo.vinculo_principal && <Badge className="rounded-sm text-[10px] uppercase">Principal</Badge>}
                            {!vinculo.ativo && <Badge variant="secondary" className="rounded-sm text-[10px] uppercase">Inativo</Badge>}
                          </div>
                          <div className="grid gap-2 md:grid-cols-4 text-sm">
                            <RelationMeta label="Início" value={fmtDate(vinculo.data_inicio)} />
                            <RelationMeta label="Fim" value={fmtDate(vinculo.data_fim)} />
                            <RelationMeta label="Área vinculada" value={fmtArea(vinculo.area_vinculada)} />
                            <RelationMeta label="Percentual" value={fmtPercent(vinculo.percentual_vinculado)} />
                          </div>
                          <p className="text-xs text-muted-foreground">{vinculo.origem_documental}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard icon={<ShieldCheck className="size-4" />} title="Vínculos PropriedadeImovel" description="Relação oficial entre fundiário e operacional">
        <VinculosList vinculos={data.vinculos} />
      </SectionCard>
    </div>
  );
}
