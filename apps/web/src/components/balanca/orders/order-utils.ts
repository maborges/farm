import type { PondaxisOrder } from "@/lib/pondaxis";

export const ORDER_STATUS_OPTIONS = [
  { value: "ABERTA", label: "Aberta" },
  { value: "PENDENTE", label: "Pendente" },
  { value: "EM_PESAGEM", label: "Em pesagem" },
  { value: "EM_ANDAMENTO", label: "Em andamento" },
  { value: "CONCLUIDA", label: "Concluída" },
  { value: "CANCELADA", label: "Cancelada" },
] as const;

export const ORDER_NATURE_OPTIONS = [
  { value: "RECEBIMENTO", label: "Recebimento" },
  { value: "EXPEDICAO", label: "Expedição" },
  { value: "TRANSFERENCIA", label: "Transferência" },
  { value: "DEVOLUCAO", label: "Devolução" },
  { value: "OUTRA", label: "Outra" },
] as const;

export const ORDER_SUBJECT_OPTIONS = [
  { value: "VEICULO", label: "Veículo" },
  { value: "ANIMAL", label: "Animal" },
  { value: "PRODUTO", label: "Produto" },
  { value: "VOLUME", label: "Volume" },
] as const;

export type OrderDateField = "data_agendada" | "created_at";

export type OrderFilters = {
  dateField: OrderDateField;
  dateFrom: string;
  dateTo: string;
  status: string[];
  nature: string[];
  subject: string[];
};

export const EMPTY_ORDER_FILTERS: OrderFilters = {
  dateField: "data_agendada",
  dateFrom: "",
  dateTo: "",
  status: [],
  nature: [],
  subject: [],
};

export function createInitialOrderFilters(): OrderFilters {
  return {
    ...EMPTY_ORDER_FILTERS,
    status: [],
    nature: [],
    subject: [],
  };
}

export function hasActiveFilters(filters: OrderFilters): boolean {
  return (
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.status.length > 0 ||
    filters.nature.length > 0 ||
    filters.subject.length > 0
  );
}

export function areFiltersEqual(a: OrderFilters, b: OrderFilters): boolean {
  return (
    a.dateField === b.dateField &&
    a.dateFrom === b.dateFrom &&
    a.dateTo === b.dateTo &&
    a.status.length === b.status.length &&
    a.nature.length === b.nature.length &&
    a.subject.length === b.subject.length &&
    a.status.every((v, i) => v === b.status[i]) &&
    a.nature.every((v, i) => v === b.nature[i]) &&
    a.subject.every((v, i) => v === b.subject[i])
  );
}

export function toggleFilterValue(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("pt-BR");
}

function formatLocalDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function extractLocalDateOnly(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : formatLocalDateInput(parsed);
}

export function resolveOrderNature(row: PondaxisOrder): string | null {
  const explicitNature = row.natureza_operacao?.trim().toUpperCase();
  if (explicitNature) return explicitNature;

  const direction = String(row.contexto?.direcao ?? row.contexto?.direcao_veiculo ?? "")
    .trim()
    .toUpperCase();
  if (direction === "ENTRADA") return "RECEBIMENTO";
  if (direction === "SAIDA" || direction === "SAÍDA") return "EXPEDICAO";
  return null;
}

export function formatOrderNature(nature?: string | null): string {
  if (!nature) return "—";
  const normalized = nature.trim().toUpperCase();
  return ORDER_NATURE_OPTIONS.find((opt) => opt.value === normalized)?.label ?? nature;
}

export function formatOrderSubject(subject?: string | null): string {
  if (!subject) return "—";
  const normalized = subject.trim().toUpperCase();
  return ORDER_SUBJECT_OPTIONS.find((opt) => opt.value === normalized)?.label ?? subject;
}

export function formatOrderStatus(status?: string | null): string {
  if (!status) return "—";
  const normalized = status.trim().toUpperCase();
  return ORDER_STATUS_OPTIONS.find((opt) => opt.value === normalized)?.label ?? status;
}

export function getOrderStatusBadgeClass(status?: string | null): string {
  switch ((status || "").trim().toUpperCase()) {
    case "ABERTA":
    case "PENDENTE":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400";
    case "EM_PESAGEM":
    case "EM_ANDAMENTO":
      return "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400";
    case "CONCLUIDA":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
    case "CANCELADA":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-border bg-secondary text-secondary-foreground";
  }
}

export function isOrderActiveStatus(status?: string | null): boolean {
  return ["ABERTA", "PENDENTE", "EM_PESAGEM", "EM_ANDAMENTO"].includes(
    (status || "").trim().toUpperCase()
  );
}

export function isOrderInProgressStatus(status?: string | null): boolean {
  return ["EM_PESAGEM", "EM_ANDAMENTO"].includes((status || "").trim().toUpperCase());
}
