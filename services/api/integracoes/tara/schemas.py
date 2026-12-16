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
        if isinstance(self.contexto, dict) and "campos_captura" in self.contexto and self.contexto["campos_captura"] is not None:
            raw_fields = self.contexto["campos_captura"]
            if not isinstance(raw_fields, list):
                raise ValueError("contexto.campos_captura deve ser uma lista")
            self.contexto["campos_captura"] = [
                CampoCapturaOrdem.model_validate(item).model_dump(mode="json")
                for item in raw_fields
            ]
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
    "campos-captura",
    "grupos-campos-captura",
]

TipoCampoCaptura = Literal["TEXTO", "NUMERO", "BOOLEANO", "SELECAO"]
ClassificacaoPapel = Literal["NENHUM", "UMIDADE", "IMPUREZA", "DEFEITO", "SAFRA"]
EtapaCampoCaptura = Literal[
    "UNICA",
    "CHEGADA",
    "POS_DESCARGA",
    "SAIDA",
    "PRE_OPERACAO",
    "INTERMEDIARIA",
    "POS_OPERACAO",
    "ABERTURA",
    "FECHAMENTO",
]
MomentoCampoCaptura = Literal["ABERTURA", "INTERMEDIARIA", "FECHAMENTO"]
AlvoPesagemTipo = Literal["PRODUTO", "COMMODITY"]
SubjectTypePesagem = Literal["VEICULO", "PRODUTO", "VOLUME", "ANIMAL"]
DirecaoCampoCaptura = Literal["ENTRADA", "INTERNA", "SAIDA"]
StatusCampoCaptura = Literal["ATIVO", "INATIVO"]
TipoPesagemOrdem = Literal[
    "UNICA",
    "DUPLA",
    "DUPLA_ENTRADA_DESCARGA",
    "DUPLA_SAIDA_CARREGAMENTO",
    "MULTIPLA",
]


class _CampoCapturaBase(BaseModel):
    chave: str = Field(min_length=1, max_length=120, pattern=r"^[a-zA-Z0-9_.-]+$")
    rotulo: str = Field(min_length=1, max_length=160)
    tipo: TipoCampoCaptura
    opcoes: list[str] | None = None
    unidade: str | None = Field(default=None, max_length=30)
    valor_padrao: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def validar_opcoes_selecao(self) -> "_CampoCapturaBase":
        if self.tipo == "SELECAO":
            opcoes_limpas = [o.strip() for o in (self.opcoes or []) if isinstance(o, str) and o.strip()]
            if not opcoes_limpas:
                raise ValueError("opcoes é obrigatório e não pode ser vazio quando tipo = SELECAO")
            self.opcoes = opcoes_limpas
        elif self.opcoes is not None:
            self.opcoes = [o.strip() for o in self.opcoes if isinstance(o, str) and o.strip()] or None
        return self


class CampoCapturaCreate(_CampoCapturaBase):
    """Cadastro de Campo Dinâmico de Captura no DeepFarms."""

    classificacao_papel: ClassificacaoPapel = "NENHUM"
    # Deprecated: condições de obrigatoriedade, etapas e direções agora vivem no Grupo/Item do Grupo.
    obrigatorio_padrao: bool = False
    etapas_padrao: list[EtapaCampoCaptura] = Field(default_factory=list)
    direcoes_padrao: list[DirecaoCampoCaptura] = Field(default_factory=list)
    status: StatusCampoCaptura = "ATIVO"


class CampoCapturaUpdate(BaseModel):
    """Atualização parcial de Campo Dinâmico de Captura."""

    rotulo: str | None = Field(default=None, min_length=1, max_length=160)
    tipo: TipoCampoCaptura | None = None
    opcoes: list[str] | None = None
    unidade: str | None = Field(default=None, max_length=30)
    valor_padrao: str | None = Field(default=None, max_length=255)
    classificacao_papel: ClassificacaoPapel | None = None
    obrigatorio_padrao: bool | None = None
    etapas_padrao: list[EtapaCampoCaptura] | None = None
    direcoes_padrao: list[DirecaoCampoCaptura] | None = None
    status: StatusCampoCaptura | None = None


