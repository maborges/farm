from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
import pytest

from integracoes.balanca.schemas import BalancaEventEnvelope
from integracoes.balanca.webhook import accept_event, verify_signature
from integracoes.tara.client import PondaxisClient, to_array, to_paginated


def test_to_array_normaliza_array_direto_e_paginado() -> None:
    assert to_array([{"id": "1"}]) == [{"id": "1"}]
    assert to_array({"items": [{"id": "2"}], "next_cursor": "abc"}) == [{"id": "2"}]
    assert to_array(None) == []
    assert to_array({}) == []
    assert to_array("invalid") == []


def test_to_paginated_normaliza_cursor_e_array() -> None:
    assert to_paginated({"items": [{"id": "1"}], "next_cursor": "cur-1"}) == {
        "items": [{"id": "1"}],
        "next_cursor": "cur-1",
    }
    assert to_paginated([{"id": "2"}]) == {"items": [{"id": "2"}], "next_cursor": None}
    assert to_paginated(None) == {"items": [], "next_cursor": None}


@pytest.mark.asyncio
async def test_client_list_events_normaliza_array_direto_e_paginacao_pending() -> None:
    client = PondaxisClient("http://localhost:8010", "cid", "csec")
    events_resp = httpx.Response(
        200,
        json=[{"id": "ev-1", "event_type": "balanca.pesagem.concluida.v1"}],
        request=httpx.Request("GET", "http://localhost:8010/v1/events"),
    )
    pending_resp = httpx.Response(
        200,
        json={"items": [{"id": "ev-2"}], "next_cursor": "c2"},
        request=httpx.Request("GET", "http://localhost:8010/v1/delivery/pending"),
    )
    with patch("httpx.AsyncClient.request", new_callable=AsyncMock, side_effect=[events_resp, pending_resp]):
        events = await client.list_events()
        pending = await client.list_pending_delivery()
    assert isinstance(events, list) and events[0]["id"] == "ev-1"
    assert pending == {"items": [{"id": "ev-2"}], "next_cursor": "c2"}


@pytest.mark.asyncio
async def test_client_stations_catalogs_reconcile_e_ack() -> None:
    client = PondaxisClient("http://localhost:8010", "cid", "csec")
    ok_list = httpx.Response(200, json=[{"id": "st-1"}], request=httpx.Request("GET", "http://localhost:8010/v1/stations"))
    ok_post = httpx.Response(200, json={"imported": 1}, request=httpx.Request("POST", "http://localhost:8010/v1/catalogs/produtos/import"))
    with patch("httpx.AsyncClient.request", new_callable=AsyncMock, side_effect=[ok_list, ok_post, ok_post, ok_post]) as req:
        stations = await client.list_stations()
        imp = await client.import_catalog("produtos", [{"external_id": "1", "codigo": "SOJA", "descricao": "Soja"}])
        rec = await client.reconcile_weighing("w-1", {"status": "VINCULADA", "ordem_id": "o-1"})
        ack = await client.ack_delivery(["ev-1"])
    assert stations == [{"id": "st-1"}]
    assert imp == {"imported": 1}
    assert rec == {"imported": 1}
    assert ack == {"imported": 1}
    assert req.call_args_list[1].args[1].endswith("/v1/catalogs/produtos/import")
    assert req.call_args_list[2].args[1].endswith("/v1/weighings/w-1/reconcile")
    assert req.call_args_list[3].args[1].endswith("/v1/delivery/ack")


@pytest.mark.asyncio
async def test_webhook_aceita_test_e_alerta_antifraude_com_hmac(monkeypatch) -> None:
    tenant_id = uuid4()
    account_id = uuid4()
    event_id = uuid4()
    payload = {
        "event_id": str(event_id),
        "event_type": "balanca.alerta.antifraude.v1",
        "event_version": "v1",
        "occurred_at": "2026-12-01T10:00:00Z",
        "account_id": str(account_id),
        "client_tenant_id": str(tenant_id),
        "payload": {"codigo": "EXCESSO_PESO_EIXO", "excesso_kg": 1200},
    }
    raw = json.dumps(payload).encode("utf-8")
    ts = str(int(time.time()))
    secret = "super-secret-pondaxis-123456"
    path = "/api/webhooks/pondaxis"
    msg = b"\n".join((b"POST", path.encode(), ts.encode(), raw))
    sig = "sha256=" + base64.b64encode(hmac.new(secret.encode(), msg, hashlib.sha256).digest()).decode()

    verify_signature(
        raw,
        {"x-tara-timestamp": ts, "x-tara-signature": sig, "x-tara-event-id": str(event_id)},
        path,
        secret,
        300,
    )

    envelope = BalancaEventEnvelope.model_validate(payload)

    class Session:
        def __init__(self) -> None:
            self.added = []

        async def execute(self, *_args, **_kwargs):
            return None

        async def get(self, *_args, **_kwargs):
            return None

        def add(self, obj) -> None:
            self.added.append(obj)

        async def flush(self) -> None:
            return None

        async def commit(self) -> None:
            return None

    publish = AsyncMock()
    monkeypatch.setattr("integracoes.balanca.webhook.enqueue_domain_event", publish)
    assert await accept_event(Session(), envelope) is True
    publish.assert_awaited_once()


@pytest.mark.asyncio
async def test_client_preserva_erro_401_de_backoffice_ao_listar_estacoes() -> None:
    from integracoes.tara.client import TaraApiError

    client = PondaxisClient("http://localhost:8010", "cid", "csec")
    resp = httpx.Response(
        401,
        json={"detail": "Bearer do backoffice ausente"},
        request=httpx.Request("GET", "http://localhost:8010/v1/stations"),
    )
    with patch("httpx.AsyncClient.request", new_callable=AsyncMock, return_value=resp):
        with pytest.raises(TaraApiError, match="backoffice") as exc:
            await client.list_stations()
    assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_router_list_stations_retorna_vazio_quando_endpoint_exige_backoffice() -> None:
    from fastapi import HTTPException
    from integracoes.tara.client import TaraApiError
    from integracoes.tara.router import list_stations

    fake_client = AsyncMock()
    fake_client.list_stations.side_effect = TaraApiError(
        401, "Endpoint exige autenticação de backoffice no Pondaxis (Bearer do backoffice ausente)."
    )
    with patch("integracoes.tara.router.resolve_client", new_callable=AsyncMock, return_value=fake_client):
        assert await list_stations(tenant_id=uuid4(), db=AsyncMock()) == []

    fake_client.list_stations.side_effect = TaraApiError(
        401, "Credencial do sistema cliente não autenticada no Pondaxis."
    )
    with patch("integracoes.tara.router.resolve_client", new_callable=AsyncMock, return_value=fake_client):
        with pytest.raises(HTTPException) as exc:
            await list_stations(tenant_id=uuid4(), db=AsyncMock())
    assert exc.value.status_code == 401
