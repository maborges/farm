/**
 * Utilitários defensivos e contratos TypeScript da integração Pondaxis (v1).
 */

export interface PaginatedResponse<T> {
  items: T[];
  next_cursor: string | null;
}

/**
 * Normaliza respostas de listagem do Pondaxis que podem vir como array direto
 * (ex: /v1/events, /v1/stations, /v1/catalogs/{kind}) ou objeto paginado ({ items, next_cursor }).
 */
export function toArray<T>(res: unknown): T[] {
  if (Array.isArray(res)) {
    return res as T[];
  }
  if (
    typeof res === "object" &&
    res !== null &&
    "items" in res &&
    Array.isArray((res as { items?: unknown }).items)
  ) {
    return (res as { items: T[] }).items;
  }
  return [];
}

/**
 * Normaliza respostas paginadas por cursor do Pondaxis ({ items, next_cursor }).
 */
export function toPaginated<T>(res: unknown): PaginatedResponse<T> {
  const items = toArray<T>(res);
  const nextCursor =
    typeof res === "object" &&
    res !== null &&
    "next_cursor" in res &&
    typeof (res as { next_cursor?: unknown }).next_cursor === "string"
      ? (res as { next_cursor: string }).next_cursor
      : null;
  return { items, next_cursor: nextCursor };
}

export function getPondaxisErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "detail" in error) {
    const detail = (error as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const msgs = detail
        .map((item) =>
          typeof item === "object" && item !== null && "msg" in item && typeof item.msg === "string"
            ? item.msg.replace(/^Value error,\s*/i, "")
            : null
        )
        .filter((m): m is string => Boolean(m));
      if (msgs.length > 0) return msgs.join(" · ");
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return "Verifique a configuração e a conexão com a Plataforma Pondaxis.";
}

export type PondaxisCatalogKind =
  | "produtos"
  | "sacarias"
  | "participantes"
  | "motoristas"
  | "veiculos"
  | "lotes"
  | "categorias";

export interface PondaxisConfig {
  id: number;
  tenant_id: string;
  base_url: string;
  client_id: string;
  client_secret_configured: boolean;
  client_system?: string | null;
  client_tenant_id?: string | null;
  tara_client_id?: string | null;
  status: string;
}

export interface PondaxisStation {
  id: string;
  nome?: string;
  codigo?: string;
  status?: string;
  tipo?: string;
  ultima_atividade_em?: string | null;
}

export interface PondaxisOperator {
  id?: string;
  codigo?: string;
  external_id?: string;
  identificador_externo?: string;
  display_name?: string;
  nome_exibicao?: string;
  status?: string;
}

export interface PondaxisOrderContext {
  placa?: string;
  motorista_documento?: string;
  produto_codigo?: string;
  participante_documento?: string;
  filial_documento?: string;
  lote_codigo?: string;
  categoria_animal_codigo?: string;
  observacoes?: string;
  [key: string]: unknown;
}

export interface PondaxisOrder {
  id: string;
  external_reference?: string | null;
  referencia_externa?: string | null;
  correlation_id?: string | null;
  subject_type: string;
  tipo_pesagem: string;
  natureza_operacao?: string | null;
  modalidade?: string | null;
  status: string;
  data_agendada?: string | null;
  numero_documento_fiscal?: string | null;
  contexto?: PondaxisOrderContext | null;
  created_at: string;
}

export interface PondaxisOfficialMark {
  id: string;
  pesagem_entrada_id?: string | null;
  pesagem_saida_id?: string | null;
  justificativa: string;
  created_at?: string;
  created_by?: string | null;
}

export interface PondaxisResultHistory {
  id?: string;
  versao?: number;
  peso_bruto_kg?: number | null;
  peso_tara_kg?: number | null;
  peso_liquido_kg?: number | null;
  motivo?: string | null;
  created_at?: string;
}

export interface PondaxisReconciliationAudit {
  id?: string;
  status?: string;
  acao?: string;
  ordem_id?: string | null;
  observacao?: string | null;
  usuario?: string | null;
  created_at?: string;
}

export interface PondaxisAxleGroup {
  indice: number;
  descricao: string;
  tipo_eixo: string;
  limite_legal_kg: number;
  limite_tolerancia_kg: number;
  peso_kg: number;
  excesso_kg: number;
  status: string;
}

export interface PondaxisWeighing {
  id: string;
  local_id?: string;
  ordem_id?: string | null;
  estacao_id?: string | null;
  subject_type?: string;
  etapa?: string;
  sequencia?: number;
  peso_aferido_kg: number | string;
  peso_informado_kg?: number | string | null;
  peso_tara_kg?: number | string | null;
  captured_via?: string | null;
  reconciliation_status?: string | null;
  captured_at?: string;
  created_at?: string;
  contexto?: Record<string, unknown> | null;
}

export interface PondaxisEvent {
  id: string;
  event_id?: string;
  event_type: string;
  status?: string;
  attempts?: number;
  created_at: string;
  last_error?: string | null;
  payload?: Record<string, unknown> | null;
}

export interface PondaxisWebhook {
  account_id?: string | null;
  target_url: string;
  status?: string;
  is_active?: boolean;
  event_types?: string[];
  max_attempts?: number;
  retry_base_seconds?: number;
}

export interface PondaxisInboundEvent {
  event_id: string;
  account_id: string;
  event_type: string;
  idempotency_key?: string | null;
  payload: Record<string, unknown>;
  received_at: string | null;
  processed_at: string | null;
}

export const ANTIFRAUD_CODE_META: Record<
  string,
  { label: string; severity: "critical" | "warning"; description: string }
> = {
  PESO_MANUAL_COM_BALANCA_ONLINE: {
    label: "Peso Manual com Balança Online",
    severity: "critical",
    description: "Operador digitou o peso manualmente enquanto a balança estava conectada e online.",
  },
  PESO_INSTAVEL: {
    label: "Peso Instável",
    severity: "warning",
    description: "Captura realizada antes da estabilização do indicador de pesagem.",
  },
  NAO_RETORNO_A_ZERO: {
    label: "Não Retorno a Zero",
    severity: "critical",
    description: "Plataforma não retornou a zero entre pesagens consecutivas.",
  },
  DESVIO_TARA_REFERENCIA: {
    label: "Desvio de Tara de Referência",
    severity: "warning",
    description: "Tara aferida diverge significativamente da tara de referência cadastrada no veículo.",
  },
  EXCESSO_PESO_EIXO: {
    label: "Excesso de Peso por Eixo (CONTRAN)",
    severity: "critical",
    description: "Grupo de eixos excedeu o limite legal + tolerância da Lei da Balança.",
  },
  EXCESSO_PBT_RODOVIARIO: {
    label: "Excesso de PBT Rodoviário (CONTRAN)",
    severity: "critical",
    description: "Peso Bruto Total excedeu o limite rodoviário permitido para a composição.",
  },
};
