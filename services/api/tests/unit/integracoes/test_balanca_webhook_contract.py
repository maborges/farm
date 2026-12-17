from __future__ import annotations

import base64
import hashlib
import hmac
import time
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import pytest
from integracoes.balanca.schemas import BalancaEventEnvelope
from integracoes.balanca.webhook import WebhookIngestionError, accept_event, to_domain_event, verify_signature


def _envelope() -> BalancaEventEnvelope:
    tenant_id = uuid4()
    return BalancaEventEnvelope(
        event_id=uuid4(), idempotency_key="capture:abc", capture_id="abc",
        event_type="balanca.pesagem.concluida.v1", event_version="v1",
        occurred_at="2026-08-28T12:00:00Z", received_at="2026-08-28T12:00:01Z",
        account_id=uuid4(), client_system="deepfarms", client_tenant_id=str(tenant_id),
        correlation_id="correlation-1", external_reference="pecuaria:animal:" + str(uuid4()),
        entity_id=uuid4(), payload={"peso_liquido_kg": "10"},
    )


def test_signature_covers_method_path_timestamp_and_raw_body() -> None:
    body = b'{"event_id":"x"}'
    timestamp = str(int(time.time()))
    secret = "shared-secret"
    message = b"\n".join((b"POST", b"/api/v1/integracoes/balanca/events", timestamp.encode(), body))
    digest = base64.b64encode(hmac.new(secret.encode(), message, hashlib.sha256).digest()).decode()
    headers = {
        "X-TARA-Timestamp": timestamp,
        "X-TARA-Signature": "sha256=" + digest,
        "X-TARA-Event-Id": str(uuid4()),
    }
    with pytest.raises(WebhookIngestionError) as error:
        verify_signature(body + b"tampered", headers, "/api/v1/integracoes/balanca/events", secret, 300)
    assert error.value.status_code == 401


def test_signature_valida_com_segredo_compartilhado() -> None:
    body = b'{"event":"pesagem"}'
    timestamp = str(int(time.time()))
    secret = "shared-secret"
    event_id = str(uuid4())
    path = "/api/v1/integracoes/balanca/events"
    message = b"\n".join((b"POST", path.encode(), timestamp.encode(), body))
    digest = base64.b64encode(hmac.new(secret.encode(), message, hashlib.sha256).digest()).decode()
    verify_signature(
        body,
        {"x-tara-timestamp": timestamp, "x-tara-signature": "sha256=" + digest, "x-tara-event-id": event_id},
        path,
        secret,
        300,
    )


def test_envelope_translates_to_internal_event_and_preserves_metadata() -> None:
    envelope = _envelope()
    event = to_domain_event(envelope)
    assert event.tenant_id == UUID(envelope.client_tenant_id)
    assert event.event_id == envelope.event_id
    assert event.metadata["external_reference"] == envelope.external_reference


@pytest.mark.parametrize("prefix", [
    "operacional:compra", "operacional:compra_item", "agricola:romaneio",
    "financeiro:comercializacao", "pecuaria:animal", "pecuaria:lote",
])
def test_evento_reabertura_e_roteado_com_versao_por_referencia(prefix: str) -> None:
    envelope = _envelope().model_copy(update={
        "event_type": "balanca.ordem.reaberta.v1",
        "external_reference": f"{prefix}:{uuid4()}:session1",
        "payload": {"ordem_id": "order-1", "referencia_externa": f"{prefix}:ref",
                    "status": "PENDENTE", "contexto": {"reabertura_versao": 3}},
    })
    event = to_domain_event(envelope)
    assert event.event_type == "balanca.ordem.reaberta.v1"
    assert event.entity_type == "ordem_pesagem"
    assert event.metadata["payload"]["contexto"]["reabertura_versao"] == 3


@pytest.mark.asyncio
async def test_evento_duplicado_por_event_id_nao_publica_novamente(monkeypatch) -> None:
    envelope = _envelope()

    class ExistingEvent:
        pass

    class Session:
        async def execute(self, *_args, **_kwargs):
            return None

        async def get(self, *_args, **_kwargs):
            return ExistingEvent()

    publish = AsyncMock()
    monkeypatch.setattr("integracoes.balanca.webhook.enqueue_domain_event", publish)
    assert await accept_event(Session(), envelope) is False
    publish.assert_not_awaited()


def test_webhook_credential_response_aceita_balanca_account_id_do_orm() -> None:
    from datetime import datetime, timezone
    from types import SimpleNamespace
    from integracoes.balanca.webhook_router import BalancaWebhookCredentialResponse

    account_id = uuid4()
    now = datetime.now(timezone.utc)
    orm_row = SimpleNamespace(balanca_account_id=account_id, status="ATIVO", rotated_at=now)
    parsed = BalancaWebhookCredentialResponse.model_validate(orm_row, from_attributes=True)
    assert parsed.account_id == account_id
    assert parsed.status == "ATIVO"
    assert parsed.rotated_at == now
