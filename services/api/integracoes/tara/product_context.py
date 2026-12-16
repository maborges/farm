"""Referências de produtos locais enviadas dentro do contexto de ordens Pondaxis."""

from __future__ import annotations

from copy import deepcopy
from typing import Any


def product_reference(
    product_id: object,
    code: str | None,
    description: str | None,
) -> dict[str, Any]:
    """Gera identificadores externos estáveis para o produto DeepFarms."""
    external_id = str(product_id)
    resolved_code = (code.strip() if code and code.strip() else external_id[:12]).upper()
    resolved_description = description.strip() if description and description.strip() else None
    nested = {
        "produto_id": external_id,
        "id": external_id,
        "external_id": external_id,
        "codigo_externo": resolved_code,
        "codigo": resolved_code,
    }
    if resolved_description:
        nested["descricao"] = resolved_description
    reference = {
        "produto_id": external_id,
        "produto_codigo": resolved_code,
        "produto": nested,
        "carga": {"produto": dict(nested)},
    }
    if resolved_description:
        reference["produto_descricao"] = resolved_description
    return reference


def merge_order_context(existing: dict[str, Any] | None, updates: dict[str, Any]) -> dict[str, Any]:
    """Mescla contexto sem apagar valores existentes com campos vazios."""
    return _merge_values(existing or {}, updates)


def _merge_values(existing: dict[str, Any], updates: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(existing)
    for key, value in updates.items():
        if _is_empty(value):
            continue
        previous = merged.get(key)
        if isinstance(previous, dict) and isinstance(value, dict):
            merged[key] = _merge_values(previous, value)
        else:
            merged[key] = deepcopy(value)
    return merged


def _is_empty(value: Any) -> bool:
    return value is None or isinstance(value, str) and not value.strip()
