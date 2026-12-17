from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from events.base import DomainEvent
from integracoes.balanca.events import BALANCA_COMPLETED_EVENT, completed_weighing_metadata
from operacional.compras_event_subscriber import ComprasBalancaEventSubscriber
from pecuaria.event_subscriber_balanca import PecuariaBalancaEventSubscriber


def _event(external_reference: str, payload: dict) -> DomainEvent:
    return DomainEvent(
        event_id=uuid4(),
        tenant_id=uuid4(),
        domain="OPERACAO_PESAGEM",
        event_type=BALANCA_COMPLETED_EVENT,
        source_type="tara",
        entity_type="pesagem",
        entity_id=uuid4(),
        occurred_at=datetime.now(timezone.utc),
        metadata={"external_reference": external_reference, "payload": payload},
    )


@pytest.mark.parametrize(
    ("ref", "expected_tipo", "expected_sessao"),
    [
        (f"operacional:compra:{uuid4()}", "COMPRA", None),
        (f"operacional:compra:{uuid4()}:a1b2c3d4", "COMPRA", "a1b2c3d4"),
        (f"operacional:compra_item:{uuid4()}:deadbeef", "COMPRA_ITEM", "deadbeef"),
        (f"pecuaria:animal:{uuid4()}:11223344", "PECUARIA", "11223344"),
        (f"pecuaria:lote:{uuid4()}:55667788", "PECUARIA_LOTE", "55667788"),
    ],
)
def test_completed_weighing_metadata_suporta_tres_e_quatro_segmentos(
    ref: str, expected_tipo: str, expected_sessao: str | None
) -> None:
    meta = completed_weighing_metadata(
        _event(ref, {"peso_bruto_kg": "1500", "peso_tara_kg": "500", "peso_liquido_kg": "1000"})
    )
    assert meta["origem_tipo"] == expected_tipo
    assert meta["sessao_pesagem"] == expected_sessao
    assert meta["peso_liquido_kg"] == "1000"


@pytest.mark.asyncio
async def test_compras_subscriber_processa_compra_e_compra_item(monkeypatch) -> None:
    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            return None

    atualizar_pedido = AsyncMock()
    atualizar_item = AsyncMock()
    monkeypatch.setattr("operacional.services.compras_service.ComprasService.atualizar_peso_balanca", atualizar_pedido)
    monkeypatch.setattr("operacional.services.compras_service.ComprasService.atualizar_peso_balanca_item", atualizar_item)

    sub = ComprasBalancaEventSubscriber(session=FakeSession())
    pedido_id = uuid4()
    res1 = await sub.handle(
        _event(f"operacional:compra:{pedido_id}:abcd1234", {"peso_bruto_kg": "32000", "peso_tara_kg": "12000"})
    )
    assert res1.status == "processed"
    atualizar_pedido.assert_awaited_once_with(
        pedido_id, 32000.0, 12000.0, ordem_pesagem_id=None, peso_liquido_kg=20000.0
    )

    item_id = uuid4()
    res2 = await sub.handle(
        _event(f"operacional:compra_item:{item_id}:ef123456", {"peso_bruto_kg": "550", "peso_tara_kg": "50"})
    )
    assert res2.status == "processed"
    atualizar_item.assert_awaited_once_with(
        item_id, 550.0, 50.0, ordem_pesagem_id=None, peso_liquido_kg=500.0
    )


