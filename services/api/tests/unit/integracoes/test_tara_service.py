"""Testes unitários do serviço de integração Pondaxis (TARA)."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from integracoes.tara.client import TaraApiError
from integracoes.tara.service import diagnose_connection


@pytest.mark.asyncio
async def test_diagnose_connection_retorna_invalid_credentials_em_401() -> None:
    """Garante que TaraApiError(401) seja tratado sem gerar NameError/HTTP 500."""
    config = SimpleNamespace(
        configuracoes={
            "base_url": "http://127.0.0.1:8010",
            "client_id": "client-1",
            "client_system": "deepfarms",
            "client_tenant_id": "tenant-1",
        }
    )
    fake_client = SimpleNamespace(
        register_client=AsyncMock(
            side_effect=TaraApiError(401, "Credencial do sistema cliente não autenticada no Pondaxis.")
        )
    )
    fake_db = AsyncMock()

    with (
        patch("integracoes.tara.service._provider", new=AsyncMock(return_value=SimpleNamespace(id=1))),
        patch("integracoes.tara.service._config", new=AsyncMock(return_value=config)),
        patch("integracoes.tara.service.resolve_client", new=AsyncMock(return_value=fake_client)),
    ):
        result = await diagnose_connection(fake_db, "tenant-1")

    assert result["status"] == "INVALID_CREDENTIALS"
    assert result["tara_reachable"] is True
    assert result["credentials_valid"] is False
    assert result["client_authorized"] is False
    assert result["client_registered"] is False


@pytest.mark.asyncio
async def test_diagnose_connection_retorna_tara_unavailable_em_503() -> None:
    """Garante que TaraApiError(503) seja tratado e retorne TARA_UNAVAILABLE."""
    config = SimpleNamespace(
        configuracoes={
            "base_url": "http://127.0.0.1:8010",
            "client_id": "client-1",
            "client_system": "deepfarms",
            "client_tenant_id": "tenant-1",
        }
    )
    fake_client = SimpleNamespace(
        register_client=AsyncMock(side_effect=TaraApiError(503, "Plataforma Pondaxis indisponível"))
    )
    fake_db = AsyncMock()

    with (
        patch("integracoes.tara.service._provider", new=AsyncMock(return_value=SimpleNamespace(id=1))),
        patch("integracoes.tara.service._config", new=AsyncMock(return_value=config)),
        patch("integracoes.tara.service.resolve_client", new=AsyncMock(return_value=fake_client)),
    ):
        result = await diagnose_connection(fake_db, "tenant-1")

    assert result["status"] == "TARA_UNAVAILABLE"
    assert result["tara_reachable"] is False
