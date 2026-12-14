"""Contratos públicos da integração HTTP com a Plataforma Pondaxis."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, HttpUrl, model_validator


class TaraConfigUpsert(BaseModel):
    """Dados persistidos para conectar uma Conta Pondaxis."""

    base_url: HttpUrl
    client_id: str = Field(min_length=1, max_length=160)
    client_secret: str | None = Field(default=None, min_length=1, max_length=512)
    client_system: str | None = Field(default=None, min_length=1, max_length=80)
    client_tenant_id: str | None = Field(default=None, min_length=1, max_length=160)


class TaraConfigResponse(BaseModel):
    """Configuração Pondaxis sem materializar o segredo."""

    id: int
    tenant_id: str
    base_url: str
    client_id: str
    client_secret_configured: bool
    client_system: str | None = None
    client_tenant_id: str | None = None
    tara_client_id: str | None = None
    status: str


class TaraOrderCreate(BaseModel):
    """Ordem criada pelo sistema consumidor."""

    client_system: str = Field(min_length=1, max_length=80)
    client_tenant_id: str = Field(min_length=1, max_length=120)
    external_reference: str = Field(min_length=1, max_length=180)
    correlation_id: str = Field(min_length=1, max_length=120)
    subject_type: Literal["VEICULO", "ANIMAL", "PRODUTO", "VOLUME"]
    estacao_id: str | None = Field(default=None, min_length=1, max_length=120)
    tipo_pesagem: Literal[
        "UNICA",
        "DUPLA",
        "DUPLA_ENTRADA_DESCARGA",
        "DUPLA_SAIDA_CARREGAMENTO",
        "MULTIPLA",
    ]
    natureza_operacao: Literal[
        "RECEBIMENTO", "EXPEDICAO", "TRANSFERENCIA", "DEVOLUCAO", "OUTRA"
    ] | None = None
    modalidade: Literal["UNICA", "MULTIPLA"] | None = None
    origem_operacao: Literal["EXTERNA"] = "EXTERNA"
    operation_local_id: str | None = Field(default=None, min_length=1, max_length=120)
    data_agendada: str | None = Field(default=None, max_length=32)
    numero_documento_fiscal: str | None = Field(default=None, max_length=60)
    contexto: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validar_operacao_multipla(self) -> TaraOrderCreate:
        if self.tipo_pesagem == "MULTIPLA":
            if self.natureza_operacao is None:
                raise ValueError("natureza_operacao é obrigatória para pesagem MULTIPLA")
            if self.modalidade not in (None, "MULTIPLA"):
                raise ValueError("modalidade deve ser MULTIPLA quando tipo_pesagem for MULTIPLA")
        return self


class TaraClientRegistration(BaseModel):
    """Identidade idempotente do sistema consumidor dentro da Conta."""

    sistema_cliente: str = Field(min_length=1, max_length=80)
    tenant_cliente_id: str = Field(min_length=1, max_length=160)
    nome_exibicao: str = Field(min_length=1, max_length=160)


class TaraOperatorCreate(BaseModel):
    """Projeção mínima de operador enviada pelo sistema cliente."""

    # Pondaxis OperatorIn limits codigo to 40 and nome_exibicao to 150.
    external_id: str = Field(min_length=1, max_length=40)
    display_name: str = Field(min_length=1, max_length=150)
    status: Literal["ATIVO", "INATIVO", "REVOGADO"] = "ATIVO"


class TaraWeighingPage(BaseModel):
    """Página opaca de pesagens retornada pelo Pondaxis."""

    items: list[dict[str, Any]] = Field(default_factory=list)
    next_cursor: str | None = None


CatalogKind = Literal[
    "produtos",
    "sacarias",
    "participantes",
    "motoristas",
    "veiculos",
    "lotes",
    "categorias",
]


class CatalogImportRequest(BaseModel):
    """Lote de itens para sincronização de catálogo no Pondaxis."""

    items: list[dict[str, Any]] = Field(default_factory=list)


class OfficialMarkCreate(BaseModel):
    """Eleição de marco oficial para ordens de pesagem múltipla."""

    pesagem_entrada_id: str | None = None
    pesagem_saida_id: str | None = None
    justificativa: str = Field(min_length=1, max_length=500)


class WeighingReconcileRequest(BaseModel):
    """Conciliação de pesagem avulsa no Pondaxis."""

    status: Literal["VINCULADA", "CRIAR_ORDEM", "PENDENTE_RECONCILIACAO", "REJEITADA"]
    ordem_id: str | None = None
    ordem: dict[str, Any] | None = None


class DeliveryAckRequest(BaseModel):
    """Confirmação de leitura de eventos do outbox."""

    event_ids: list[str] = Field(min_length=1)


class OrderStationUpdate(BaseModel):
    """Redirecionamento de estação para ordem pendente ou em pesagem."""

    estacao_id: str | None = None


class TaraOrderUpdate(BaseModel):
    """Atualização de contexto, correlação ou estação em ordem pendente/em pesagem."""

    correlation_id: str | None = Field(default=None, min_length=1, max_length=120)
    estacao_id: str | None = Field(default=None, min_length=1, max_length=120)
    contexto: dict[str, Any] | None = None


class TaraOrderCancelRequest(BaseModel):
    """Cancelamento ou aborto de ordem de pesagem."""

    motivo: str | None = Field(default=None, max_length=500)
    abort_in_progress: bool = False