@pytest.mark.asyncio
async def test_pesagens_fracionadas_acumulam_uma_vez_e_preservam_captura_por_ordem(monkeypatch) -> None:
    from operacional.services.compras_service import ComprasService
    from operacional.services.compras_recebimento_service import ComprasRecebimentoService

    tenant_id, item_id, pedido_id = uuid4(), uuid4(), uuid4()
    item = SimpleNamespace(
        id=item_id, pedido_id=pedido_id, peso_bruto_kg=None, peso_tara_kg=None,
        peso_liquido_kg=None, dados_captura_json=None,
    )
    movimentos = []

    class Result:
        def __init__(self, value):
            self.value = value

        def scalar_one_or_none(self):
            return self.value

    class Session:
        async def execute(self, statement, *_args, **_kwargs):
            sql = str(statement)
            if "INSERT INTO compras_recebimentos_eventos" in sql:
                order_id = statement.compile().params["ordem_pesagem_id"]
                if any(getattr(ev, "ordem_pesagem_id", None) == order_id for ev in movimentos):
                    return Result(None)
                event_id = uuid4()
                movimentos.append(SimpleNamespace(
                    tipo_evento="PESAGEM_VINCULADA", item_pedido_id=item_id,
                    ordem_pesagem_id=order_id, metadata_json={},
                ))
                return Result(event_id)
            return Result(item)

        async def flush(self):
            return None

    async def listar(_self, _pedido_id):
        return list(movimentos)

    async def registrar(_self, **kwargs):
        movimentos.append(SimpleNamespace(
            tipo_evento=kwargs["tipo_evento"], item_pedido_id=kwargs["item_pedido_id"],
            metadata_json=kwargs["metadata_json"],
        ))

    monkeypatch.setattr(ComprasRecebimentoService, "listar_eventos_pedido", listar)
    monkeypatch.setattr(ComprasRecebimentoService, "registrar_evento", registrar)
    service = ComprasService(Session(), tenant_id)

    await service.atualizar_peso_balanca_item(
        item_id, 1000, 100, {"umidade": 12}, "ord-s1", peso_liquido_kg=875
    )
    await service.atualizar_peso_balanca_item(
        item_id, 500, None, {"impureza": 2}, "ord-s2", peso_liquido_kg=490
    )
    await service.atualizar_peso_balanca_item(
        item_id, 1000, 100, {"umidade": 99}, "ord-s1", peso_liquido_kg=875
    )

    assert item.peso_bruto_kg == 1500
    assert item.peso_liquido_kg == 1365
    assert len(movimentos) == 2
    assert item.dados_captura_json["balanca_ordens"] == {
        "ord-s1": {"FECHAMENTO": {"umidade": 12}},
        "ord-s2": {"FECHAMENTO": {"impureza": 2}},
    }


@pytest.mark.asyncio
async def test_pecuaria_subscriber_processa_lote_coletivo() -> None:
    lote_id = uuid4()
    lote = SimpleNamespace(
        id=lote_id,
        identificacao="Lote Engorda 01",
        quantidade_cabecas=20,
        peso_medio_kg=None,
        peso_inicial_medio_kg=None,
    )
    added: list[object] = []

    class FakeResult:
        def scalars(self):
            return self

        def first(self):
            return lote

    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            return FakeResult()

        def add(self, obj):
            added.append(obj)

        async def flush(self):
            return None

    sub = PecuariaBalancaEventSubscriber(session=FakeSession())
    res = await sub.handle(
        _event(
            f"pecuaria:lote:{lote_id}:99887766",
            {"peso_liquido_kg": "8400", "contexto": {"quantidade_cabecas": 20}},
        )
    )
    assert res.status == "processed"
    assert lote.peso_medio_kg == 420.0
    assert lote.peso_inicial_medio_kg == 420.0
    assert len(added) == 2


def test_tara_order_create_aceita_produto_volume_e_estacao_id() -> None:
    from integracoes.tara.schemas import TaraOrderCreate

    estacao_id = str(uuid4())
    ordem_produto = TaraOrderCreate(
        client_system="deepfarms",
        client_tenant_id=str(uuid4()),
        external_reference=f"operacional:compra_item:{uuid4()}:abcd1234",
        correlation_id="item-1",
        subject_type="PRODUTO",
        estacao_id=estacao_id,
        tipo_pesagem="UNICA",
        contexto={"tipo_balanca": "ESTOQUE", "peso_previsto_kg": 150, "fracionado": False},
    )
    assert ordem_produto.subject_type == "PRODUTO"
    assert str(ordem_produto.estacao_id) == estacao_id

    ordem_volume = TaraOrderCreate(
        client_system="deepfarms",
        client_tenant_id=str(uuid4()),
        external_reference=f"operacional:compra_item:{uuid4()}:ef123456",
        correlation_id="item-2",
        subject_type="VOLUME",
        tipo_pesagem="UNICA",
    )
    assert ordem_volume.subject_type == "VOLUME"


