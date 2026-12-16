from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from integracoes.tara.grupos_captura_service import resolver_tipo_pesagem_para_produtos
from integracoes.tara.schemas import GrupoCapturaCreate


@pytest.mark.asyncio
async def test_resolve_tipo_pesagem_from_active_product_groups() -> None:
    tenant_id = uuid.uuid4()
    produto_id = uuid.uuid4()
    session = AsyncMock()
    session.execute.side_effect = [
        SimpleNamespace(),
        SimpleNamespace(all=lambda: [("Grupo Café", "UNICA")]),
    ]

    tipo = await resolver_tipo_pesagem_para_produtos(session, tenant_id, [produto_id])

    assert tipo == "UNICA"


@pytest.mark.asyncio
async def test_rejects_different_weighing_types_in_groups_for_same_order() -> None:
    tenant_id = uuid.uuid4()
    session = AsyncMock()
    session.execute.side_effect = [
        SimpleNamespace(),
        SimpleNamespace(all=lambda: [("Grupo Chegada", "UNICA"), ("Grupo Saída", "DUPLA")]),
    ]

    with pytest.raises(HTTPException) as error:
        await resolver_tipo_pesagem_para_produtos(session, tenant_id, [uuid.uuid4()])

    assert error.value.status_code == 409
    assert "tipos de pesagem diferentes" in error.value.detail


def test_capture_group_schema_accepts_optional_weighing_type() -> None:
    group = GrupoCapturaCreate(nome="Café", tipo_pesagem_padrao="DUPLA_ENTRADA_DESCARGA")

    assert group.tipo_pesagem_padrao == "DUPLA_ENTRADA_DESCARGA"
    assert GrupoCapturaCreate(nome="Sem tipo").tipo_pesagem_padrao is None
