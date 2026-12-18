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

export function formatPondaxisScaleType(
  ctx?: Record<string, unknown> | null,
  subjectType?: string | null
): string {
  const tipoBalanca = typeof ctx?.tipo_balanca === "string" ? ctx.tipo_balanca.toUpperCase() : "";
  if (tipoBalanca === "ESTOQUE") return "Balança de Estoque";
  if (tipoBalanca === "CURRAL") return "Balança de Curral";
  if (tipoBalanca === "RODOVIARIA") return "Balança Rodoviária";
  if (subjectType === "PRODUTO" || subjectType === "VOLUME") return "Balança de Estoque";
  if (subjectType === "ANIMAL") return "Balança de Curral";
  return "Balança Rodoviária";
}

export function filterCompatibleStations(
  stations: PondaxisStation[],
  tipoBalanca: string,
  pesoPrevistoKg?: number | null,
  fracionado?: boolean
): PondaxisStation[] {
  const targetType = tipoBalanca.toUpperCase();
  return stations.filter((station) => {
    if (station.status === "INATIVA") return false;
    if (station.tipo && station.tipo.toUpperCase() !== targetType) return false;
    if (!fracionado && pesoPrevistoKg && pesoPrevistoKg > 0 && station.capacidade_maxima_kg != null) {
      const cap = Number(station.capacidade_maxima_kg);
      if (Number.isFinite(cap) && cap < pesoPrevistoKg) return false;
    }
    return true;
  });
}

export function formatPondaxisWeighingType(tipo?: string | null): string {
  switch ((tipo || "").toUpperCase()) {
    case "UNICA":
      return "Pesagem Única";
    case "DUPLA":
      return "Pesagem Dupla";
    case "DUPLA_ENTRADA_DESCARGA":
      return "Dupla (Descarga)";
    case "DUPLA_SAIDA_CARREGAMENTO":
      return "Dupla (Carregamento)";
    case "MULTIPLA":
      return "Pesagem Múltipla";
    default:
      return tipo || "Pesagem";
  }
}

function translateTechnicalReference(ref?: string | null): string | null {
  if (!ref) return null;
  if (ref.startsWith("operacional:compra_item:")) return "Item de Pedido (Estoque)";
  if (ref.startsWith("operacional:compra:")) return "Pedido de Compra";
  if (ref.startsWith("pecuaria:lote:")) return "Pesagem de Lote (Curral)";
  if (ref.startsWith("pecuaria:animal:")) return "Pesagem de Animal (Curral)";
  if (ref.startsWith("agricola:romaneio:")) return "Romaneio de Colheita";
  if (ref.startsWith("financeiro:comercializacao:")) return "Venda de Commodity";
  return null;
}

export function formatPondaxisOrderOrigin(order: PondaxisOrder): string {
  const ref = order.external_reference || order.referencia_externa;
  return translateTechnicalReference(ref) || "Ordem criada manualmente";
}