@pytest.mark.asyncio
async def test_redirect_order_station_envia_patch_e_propaga_422(monkeypatch) -> None:
    from integracoes.tara.client import TaraApiError, TaraClient

    client = TaraClient("https://pondaxis.local", "cid", "csecret")
    req_mock = AsyncMock(return_value={"id": "ord-1", "estacao_id": "est-2"})
    monkeypatch.setattr(client, "_request", req_mock)

    res = await client.redirect_order_station("ord-1", "est-2")
    assert res["estacao_id"] == "est-2"
    req_mock.assert_awaited_once_with("PATCH", "/v1/orders/ord-1/station", json={"estacao_id": "est-2"})

    monkeypatch.setattr(client, "_request", AsyncMock(side_effect=TaraApiError(422, "Estação incompatível com a capacidade")))
    with pytest.raises(TaraApiError) as exc_info:
        await client.redirect_order_station("ord-1", "est-3")
    assert exc_info.value.status_code == 422
    assert "incompatível" in exc_info.value.detail


def test_completed_weighing_metadata_propaga_contexto_ajustado_e_multipla() -> None:
    lote_id = uuid4()
    meta = completed_weighing_metadata(
        _event(
            f"pecuaria:lote:{lote_id}:99887766",
            {
                "peso_bruto_kg": "8500",
                "peso_tara_kg": "100",
                "peso_liquido_kg": "8400",
                "contexto": {"quantidade_cabecas": 21, "tipo_balanca": "CURRAL"},
            },
        )
    )
    assert meta["origem_tipo"] == "PECUARIA_LOTE"
    assert meta["contexto"]["quantidade_cabecas"] == 21
    assert meta["peso_liquido_kg"] == "8400"


@pytest.mark.asyncio
async def test_update_e_cancel_order_no_tara_client(monkeypatch) -> None:
    from integracoes.tara.client import TaraApiError, TaraClient

    client = TaraClient("https://pondaxis.local", "cid", "csecret")
    req_mock = AsyncMock(return_value={"id": "ord-1", "status": "PENDENTE"})
    monkeypatch.setattr(client, "_request", req_mock)

    await client.update_order("ord-1", {"contexto": {"placa": "ABC1D23"}})
    req_mock.assert_awaited_with("PATCH", "/v1/orders/ord-1", json={"contexto": {"placa": "ABC1D23"}})

    await client.cancel_order("ord-1", {"motivo": "Desistência", "abort_in_progress": False})
    req_mock.assert_awaited_with(
        "POST", "/v1/orders/ord-1/cancel", json={"motivo": "Desistência", "abort_in_progress": False}
    )

    monkeypatch.setattr(client, "_request", AsyncMock(side_effect=TaraApiError(409, "Ordem em pesagem")))
    with pytest.raises(TaraApiError) as exc_info:
        await client.cancel_order("ord-1", {"abort_in_progress": False})
    assert exc_info.value.status_code == 409


