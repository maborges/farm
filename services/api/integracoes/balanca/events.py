from __future__ import annotations

from decimal import Decimal
from typing import Any
from uuid import UUID


BALANCA_COMPLETED_EVENT = "balanca.pesagem.concluida.v1"
BALANCA_STEP_REGISTERED_EVENT = "balanca.pesagem.etapa_registrada.v1"
BALANCA_ORDER_CANCELED_EVENT = "balanca.ordem.cancelada.v1"
BALANCA_ORDER_REOPENED_EVENT = "balanca.ordem.reaberta.v1"

_REFERENCE_TYPES = {
    "agricola:romaneio": "COLHEITA",
    "financeiro:comercializacao": "VENDA",
    "operacional:compra": "COMPRA",
    "operacional:compra_item": "COMPRA_ITEM",
    "pecuaria:animal": "PECUARIA",
    "pecuaria:lote": "PECUARIA_LOTE",
}


def completed_weighing_metadata(event: Any) -> dict[str, Any]:
    """Normaliza o envelope externo para os consumidores legados do DeepFarms."""

    metadata = dict(getattr(event, "metadata", {}) or {})
    payload = metadata.get("payload") or getattr(event, "payload", None) or {}
    external_reference = metadata.get("external_reference") or getattr(
        event, "external_reference", None
    )
    if not external_reference:
        return metadata

    parts = str(external_reference).split(":")
    if len(parts) < 3:
        return metadata
    prefix = f"{parts[0]}:{parts[1]}"
    origin_id = parts[2]
    sessao = parts[3] if len(parts) >= 4 else None
    origin_type = _REFERENCE_TYPES.get(prefix)
    if not origin_type:
        return metadata
    try:
        UUID(origin_id)
    except ValueError:
        return metadata

    contexto = payload.get("contexto") or metadata.get("contexto") or {}
    if not isinstance(contexto, dict):
        contexto = {}
    raw_dados_captura = contexto.get("dados_captura")
    if not isinstance(raw_dados_captura, dict):
        raw_dados_captura = payload.get("dados_captura")
    dados_captura = dict(raw_dados_captura) if isinstance(raw_dados_captura, dict) else {}

    normalized = {
        **metadata,
        "origem_tipo": origin_type,
        "origem_id": origin_id,
        "sessao_pesagem": sessao,
        "contexto": contexto,
        "dados_captura": dados_captura,
        "etapa": payload.get("etapa"),
        "ordem_pesagem_id": payload.get("ordem_id") or payload.get("ordem_pesagem_id") or metadata.get("ordem_pesagem_id"),
        "reabertura_versao": (payload.get("contexto") or {}).get("reabertura_versao"),
        "peso_bruto_kg": payload.get("peso_bruto_kg", payload.get("peso_aferido_kg")),
        "peso_tara_kg": payload.get("peso_tara_kg"),
        "peso_liquido_kg": payload.get("peso_liquido_kg"),
    }
    return normalized


def completed_weighing_weights(metadata: dict[str, Any]) -> tuple[Decimal, Decimal | None, Decimal]:
    """Normalize gross, nullable tare, and official net weight from a completion event.

    Args:
        metadata: Result fields produced by ``completed_weighing_metadata``.
    Return:
        Gross, nullable tare, and net weight. Legacy events without net are
        calculated from gross minus tare; an absent tare contributes zero only
        to that calculation and remains ``None`` in the returned tuple.
    Raises:
        KeyError: If gross weight is absent.
        InvalidOperation: If a provided weight is not numeric.
    """
    gross = Decimal(str(metadata["peso_bruto_kg"]))
    tare_value = metadata.get("peso_tara_kg")
    tare = Decimal(str(tare_value)) if tare_value is not None else None
    net_value = metadata.get("peso_liquido_kg")
    net = Decimal(str(net_value)) if net_value is not None else gross - (tare or Decimal("0"))
    return gross, tare, net