class CampoCapturaResponse(CampoCapturaCreate):
    """Representação persistida de Campo Dinâmico de Captura."""

    id: str
    tenant_id: str
    pondaxis_id: str | None = None
    last_synced_at: str | None = None


class CampoCapturaOrdem(_CampoCapturaBase):
    """Campo pontual enviado em contexto.campos_captura no POST /v1/orders."""

    obrigatorio: bool = False
    momentos: list[MomentoCampoCaptura] = Field(default_factory=list)
    etapas: list[EtapaCampoCaptura] = Field(default_factory=list)
    direcoes: list[DirecaoCampoCaptura] = Field(default_factory=list)


class EstacaoCampoCapturaItem(BaseModel):
    """Associação de um campo de captura a uma estação Pondaxis."""

    campo_captura_id: str = Field(min_length=1, max_length=64)
    ordem: int = Field(default=0, ge=0)
    obrigatorio: bool | None = None
    etapas: list[EtapaCampoCaptura] | None = None


class EstacaoCamposCapturaPut(BaseModel):
    """Payload para associar campos de captura a uma estação Pondaxis."""

    campos_captura: list[EstacaoCampoCapturaItem] = Field(default_factory=list)
    sincronizar_pondaxis: bool = True


class GrupoCampoItemInput(BaseModel):
    """Campo de captura associado a um grupo com ordem e sobrescritas opcionais."""

    campo_captura_id: str = Field(min_length=1, max_length=64)
    ordem: int = Field(default=0, ge=0)
    ativo: bool = True
    obrigatorio: bool = False
    etapas: list[EtapaCampoCaptura] | None = None
    direcoes: list[DirecaoCampoCaptura] | None = None


class GrupoCapturaCreate(BaseModel):
    """Cadastro de Grupo de Campos de Captura com momentos e direções em que se aplica."""

    nome: str = Field(min_length=1, max_length=140)
    descricao: str | None = Field(default=None, max_length=255)
    etapas_padrao: list[EtapaCampoCaptura] = Field(default_factory=list)
    direcoes_padrao: list[DirecaoCampoCaptura] = Field(default_factory=list)
    status: StatusCampoCaptura = "ATIVO"
    itens: list[GrupoCampoItemInput] = Field(default_factory=list)


class GrupoCapturaUpdate(BaseModel):
    """Atualização parcial de Grupo de Campos de Captura e seus itens."""

    nome: str | None = Field(default=None, min_length=1, max_length=140)
    descricao: str | None = Field(default=None, max_length=255)
    etapas_padrao: list[EtapaCampoCaptura] | None = None
    direcoes_padrao: list[DirecaoCampoCaptura] | None = None
    status: StatusCampoCaptura | None = None
    itens: list[GrupoCampoItemInput] | None = None


class ConfiguracaoPesagemPut(BaseModel):
    """Configuração de pesagem por Produto ou Commodity."""

    passa_pela_balanca: bool = False
    subject_type_padrao: SubjectTypePesagem | None = None
    tipo_pesagem_entrada: TipoPesagemOrdem | None = None
    tipo_pesagem_saida: TipoPesagemOrdem | None = None
    tipo_pesagem_interna: TipoPesagemOrdem | None = None


class ConfiguracaoPesagemResponse(ConfiguracaoPesagemPut):
    """Resposta da configuração de pesagem de um alvo."""

    id: str | None = None
    tenant_id: str
    alvo_tipo: AlvoPesagemTipo
    alvo_id: str


class ProdutoGrupoItemInput(BaseModel):
    """Grupo vinculado a um produto."""

    grupo_id: str = Field(min_length=1, max_length=64)
    ordem: int = Field(default=0, ge=0)


class ProdutoGruposCapturaPut(BaseModel):
    """Associação ordenada (0, 1 ou N) de grupos de captura a um produto."""

    grupos: list[ProdutoGrupoItemInput] = Field(default_factory=list)


class CommodityGruposCapturaPut(BaseModel):
    """Associação ordenada (0, 1 ou N) de grupos de captura a uma commodity."""

    grupos: list[ProdutoGrupoItemInput] = Field(default_factory=list)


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