@pytest.mark.parametrize(
    ("event_type", "expected_entity_type"),
    [
        ("balanca.pesagem.etapa_registrada.v1", "etapa_pesagem"),
        ("balanca.ordem.cancelada.v1", "ordem_pesagem"),
    ],
)
def test_novos_eventos_webhook_sao_aceitos_no_envelope_e_domain_event(
    event_type: str, expected_entity_type: str
) -> None:
    from integracoes.balanca.schemas import BalancaEventEnvelope
    from integracoes.balanca.webhook import to_domain_event

    envelope = BalancaEventEnvelope(
        event_id=uuid4(),
        event_type=event_type,
        occurred_at=datetime.now(timezone.utc),
        account_id=uuid4(),
        client_tenant_id=str(uuid4()),
        external_reference=f"operacional:compra:{uuid4()}:abcd1234",
        payload={"etapa": "CHEGADA"},
    )
    domain_event = to_domain_event(envelope)
    assert domain_event.event_type == event_type
    assert domain_event.entity_type == expected_entity_type


@pytest.mark.asyncio
async def test_compras_subscriber_ignora_replay_e_versoes_antigas_de_reabertura(monkeypatch) -> None:
    from integracoes.balanca.events import BALANCA_ORDER_REOPENED_EVENT

    item_id, order_id, pedido_id = uuid4(), uuid4(), uuid4()
    event_v4, event_v3 = uuid4(), uuid4()
    recorded = [SimpleNamespace(tipo_evento="PESAGEM_REABERTA", metadata_json={
        "ordem_pesagem_id": str(order_id), "reabertura_versao": 4,
        "webhook_event_id": str(event_v4),
    })]

    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            return SimpleNamespace(scalar_one_or_none=lambda: pedido_id)

    async def listar(_self, _pedido_id):
        return recorded

    registrar = AsyncMock()
    monkeypatch.setattr("operacional.services.compras_recebimento_service.ComprasRecebimentoService.listar_eventos_pedido", listar)
    monkeypatch.setattr("operacional.services.compras_recebimento_service.ComprasRecebimentoService.registrar_evento", registrar)
    subscriber = ComprasBalancaEventSubscriber(session=FakeSession())

    def reopen_event(event_id: str, version: int):
        event = _event(f"operacional:compra_item:{item_id}:s1", {
            "ordem_id": str(order_id), "contexto": {"reabertura_versao": version},
        })
        event.event_type = BALANCA_ORDER_REOPENED_EVENT
        event.event_id = event_id
        return event

    replay = await subscriber.handle(reopen_event(str(event_v4), 4))
    old_version = await subscriber.handle(reopen_event(str(event_v3), 3))

    assert replay.status == "ignored"
    assert old_version.status == "ignored"
    registrar.assert_not_awaited()


@pytest.mark.asyncio
async def test_comercializacao_preserva_resultado_e_captura_por_ordem_em_replay() -> None:
    from financeiro.comercializacao.service import ComercializacaoService

    tenant_id, comercializacao_id = uuid4(), uuid4()
    comercializacao = SimpleNamespace(
        id=comercializacao_id, tenant_id=tenant_id, peso_bruto_kg=None,
        peso_tara_kg=None, peso_liquido_kg=None, dados_extras=None,
    )

    class FakeResult:
        def scalar_one_or_none(self):
            return comercializacao

    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            return FakeResult()

        async def flush(self):
            return None

    service = ComercializacaoService(FakeSession(), tenant_id)
    await service.registrar_peso_balanca(
        comercializacao_id, 1000, 100, 875, "ord-v1", {"umidade": 12}
    )
    await service.registrar_peso_balanca(
        comercializacao_id, 2000, 200, 1790, "ord-v1", {"umidade": 99}
    )

    assert comercializacao.peso_bruto_kg == 1000
    assert comercializacao.peso_tara_kg == 100
    assert comercializacao.peso_liquido_kg == 875
    assert comercializacao.dados_extras["balanca_ordens"]["ord-v1"] == {
        "status": "CONCLUIDA", "dados_captura": {"umidade": 12}
    }


