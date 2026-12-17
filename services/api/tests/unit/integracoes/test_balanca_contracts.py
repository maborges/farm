from datetime import datetime, timezone
from uuid import uuid4

import pytest
from pydantic import ValidationError

from integracoes.balanca import BalancaEventEnvelope, BalancaOrderRequest
from integracoes.balanca.events import completed_weighing_metadata, completed_weighing_weights
from integracoes.tara.schemas import TaraOrderCreate


def test_ordem_balanca_exige_referencia_externa_e_correlacao() -> None:
    with pytest.raises(ValidationError):
        BalancaOrderRequest(
            client_system="deepfarms",
            client_tenant_id="tenant-a",
            external_reference="",
            correlation_id="corr-1",
            subject_type="VEICULO",
            tipo_pesagem="UNICA",
        )


def test_contrato_tara_aceita_multipla_com_natureza_e_identidade_local_opcional() -> None:
    order = TaraOrderCreate(
        client_system="deepfarms",
        client_tenant_id="tenant-a",
        external_reference="operacional:compra:pedido-1",
        correlation_id="corr-1",
        subject_type="VEICULO",
        tipo_pesagem="MULTIPLA",
        modalidade="MULTIPLA",
        natureza_operacao="RECEBIMENTO",
        contexto={"carga": {"produto": {"codigo_externo": "CAF-001"}}},
    )
    assert order.origem_operacao == "EXTERNA"
    assert order.modalidade == "MULTIPLA"
    assert order.natureza_operacao == "RECEBIMENTO"
    assert order.operation_local_id is None


def test_contrato_tara_rejeita_multipla_sem_natureza() -> None:
    with pytest.raises(ValidationError):
        TaraOrderCreate(
            client_system="deepfarms",
            client_tenant_id="tenant-a",
            external_reference="external-1",
            correlation_id="corr-1",
            subject_type="VEICULO",
            tipo_pesagem="MULTIPLA",
        )


def test_contrato_de_operador_respeita_limites_pondaxis() -> None:
    from pydantic import ValidationError
    from integracoes.tara.schemas import TaraOperatorCreate

    TaraOperatorCreate(external_id="o" * 40, display_name="n" * 150)
    with pytest.raises(ValidationError):
        TaraOperatorCreate(external_id="o" * 41, display_name="Operador")
    with pytest.raises(ValidationError):
        TaraOperatorCreate(external_id="op-1", display_name="n" * 151)


def test_contrato_legado_de_balanca_permanece_alias_compativel() -> None:
    order = BalancaOrderRequest(
        client_system="deepfarms",
        client_tenant_id="tenant-a",
        external_reference="pecuaria:animal:1",
        correlation_id="corr-1",
        subject_type="ANIMAL",
        tipo_pesagem="UNICA",
    )
    assert isinstance(order, TaraOrderCreate)


def test_evento_balanca_tem_envelope_versionado() -> None:
    tenant_id = uuid4()
    event = BalancaEventEnvelope(
        event_id=uuid4(),
        idempotency_key="pesagem-1-concluida",
        capture_id="capture-1",
        event_type="balanca.pesagem.concluida.v1",
        event_version="v1",
        occurred_at=datetime.now(timezone.utc),
        received_at=datetime.now(timezone.utc),
        account_id=uuid4(),
        client_system="deepfarms",
        client_tenant_id=str(tenant_id),
        correlation_id="corr-1",
        external_reference="compra-1",
        entity_id=uuid4(),
        payload={"peso_liquido_kg": "100.000"},
    )

    assert event.event_version == "v1"
    assert event.payload["peso_liquido_kg"] == "100.000"


def test_referencia_externa_e_payload_sao_normalizados_para_consumidores() -> None:
    event = type(
        "ExternalEvent",
        (),
        {
            "external_reference": "operacional:compra:" + str(uuid4()),
            "payload": {"peso_aferido_kg": "1500.000", "peso_tara_kg": "500.000"},
            "metadata": {},
        },
    )()

    metadata = completed_weighing_metadata(event)

    assert metadata["origem_tipo"] == "COMPRA"
    assert metadata["peso_bruto_kg"] == "1500.000"
    assert metadata["peso_tara_kg"] == "500.000"


def test_peso_tara_ausente_preservado_e_liquido_oficial_tem_precedencia() -> None:
    gross, tare, net = completed_weighing_weights({
        "peso_bruto_kg": "1000", "peso_tara_kg": None, "peso_liquido_kg": "873.5"
    })
    assert gross == 1000
    assert tare is None
    assert net == 873.5

    gross, tare, net = completed_weighing_weights({"peso_bruto_kg": "1000", "peso_tara_kg": None})
    assert tare is None
    assert net == 1000