export function formatPondaxisOrderCreator(order: PondaxisOrder): string {
  const candidates = [
    order.created_by_name,
    order.usuario_nome,
    order.contexto?.criado_por_nome,
    order.contexto?.solicitante_nome,
    order.contexto?.usuario_nome,
    order.created_by,
    order.contexto?.criado_por_email,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "—";
}

export function formatPondaxisOrderLabel(order: PondaxisOrder): string {
  const ctx = order.contexto;
  if (typeof ctx?.descricao === "string" && ctx.descricao.trim()) {
    return ctx.descricao.trim();
  }
  const ref = order.external_reference || order.referencia_externa;
  const isRomaneio =
    (typeof ref === "string" && ref.startsWith("agricola:romaneio:")) ||
    (typeof ctx?.numero_romaneio === "string" && ctx.numero_romaneio.trim().length > 0);
  if (isRomaneio) {
    const parts = [
      typeof ctx?.numero_romaneio === "string" && ctx.numero_romaneio.trim()
        ? `Romaneio ${ctx.numero_romaneio.trim()}`
        : "Romaneio de Colheita",
    ];
    if (typeof ctx?.safra_nome === "string" && ctx.safra_nome.trim()) {
      parts.push(`Safra ${ctx.safra_nome.trim()}`);
    }
    const commodity =
      (typeof ctx?.commodity_nome === "string" && ctx.commodity_nome.trim()) ||
      (typeof ctx?.produto_nome === "string" && ctx.produto_nome.trim()) ||
      "";
    if (commodity) {
      parts.push(commodity);
    }
    return parts.join(" · ");
  }
  if (typeof ctx?.produto_nome === "string" && ctx.produto_nome.trim()) {
    return ctx.fornecedor_nome
      ? `${ctx.produto_nome.trim()} — ${ctx.fornecedor_nome}`
      : ctx.produto_nome.trim();
  }
  if (typeof ctx?.lote_nome === "string" && ctx.lote_nome.trim()) {
    return `Lote ${ctx.lote_nome.trim()}`;
  }
  if (typeof ctx?.animal_brinco === "string" && ctx.animal_brinco.trim()) {
    return `Animal ${ctx.animal_brinco.trim()}`;
  }
  if (typeof ctx?.animal_nome === "string" && ctx.animal_nome.trim()) {
    return `Animal ${ctx.animal_nome.trim()}`;
  }
  if (typeof ctx?.pedido_numero === "string" && ctx.pedido_numero.trim()) {
    return ctx.fornecedor_nome
      ? `Pedido ${ctx.pedido_numero.trim()} — ${ctx.fornecedor_nome}`
      : `Pedido ${ctx.pedido_numero.trim()}`;
  }
  if (typeof ctx?.placa === "string" && ctx.placa.trim()) {
    return `Veículo ${ctx.placa.trim()}`;
  }
  return (
    translateTechnicalReference(ref) ||
    (order.numero_documento_fiscal ? `NF ${order.numero_documento_fiscal}` : null) ||
    formatPondaxisScaleType(ctx, order.subject_type)
  );
}

export function formatPondaxisWeighingLabel(row: PondaxisWeighing): string {
  const ctx = row.contexto as Record<string, unknown> | null | undefined;
  if (typeof ctx?.descricao === "string" && ctx.descricao.trim()) return ctx.descricao.trim();
  if (typeof ctx?.pedido_numero === "string" && ctx.pedido_numero.trim()) {
    const fornecedor = typeof ctx.fornecedor_nome === "string" ? ctx.fornecedor_nome.trim() : "";
    return fornecedor
      ? `Pedido ${ctx.pedido_numero.trim()} — ${fornecedor}`
      : `Pedido ${ctx.pedido_numero.trim()}`;
  }
  if (typeof ctx?.produto_nome === "string" && ctx.produto_nome.trim()) return ctx.produto_nome.trim();
  if (typeof ctx?.lote_nome === "string" && ctx.lote_nome.trim()) return `Lote ${ctx.lote_nome.trim()}`;
  if (typeof ctx?.animal_brinco === "string" && ctx.animal_brinco.trim()) return `Animal ${ctx.animal_brinco.trim()}`;
  const carga = ctx?.carga as Record<string, unknown> | undefined;
  if (typeof carga?.produto_codigo === "string" && carga.produto_codigo.trim()) return carga.produto_codigo.trim();
  if (typeof ctx?.produto_codigo === "string" && ctx.produto_codigo.trim()) return ctx.produto_codigo.trim();
  const animal = ctx?.animal as Record<string, unknown> | undefined;
  if (typeof animal?.lote === "string" && animal.lote.trim()) return `Lote ${animal.lote.trim()}`;
  return formatPondaxisScaleType(ctx, row.subject_type);
}

export function formatPondaxisWeighingSubtitle(row: PondaxisWeighing): string {
  const ctx = row.contexto as Record<string, unknown> | null | undefined;
  const autoId = ctx?.identificacao_automatica as Record<string, unknown> | undefined;
  const placa =
    (typeof ctx?.placa === "string" && ctx.placa.trim()) ||
    (typeof autoId?.lpr_placa === "string" && autoId.lpr_placa.trim()) ||
    null;
  const scaleType = formatPondaxisScaleType(ctx, row.subject_type);
  const parts = [scaleType];
  if (typeof ctx?.pedido_numero === "string" && ctx.pedido_numero.trim()) {
    parts.push(`Pedido ${ctx.pedido_numero.trim()}`);
  }
  if (placa) parts.push(`Placa ${placa}`);
  if (typeof ctx?.fornecedor_nome === "string" && ctx.fornecedor_nome.trim()) {
    parts.push(ctx.fornecedor_nome.trim());
  }
  return parts.join(" · ");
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
  | "categorias"
  | "campos-captura";

export type CampoCapturaTipo = "TEXTO" | "NUMERO" | "BOOLEANO" | "SELECAO";
export type ClassificacaoPapel = "NENHUM" | "UMIDADE" | "IMPUREZA" | "DEFEITO" | "SAFRA";
export type MomentoCampoCaptura = "ABERTURA" | "INTERMEDIARIA" | "FECHAMENTO";
export type CampoCapturaEtapa =
  | "UNICA"
  | "CHEGADA"
  | "POS_DESCARGA"
  | "SAIDA"
  | "PRE_OPERACAO"
  | "INTERMEDIARIA"
  | "POS_OPERACAO"
  | MomentoCampoCaptura;
export type CampoCapturaDirecao = "ENTRADA" | "INTERNA" | "SAIDA";
export type SubjectTypePesagem = "VEICULO" | "PRODUTO" | "VOLUME" | "ANIMAL";
export type TipoPesagemOrdem =
  | "UNICA"
  | "DUPLA"
  | "DUPLA_ENTRADA_DESCARGA"
  | "DUPLA_SAIDA_CARREGAMENTO"
  | "MULTIPLA";

export interface ConfiguracaoPesagemAlvo {
  id?: string | null;
  tenant_id: string;
  alvo_tipo: "PRODUTO" | "COMMODITY";
  alvo_id: string;
  passa_pela_balanca: boolean;
  subject_type_padrao?: SubjectTypePesagem | null;
  tipo_pesagem_entrada?: TipoPesagemOrdem | null;
  tipo_pesagem_saida?: TipoPesagemOrdem | null;
  tipo_pesagem_interna?: TipoPesagemOrdem | null;
}

export const TIPOS_PESAGEM_POR_DIRECAO: Record<CampoCapturaDirecao, { value: TipoPesagemOrdem; label: string }[]> = {
  ENTRADA: [
    { value: "UNICA", label: "Pesagem única" },
    { value: "DUPLA", label: "Pesagem dupla" },
    { value: "DUPLA_ENTRADA_DESCARGA", label: "Dupla: entrada e descarga" },
    { value: "MULTIPLA", label: "Pesagem múltipla" },
  ],
  SAIDA: [
    { value: "UNICA", label: "Pesagem única" },
    { value: "DUPLA", label: "Pesagem dupla" },
    { value: "DUPLA_SAIDA_CARREGAMENTO", label: "Dupla: saída e carregamento" },
    { value: "MULTIPLA", label: "Pesagem múltipla" },
  ],
  INTERNA: [
    { value: "UNICA", label: "Pesagem única" },
    { value: "DUPLA", label: "Pesagem dupla" },
    { value: "MULTIPLA", label: "Pesagem múltipla" },
  ],
};

export interface PondaxisCampoCaptura {
  id: string;
  tenant_id: string;
  pondaxis_id?: string | null;
  chave: string;
  rotulo: string;
  tipo: CampoCapturaTipo;
  opcoes?: string[] | null;
  unidade?: string | null;
  valor_padrao?: string | null;
  classificacao_papel?: ClassificacaoPapel;
  obrigatorio_padrao: boolean;
  etapas_padrao: CampoCapturaEtapa[];
  direcoes_padrao: CampoCapturaDirecao[];
  status: "ATIVO" | "INATIVO";
  last_synced_at?: string | null;
}

export interface PondaxisEstacaoCampoCaptura {
  id?: string;
  station_id: string;
  campo_captura_id: string;
  pondaxis_campo_id?: string | null;
  chave: string;
  rotulo: string;
  tipo: CampoCapturaTipo;
  ordem: number;
  obrigatorio?: boolean | null;
  etapas?: CampoCapturaEtapa[] | null;
  obrigatorio_efetivo?: boolean;
  etapas_efetivas?: CampoCapturaEtapa[];
}

export interface PondaxisGrupoCampoItem {
  id?: string;
  campo_captura_id: string;
  chave: string;
  rotulo: string;
  tipo: CampoCapturaTipo;
  ordem: number;
  ativo: boolean;
  obrigatorio: boolean;
  etapas?: CampoCapturaEtapa[] | null;
  direcoes?: CampoCapturaDirecao[] | null;
}

export interface PondaxisGrupoCaptura {
  id: string;
  tenant_id: string;
  pondaxis_id?: string | null;
  nome: string;
  descricao?: string | null;
  etapas_padrao: CampoCapturaEtapa[];
  direcoes_padrao: CampoCapturaDirecao[];
  status: "ATIVO" | "INATIVO";
  itens: PondaxisGrupoCampoItem[];
}

export interface PondaxisProdutoGrupoCaptura {
  id?: string;
  produto_id: string;
  grupo_id: string;
  ordem: number;
  grupo: PondaxisGrupoCaptura;
}

export interface PondaxisCommodityGrupoCaptura {
  id?: string;
  commodity_id: string;
  grupo_id: string;
  ordem: number;
  grupo: PondaxisGrupoCaptura;
}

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
  tipo?: "RODOVIARIA" | "CURRAL" | "ESTOQUE" | string;
  perfil_operacional?: "RODOVIARIO_SACARIA" | "RODOVIARIO_SIMPLES" | "PECUARIA" | "ESTOQUE" | string | null;
  capacidade_maxima_kg?: number | string | null;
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
  descricao?: string;
  tipo_balanca?: "RODOVIARIA" | "CURRAL" | "ESTOQUE" | string;
  modo_pesagem?: string;
  placa?: string;
  motorista_documento?: string;
  produto_codigo?: string;
  produto_nome?: string;
  commodity_codigo?: string;
  commodity_nome?: string;
  safra_nome?: string;
  talhao_nome?: string;
  numero_romaneio?: string;
  participante_documento?: string;
  filial_documento?: string;
  lote_codigo?: string;
  lote_nome?: string;
  animal_nome?: string;
  animal_brinco?: string;
  categoria_animal_codigo?: string;
  pedido_numero?: string;
  fornecedor_nome?: string;
  deposito_nome?: string;
  quantidade_cabecas?: number;
  peso_previsto_kg?: number;
  fracionado?: boolean;
  observacoes?: string;
  criado_por_nome?: string;
  criado_por_email?: string;
  solicitante_nome?: string;
  usuario_nome?: string;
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
  created_by?: string | null;
  created_by_name?: string | null;
  usuario_nome?: string | null;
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