@pytest.mark.asyncio
async def test_comercializacao_reabertura_ignora_replay_e_versao_antiga() -> None:
    from financeiro.comercializacao.service import ComercializacaoService

    tenant_id, comercializacao_id = uuid4(), uuid4()
    comercializacao = SimpleNamespace(
        id=comercializacao_id, tenant_id=tenant_id,
        dados_extras={"balanca_ordens": {"ord-v1": {
            "status": "PENDENTE", "reabertura_versao": 4,
            "reabertura_event_ids": ["event-v4"], "dados_captura": {"q": 3},
        }}},
    )

    class FakeResult:
        def scalar_one_or_none(self):
            return comercializacao

    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            return FakeResult()

        async def flush(self):
            return None

    service = ComercializacaoService(FakeSession(), tenant_id)
    await service.registrar_reabertura_balanca(comercializacao_id, "ord-v1", "event-v4", 4)
    await service.registrar_reabertura_balanca(comercializacao_id, "ord-v1", "event-v3", 3)

    order = comercializacao.dados_extras["balanca_ordens"]["ord-v1"]
    assert order["reabertura_versao"] == 4
    assert order["reabertura_event_ids"] == ["event-v4"]
    assert order["dados_captura"] == {"q": 3}


@pytest.mark.asyncio
async def test_pecuaria_subscriber_ignora_replay_e_versao_antiga_de_reabertura() -> None:
    from integracoes.balanca.events import BALANCA_ORDER_REOPENED_EVENT

    animal_id, order_id, tenant_id = uuid4(), uuid4(), uuid4()
    animal = SimpleNamespace(id=animal_id, tenant_id=tenant_id)
    existing = SimpleNamespace(dados_extras={
        "event_id": "", "ordem_pesagem_id": str(order_id), "reabertura_versao": 5,
    })

    class Rows:
        def scalars(self):
            return self

        def all(self):
            return [existing]

    class Result:
        def __init__(self, value=None):
            self.value = value

        def scalar_one_or_none(self):
            return self.value

        def scalars(self):
            return Rows()

    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            statement = str(_args[0])
            return Result(animal) if "FOR UPDATE" in statement else Rows()

        def add(self, _obj):
            raise AssertionError("replay/versão antiga não deve inserir evento")

        async def flush(self):
            raise AssertionError("replay/versão antiga não deve gravar")

    sub = PecuariaBalancaEventSubscriber(session=FakeSession())

    async def send(event_id, version):
        event = _event(f"pecuaria:animal:{animal_id}:s1", {
            "ordem_id": str(order_id), "contexto": {"reabertura_versao": version},
        })
        event.event_type = BALANCA_ORDER_REOPENED_EVENT
        event.event_id = event_id
        return await sub.handle(event)

    replay = await send(uuid4(), 5)
    old_version = await send(uuid4(), 4)
    assert replay.status == "ignored"
    assert old_version.status == "ignored"


@pytest.mark.asyncio
async def test_romaneio_reabertura_ignora_replay_e_versao_antiga() -> None:
    from agricola.romaneios.service import RomaneioService

    tenant_id, romaneio_id = uuid4(), uuid4()
    romaneio = SimpleNamespace(id=romaneio_id, tenant_id=tenant_id, dados_captura_json={
        "balanca_ordens": {"ord-v1": {
            "status": "CANCELADA", "reabertura_versao": 3,
            "reabertura_event_ids": ["event-v3"], "FECHAMENTO": {"umidade": 12},
        }}
    })

    class Result:
        def scalar_one_or_none(self):
            return romaneio

    class FakeSession:
        async def execute(self, *_args, **_kwargs):
            return Result()

        async def flush(self):
            return None

    service = RomaneioService(FakeSession(), tenant_id)
    await service.registrar_reabertura_balanca(romaneio_id, "ord-v1", "event-v3", 3)
    await service.registrar_reabertura_balanca(romaneio_id, "ord-v1", "event-v2", 2)

    order = romaneio.dados_captura_json["balanca_ordens"]["ord-v1"]
    assert order["status"] == "CANCELADA"
    assert order["reabertura_versao"] == 3
    assert order["reabertura_event_ids"] == ["event-v3"]
    assert order["FECHAMENTO"] == {"umidade": 12}
