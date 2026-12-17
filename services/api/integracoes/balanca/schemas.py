from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from integracoes.tara.schemas import TaraOrderCreate

# Alias transitório: fluxos legados ainda importam este nome, mas o contrato
# canônico de criação de Ordem pertence à integração HTTP com a Plataforma Pondaxis.
BalancaOrderRequest = TaraOrderCreate


class BalancaEventEnvelope(BaseModel):
    """Envelope versionado usado por API, webhook e arquivo."""

    model_config = ConfigDict(extra="allow")

    event_id: UUID
    idempotency_key: str = Field(default="", max_length=180)
    capture_id: str | None = Field(default=None, max_length=120)
    event_type: Literal[
        "balanca.pesagem.concluida.v1",
        "balanca.pesagem.etapa_registrada.v1",
        "balanca.ordem.cancelada.v1",
        "balanca.ordem.reaberta.v1",
        "balanca.alerta.antifraude.v1",
        "tara.webhook.test.v1",
    ]
    event_version: str = Field(default="v1", max_length=16)
    occurred_at: datetime
    received_at: datetime | None = None
    account_id: UUID
    client_system: str = Field(default="DeepFarms", max_length=80)
    client_tenant_id: str = Field(min_length=1, max_length=120)
    correlation_id: str = Field(default="", max_length=160)
    external_reference: str = Field(default="", max_length=160)
    entity_id: UUID | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class BalancaOperatorLink(BaseModel):
    """Vínculo opcional entre operador da Balança e pessoa do cliente."""

    operador_balanca_id: UUID
    pessoa_cliente_id: UUID | None = None
