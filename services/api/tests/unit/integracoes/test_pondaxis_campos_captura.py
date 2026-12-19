from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from core.cadastros.commodities.models import Commodity
from core.cadastros.produtos.models import Produto
from core.database import Base
from core.models import Tenant
from events.base import DomainEvent
from fastapi import HTTPException
from integracoes.balanca.events import (
    BALANCA_COMPLETED_EVENT,
    BALANCA_STEP_REGISTERED_EVENT,
    completed_weighing_metadata,
)
from integracoes.balanca.schemas import BalancaEventEnvelope
from integracoes.balanca.webhook import to_domain_event, verify_signature
from integracoes.models import (
    PondaxisCampoCaptura,
    PondaxisCommodityGrupoCaptura,
    PondaxisEstacaoCampoCaptura,
    PondaxisGrupoCampoItem,
    PondaxisGrupoCaptura,
    PondaxisProdutoGrupoCaptura,
)
from integracoes.tara.campos_captura_service import (
    create_campo_captura,
    campo_captura_to_pondaxis_payload,
    delete_campo_captura,
    get_station_capture_fields_config,
    put_station_capture_fields_config,
    set_campo_captura_status,
    sync_all_campos_captura,
)
from integracoes.tara.grupos_captura_service import (
    create_grupo_captura,
    delete_grupo_captura,
    put_commodity_grupos_captura,
    put_produto_grupos_captura,
    resolver_campos_captura_para_commodities,
    resolver_campos_captura_para_produtos,
    resolver_tipo_pesagem_para_produtos,
    set_grupo_captura_status,
    sync_grupos_captura_pondaxis,
)
from integracoes.tara.client import PondaxisClient, TaraApiError
from integracoes.tara.schemas import (
    CampoCapturaCreate,
    CommodityGruposCapturaPut,
    EstacaoCampoCapturaItem,
    EstacaoCamposCapturaPut,
    GrupoCampoItemInput,
    GrupoCapturaCreate,
    ProdutoGrupoItemInput,
    ProdutoGruposCapturaPut,
    TaraOrderCreate,
    TaraOrderUpdate,
)
from operacional.compras_event_subscriber import ComprasBalancaEventSubscriber
from operacional.models.compras import PedidoCompra, RecebimentoEvento
from operacional.services.classificacao_captura_service import calcular_classificacao_recebimento
from agricola.romaneios.event_subscriber import RomaneioBalancaEventSubscriber


def test_payload_de_campo_pondaxis_omite_classificacao_especifica_do_deepfarms() -> None:
    row = SimpleNamespace(
        id=uuid4(), chave="umidade_pct", rotulo="Umidade", tipo="NUMERO", opcoes=None,
        unidade="%", valor_padrao=None, obrigatorio_padrao=False, momentos_padrao=["ABERTURA"],
        direcoes_padrao=["ENTRADA"], status="ATIVO", classificacao_papel="UMIDADE",
    )
    payload = campo_captura_to_pondaxis_payload(row)
    assert payload["external_id"] == str(row.id)
    assert "classificacao_papel" not in payload


def test_campo_captura_schema_valida_chave_e_selecao() -> None:
    valido = CampoCapturaCreate(
        chave="safra",
        rotulo="Safra",
        tipo="SELECAO",
        opcoes=["2025/2026", "2026/2027"],
        obrigatorio_padrao=True,
        momentos_padrao=["ABERTURA", "FECHAMENTO"],
        direcoes_padrao=["ENTRADA"],
        status="ATIVO",
    )
    assert valido.opcoes == ["2025/2026", "2026/2027"]
    assert valido.momentos_padrao == ["ABERTURA", "FECHAMENTO"]
    assert campo_captura_to_pondaxis_payload(
        SimpleNamespace(
            id=uuid4(), chave="safra", rotulo="Safra", tipo="SELECAO", opcoes=["2026"],
            unidade=None, valor_padrao=None, obrigatorio_padrao=False,
            momentos_padrao=["ABERTURA", "FECHAMENTO"], direcoes_padrao=[], status="ATIVO",
        )
    )["momentos_padrao"] == ["ABERTURA", "FECHAMENTO"]

    with pytest.raises(ValidationError):
        TaraOrderUpdate(
            contexto={
                "campos_captura": [
                    {"chave": "umidade", "rotulo": "Umidade", "tipo": "NUMERO", "etapas": ["CHEGADA"]}
                ]
            }
        )

    with pytest.raises(ValidationError):
        CampoCapturaCreate(chave="chave invalida!", rotulo="X", tipo="TEXTO")

    with pytest.raises(ValidationError):
        CampoCapturaCreate(chave="safra", rotulo="Safra", tipo="SELECAO", opcoes=[])


def test_tara_order_create_valida_contexto_campos_captura() -> None:
    ordem = TaraOrderCreate(
        client_system="DeepFarms",
        client_tenant_id=str(uuid4()),
        external_reference=f"operacional:compra:{uuid4()}",
        correlation_id=str(uuid4()),
        subject_type="VEICULO",
        tipo_pesagem="DUPLA",
        contexto={
            "campos_captura": [
                {
                    "chave": "broca_pct",
                    "rotulo": "Broca (%)",
                    "tipo": "NUMERO",
                    "unidade": "%",
                    "obrigatorio": True,
                    "momentos": ["ABERTURA"],
                    "direcoes": ["ENTRADA"],
                }
            ]
        },
    )
    assert ordem.contexto["campos_captura"][0]["chave"] == "broca_pct"
    serialized_field = ordem.model_dump(mode="json")["contexto"]["campos_captura"][0]
    assert serialized_field["momentos"] == ["ABERTURA"]
    assert "etapas" not in serialized_field

    with pytest.raises(ValidationError):
        TaraOrderCreate(
            client_system="DeepFarms",
            client_tenant_id=str(uuid4()),
            external_reference=f"operacional:compra:{uuid4()}",
            correlation_id=str(uuid4()),
            subject_type="VEICULO",
            tipo_pesagem="DUPLA",
            contexto={
                "campos_captura": [
                    {"chave": "umidade", "rotulo": "Umidade", "tipo": "NUMERO", "etapas": ["CHEGADA"]}
                ]
            },
        )

    with pytest.raises(ValidationError):
        TaraOrderCreate(
            client_system="DeepFarms",
            client_tenant_id=str(uuid4()),
            external_reference=f"operacional:compra:{uuid4()}",
            correlation_id=str(uuid4()),
            subject_type="VEICULO",
            tipo_pesagem="UNICA",
            contexto={"campos_captura": [{"chave": "lote", "rotulo": "Lote", "tipo": "SELECAO"}]},
        )


@pytest.mark.asyncio
async def test_client_campos_captura_e_estacao_capture_fields() -> None:
    client = PondaxisClient("http://localhost:8010", "cid", "csec")
    upsert_resp = httpx.Response(
        200,
        json={"id": "cc-uuid-1", "chave": "umidade_pct"},
        request=httpx.Request("POST", "http://localhost:8010/v1/catalogs/campos-captura"),
    )
    import_resp = httpx.Response(
        200,
        json={"imported": 2, "items": [{"id": "cc-uuid-1", "chave": "umidade_pct"}]},
        request=httpx.Request("POST", "http://localhost:8010/v1/catalogs/campos-captura/import"),
    )
    list_resp = httpx.Response(
        200,
        json=[{"id": "cc-uuid-1", "chave": "umidade_pct"}],
        request=httpx.Request("GET", "http://localhost:8010/v1/catalogs/campos-captura"),
    )
    put_station_resp = httpx.Response(
        200,
        json={"station_id": "st-1", "campos_captura": [{"campo_captura_id": "cc-uuid-1", "ordem": 0}]},
        request=httpx.Request("PUT", "http://localhost:8010/v1/stations/st-1/capture-fields"),
    )
    get_station_resp = httpx.Response(
        200,
        json={"campos_captura": [{"campo_captura_id": "cc-uuid-1", "ordem": 0}]},
        request=httpx.Request("GET", "http://localhost:8010/v1/stations/st-1/capture-fields"),
    )

    with patch(
        "httpx.AsyncClient.request",
        new_callable=AsyncMock,
        side_effect=[upsert_resp, import_resp, list_resp, put_station_resp, get_station_resp],
    ) as req:
        r1 = await client.upsert_catalog_item("campos-captura", {"external_id": "1", "chave": "umidade_pct"})
        r2 = await client.import_catalog("campos-captura", [{"external_id": "1", "chave": "umidade_pct"}])
        r3 = await client.list_catalog("campos-captura")
        r4 = await client.put_station_capture_fields(
            "st-1",
            [{"campo_captura_id": "cc-uuid-1", "ordem": 0, "obrigatorio": True, "momentos": ["ABERTURA", "FECHAMENTO"]}],
        )
        r5 = await client.get_station_capture_fields("st-1")

    assert r1["id"] == "cc-uuid-1"
    assert r2["imported"] == 2
    assert r3 == [{"id": "cc-uuid-1", "chave": "umidade_pct"}]
    assert r4["station_id"] == "st-1"
    assert r5["campos_captura"][0]["campo_captura_id"] == "cc-uuid-1"
    assert req.call_args_list[0].args == ("POST", "http://localhost:8010/v1/catalogs/campos-captura")
    assert req.call_args_list[1].args == ("POST", "http://localhost:8010/v1/catalogs/campos-captura/import")
    assert req.call_args_list[2].args == ("GET", "http://localhost:8010/v1/catalogs/campos-captura")
    assert req.call_args_list[3].args == ("PUT", "http://localhost:8010/v1/stations/st-1/capture-fields")
    assert req.call_args_list[4].args == ("GET", "http://localhost:8010/v1/stations/st-1/capture-fields")


def test_calcular_classificacao_recebimento_compoe_descontos() -> None:
    res = calcular_classificacao_recebimento(
        10000.0,
        {
            "safra": "2025/2026",
            "umidade_pct": 18.0,
            "impureza_pct": 3.0,
            "broca_pct": 2.0,
            "carga_coberta": True,
        },
        umidade_padrao=14.0,
        impureza_padrao=1.0,
    )
    # peso_seco = 10000 * 82 / 86 = 9534.8837 -> desc_umidade = 465.116
    # peso_imp = 9534.8837 * 97 / 99 = 9342.2598 -> desc_impureza = 192.624
    # desc_broca = 9342.2598 * 0.02 = 186.845
    assert res.safra == "2025/2026"
    assert res.desconto_umidade_kg == pytest.approx(465.116, abs=0.01)
    assert res.desconto_impureza_kg == pytest.approx(192.624, abs=0.01)
    assert res.desconto_defeitos_kg == pytest.approx(186.845, abs=0.01)
    assert res.peso_liquido_classificado_kg == pytest.approx(9155.415, abs=0.01)


def test_completed_weighing_metadata_extrai_dados_captura_e_etapa() -> None:
    tenant_id = uuid4()
    pedido_id = uuid4()
    ev = DomainEvent(
        event_id=uuid4(),
        tenant_id=tenant_id,
        domain="OPERACAO_PESAGEM",
        event_type=BALANCA_STEP_REGISTERED_EVENT,
        source_type="tara",
        entity_type="etapa_pesagem",
        entity_id=uuid4(),
        occurred_at=datetime.now(timezone.utc),
        metadata={
            "external_reference": f"operacional:compra:{pedido_id}",
            "payload": {
                "etapa": "CHEGADA",
                "contexto": {
                    "dados_captura": {
                        "safra": "2025/2026",
                        "umidade_pct": 16.5,
                        "impureza_pct": 2.0,
                        "broca_pct": 1.5,
                        "amostra_ok": True,
                    }
                },
            },
        },
    )
    meta = completed_weighing_metadata(ev)
    assert meta["origem_tipo"] == "COMPRA"
    assert meta["origem_id"] == str(pedido_id)
    assert meta["etapa"] == "CHEGADA"
    assert meta["dados_captura"]["umidade_pct"] == 16.5
    assert meta["dados_captura"]["amostra_ok"] is True


@pytest.mark.asyncio
async def test_integracao_sqlite_sync_estacao_e_consumo_webhook_dados_captura(monkeypatch) -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(
            lambda sync_conn: Base.metadata.create_all(
                sync_conn,
                tables=[
                    Tenant.__table__,
                    PondaxisCampoCaptura.__table__,
                    PondaxisEstacaoCampoCaptura.__table__,
                    PedidoCompra.__table__,
                    RecebimentoEvento.__table__,
                ],
            )
        )

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    tenant_id = uuid4()
    pedido_id = uuid4()
    account_id = uuid4()
    station_id = "st-rodoviaria-1"

    class _FakeClient:
        def __init__(self) -> None:
            self.imported_items = []
            self.station_puts = []

        async def import_catalog(self, kind: str, items: list[dict]) -> dict:
            self.imported_items.append((kind, items))
            return {
                "imported": len(items),
                "items": [
                    {"id": f"pondaxis-{idx}", "external_id": item["external_id"], "chave": item["chave"]}
                    for idx, item in enumerate(items, start=1)
                ],
            }

        async def put_station_capture_fields(self, st_id: str, campos: list[dict]) -> dict:
            self.station_puts.append((st_id, campos))
            return {"station_id": st_id, "count": len(campos)}

    fake_client = _FakeClient()
    monkeypatch.setattr(
        "integracoes.tara.campos_captura_service.resolve_client",
        AsyncMock(return_value=fake_client),
    )

    async with session_factory() as db:
        # Mock SQLite unsupported set_config
        orig_execute = db.execute

        async def _sqlite_safe_execute(stmt, params=None, *args, **kwargs):
            if "set_config" in str(stmt):
                return None
            return await orig_execute(stmt, params, *args, **kwargs)

        monkeypatch.setattr(db, "execute", _sqlite_safe_execute)

        db.add(Tenant(id=tenant_id, nome="Fazenda Teste", slug="fazenda-teste"))
        db.add(
            PedidoCompra(
                id=pedido_id,
                tenant_id=tenant_id,
                numero="PC-100",
                fornecedor_nome="Produtor Rural",
                valor_total=0.0,
                status="ABERTO",
            )
        )
        await db.commit()

        # 1. Cadastro dos campos de captura no DeepFarms
        c1 = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(
                chave="umidade_pct",
                rotulo="Umidade (%)",
                tipo="NUMERO",
                unidade="%",
                obrigatorio_padrao=True,
                momentos_padrao=["ABERTURA"],
                direcoes_padrao=["ENTRADA"],
            ),
        )
        c2 = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(
                chave="broca_pct",
                rotulo="Broca (%)",
                tipo="NUMERO",
                unidade="%",
                obrigatorio_padrao=False,
            ),
        )

        # 2. Sincronização em lote DeepFarms -> Pondaxis
        sync_res = await sync_all_campos_captura(db, str(tenant_id))
        assert sync_res["sent"] == 2
        assert fake_client.imported_items[0][0] == "campos-captura"
        imported_field = fake_client.imported_items[0][1][0]
        assert "momentos_padrao" in imported_field
        assert "etapas_padrao" not in imported_field

        # 3. Associação ordenada por estação com sobrescrita de obrigatorio/etapas
        put_res = await put_station_capture_fields_config(
            db,
            str(tenant_id),
            station_id,
            EstacaoCamposCapturaPut(
                campos_captura=[
                    EstacaoCampoCapturaItem(
                        campo_captura_id=c2["id"],
                        ordem=0,
                        obrigatorio=True,
                        momentos=["ABERTURA", "FECHAMENTO"],
                    ),
                    EstacaoCampoCapturaItem(campo_captura_id=c1["id"], ordem=1),
                ]
            ),
        )
        assert put_res["pondaxis_result"] == {"station_id": station_id, "count": 2}
        assert fake_client.station_puts[0][1][0]["ordem"] == 0
        assert fake_client.station_puts[0][1][0]["obrigatorio"] is True
        assert fake_client.station_puts[0][1][0]["momentos"] == ["ABERTURA", "FECHAMENTO"]

        station_cfg = await get_station_capture_fields_config(db, str(tenant_id), station_id)
        assert [item["chave"] for item in station_cfg] == ["broca_pct", "umidade_pct"]
        assert station_cfg[0]["momentos_override"] == ["ABERTURA", "FECHAMENTO"]
        assert station_cfg[1]["momentos"] == ["ABERTURA"]
        assert station_cfg[1]["momentos_override"] is None

        # 4. Consumo do webhook balanca.pesagem.etapa_registrada.v1
        step_envelope = BalancaEventEnvelope(
            event_id=uuid4(),
            event_type=BALANCA_STEP_REGISTERED_EVENT,
            occurred_at=datetime.now(timezone.utc),
            account_id=account_id,
            client_tenant_id=str(tenant_id),
            external_reference=f"operacional:compra:{pedido_id}",
            payload={
                "etapa": "CHEGADA",
                "contexto": {
                    "dados_captura": {
                        "safra": "2025/2026",
                        "umidade_pct": 18.0,
                    }
                },
            },
        )
        sub = ComprasBalancaEventSubscriber(session=db)
        step_res = await sub.handle(to_domain_event(step_envelope))
        assert step_res.status == "processed"

        # 5. Consumo do webhook balanca.pesagem.concluida.v1 com assinatura HMAC válida
        completed_payload = {
            "event_id": str(uuid4()),
            "event_type": BALANCA_COMPLETED_EVENT,
            "event_version": "v1",
            "occurred_at": "2026-12-14T18:00:00Z",
            "account_id": str(account_id),
            "client_tenant_id": str(tenant_id),
            "external_reference": f"operacional:compra:{pedido_id}",
            "payload": {
                "peso_bruto_kg": "32000",
                "peso_tara_kg": "12000",
                "peso_liquido_kg": "20000",
                "contexto": {
                    "dados_captura": {
                        "impureza_pct": 3.0,
                        "broca_pct": 2.0,
                    }
                },
            },
        }
        raw = json.dumps(completed_payload).encode("utf-8")
        ts = str(int(time.time()))
        secret = "pondaxis-webhook-secret-32-chars-min"
        msg = b"\n".join((b"POST", b"/api/webhooks/pondaxis", ts.encode(), raw))
        sig = "sha256=" + base64.b64encode(hmac.new(secret.encode(), msg, hashlib.sha256).digest()).decode()
        verify_signature(
            raw,
            {"x-tara-timestamp": ts, "x-tara-signature": sig, "x-tara-event-id": completed_payload["event_id"]},
            "/api/webhooks/pondaxis",
            secret,
            300,
        )

        done_envelope = BalancaEventEnvelope.model_validate(completed_payload)
        done_res = await sub.handle(to_domain_event(done_envelope))
        assert done_res.status == "processed"
        await db.commit()

        pedido = await db.get(PedidoCompra, pedido_id)
        assert pedido is not None
        assert float(pedido.peso_liquido_kg) == 20000.0
        assert pedido.dados_captura_json == {
            "safra": "2025/2026",
            "umidade_pct": 18.0,
            "impureza_pct": 3.0,
            "broca_pct": 2.0,
        }
        assert pedido.desconto_classificacao_kg is None
        assert pedido.peso_liquido_classificado_kg is None

        eventos = (
            await db.execute(
                select(RecebimentoEvento)
                .where(RecebimentoEvento.pedido_id == pedido_id)
                .order_by(RecebimentoEvento.created_at.asc())
            )
        ).scalars().all()
        assert [e.tipo_evento for e in eventos] == ["CLASSIFICACAO_CAPTURA", "PESAGEM_VINCULADA"]

    await engine.dispose()


@pytest.mark.asyncio
async def test_romaneio_subscriber_consome_dados_captura_em_etapa_e_concluida(monkeypatch) -> None:
    tenant_id = uuid4()
    romaneio_id = uuid4()
    chamadas: list[tuple[str, dict]] = []

    class _FakeRomaneioService:
        def __init__(self, session, tid) -> None:
            self.session = session
            self.tid = tid

        async def aplicar_dados_captura_balanca(self, rid, dados_captura, **kwargs):
            chamadas.append(("aplicar", {"rid": rid, "dados_captura": dados_captura, **kwargs}))
            return None

        async def atualizar(self, rid, dados):
            chamadas.append(("atualizar", {"rid": rid, "dados": dados}))
            return None

    class _FakeSession:
        async def execute(self, *_args, **_kwargs):
            return None

    monkeypatch.setattr("agricola.romaneios.event_subscriber.RomaneioService", _FakeRomaneioService)

    sub = RomaneioBalancaEventSubscriber(session=_FakeSession())
    step_ev = DomainEvent(
        event_id=uuid4(),
        tenant_id=tenant_id,
        domain="OPERACAO_PESAGEM",
        event_type=BALANCA_STEP_REGISTERED_EVENT,
        source_type="tara",
        entity_type="etapa_pesagem",
        entity_id=uuid4(),
        occurred_at=datetime.now(timezone.utc),
        metadata={
            "external_reference": f"agricola:romaneio:{romaneio_id}",
            "payload": {
                "etapa": "CHEGADA",
                "contexto": {"dados_captura": {"safra": "2025/2026", "umidade_pct": 16.0}},
            },
        },
    )
    res_step = await sub.handle(step_ev)
    assert res_step.status == "processed"

    done_ev = DomainEvent(
        event_id=uuid4(),
        tenant_id=tenant_id,
        domain="OPERACAO_PESAGEM",
        event_type=BALANCA_COMPLETED_EVENT,
        source_type="tara",
        entity_type="pesagem",
        entity_id=uuid4(),
        occurred_at=datetime.now(timezone.utc),
        metadata={
            "external_reference": f"agricola:romaneio:{romaneio_id}",
            "payload": {
                "peso_bruto_kg": "25000",
                "peso_tara_kg": "10000",
                "contexto": {"dados_captura": {"impureza_pct": 2.5, "broca_pct": 1.2}},
            },
        },
    )
    res_done = await sub.handle(done_ev)
    assert res_done.status == "processed"
    assert len(chamadas) == 2
    assert chamadas[0][1]["dados_captura"] == {"safra": "2025/2026", "umidade_pct": 16.0}
    assert chamadas[1][1]["peso_bruto_kg"] == 25000.0
    assert chamadas[1][1]["tara_kg"] == 10000.0
    assert chamadas[1][1]["dados_captura"] == {"impureza_pct": 2.5, "broca_pct": 1.2}


@pytest.mark.asyncio
async def test_grupos_captura_e_associacao_multipla_no_produto(monkeypatch) -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(
            lambda sync_conn: Base.metadata.create_all(
                sync_conn,
                tables=[
                    Tenant.__table__,
                    Produto.__table__,
                    PondaxisCampoCaptura.__table__,
                    PondaxisGrupoCaptura.__table__,
                    PondaxisGrupoCampoItem.__table__,
                    PondaxisProdutoGrupoCaptura.__table__,
                ],
            )
        )

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    tenant_id = uuid4()
    produto_id = uuid4()

    async with session_factory() as db:
        orig_execute = db.execute

        async def _sqlite_safe_execute(stmt, params=None, *args, **kwargs):
            if "set_config" in str(stmt):
                return None
            return await orig_execute(stmt, params, *args, **kwargs)

        monkeypatch.setattr(db, "execute", _sqlite_safe_execute)

        db.add(Tenant(id=tenant_id, nome="Fazenda Grupos", slug="fazenda-grupos"))
        db.add(Produto(id=produto_id, tenant_id=tenant_id, nome="Café Arábica", tipo="GRAO", unidade_medida="SC", ativo=True))
        await db.commit()

        c_safra = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(
                chave="safra",
                rotulo="Safra",
                tipo="SELECAO",
                opcoes=["2025/2026", "2026/2027"],
            ),
        )
        c_umid = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(chave="umidade_pct", rotulo="Umidade (%)", tipo="NUMERO", unidade="%"),
        )
        c_broca = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(chave="broca_pct", rotulo="Broca (%)", tipo="NUMERO", unidade="%"),
        )

        g_portaria = await create_grupo_captura(
            db,
            tenant_id,
            GrupoCapturaCreate(
                nome="Conferência Portaria",
                momentos_padrao=["ABERTURA"],
                direcoes_padrao=["ENTRADA"],
                itens=[GrupoCampoItemInput(campo_captura_id=c_safra["id"], ordem=0, obrigatorio=True)],
            ),
        )
        g_cafe = await create_grupo_captura(
            db,
            tenant_id,
            GrupoCapturaCreate(
                nome="Classificação Café",
                momentos_padrao=["ABERTURA", "FECHAMENTO"],
                direcoes_padrao=["ENTRADA"],
                itens=[
                    GrupoCampoItemInput(campo_captura_id=c_umid["id"], ordem=0, obrigatorio=True),
                    GrupoCampoItemInput(campo_captura_id=c_broca["id"], ordem=1, obrigatorio=False),
                ],
            ),
        )

        await put_produto_grupos_captura(
            db,
            tenant_id,
            produto_id,
            ProdutoGruposCapturaPut(
                grupos=[
                    ProdutoGrupoItemInput(grupo_id=g_portaria["id"], ordem=0),
                    ProdutoGrupoItemInput(grupo_id=g_cafe["id"], ordem=1),
                ]
            ),
        )

        assert g_cafe["momentos_padrao"] == ["ABERTURA", "FECHAMENTO"]

        resolvidos = await resolver_campos_captura_para_produtos(db, tenant_id, [produto_id], direcao="ENTRADA", tipo_pesagem="DUPLA")
        assert [r["chave"] for r in resolvidos] == ["safra", "umidade_pct", "broca_pct"]
        assert resolvidos[0]["momentos"] == ["ABERTURA"]
        assert resolvidos[0]["momentos"] == ["ABERTURA"]
        assert "etapas" not in resolvidos[0]
        assert resolvidos[0]["direcoes"] == ["ENTRADA"]
        assert resolvidos[0]["obrigatorio"] is True
        assert resolvidos[1]["obrigatorio"] is True
        assert resolvidos[2]["obrigatorio"] is False

        ordem = TaraOrderCreate(
            client_system="deepfarms",
            client_tenant_id=str(tenant_id),
            external_reference=f"operacional:compra:{uuid4()}",
            correlation_id=str(uuid4()),
            subject_type="VEICULO",
            tipo_pesagem="DUPLA",
            contexto={"campos_captura": resolvidos},
        )
        assert len(ordem.contexto["campos_captura"]) == 3

    await engine.dispose()


def test_classificacao_papel_mapeia_chaves_customizadas() -> None:
    res = calcular_classificacao_recebimento(
        10000.0,
        {"safra_colheita": "2025/2026", "umidade_grao": 18.0, "ardidos_pct": 2.0},
        umidade_padrao=14.0,
        impureza_padrao=1.0,
        papeis_por_chave={
            "safra_colheita": "SAFRA",
            "umidade_grao": "UMIDADE",
            "ardidos_pct": "DEFEITO",
        },
    )
    assert res.safra == "2025/2026"
    assert res.umidade_pct == 18.0
    assert res.desconto_umidade_kg == pytest.approx(465.116, abs=0.01)
    assert res.desconto_defeitos_kg == pytest.approx(190.698, abs=0.01)
    assert res.peso_liquido_classificado_kg < 9400.0


@pytest.mark.asyncio
async def test_item_ativo_soft_delete_commodity_e_sync_404(monkeypatch) -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(
            lambda sync_conn: Base.metadata.create_all(
                sync_conn,
                tables=[
                    Tenant.__table__,
                    Commodity.__table__,
                    PondaxisCampoCaptura.__table__,
                    PondaxisGrupoCaptura.__table__,
                    PondaxisGrupoCampoItem.__table__,
                    PondaxisProdutoGrupoCaptura.__table__,
                    PondaxisCommodityGrupoCaptura.__table__,
                    PondaxisEstacaoCampoCaptura.__table__,
                ],
            )
        )

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    tenant_id = uuid4()
    commodity_id = uuid4()

    class _Client404:
        def __init__(self) -> None:
            self.imports = []

        async def import_catalog(self, kind: str, items: list[dict]) -> dict:
            self.imports.append((kind, items))
            raise TaraApiError(404, "Not found")

    client_404 = _Client404()

    monkeypatch.setattr(
        "integracoes.tara.grupos_captura_service.resolve_client",
        AsyncMock(return_value=client_404),
    )

    async with session_factory() as db:
        orig_execute = db.execute

        async def _sqlite_safe_execute(stmt, params=None, *args, **kwargs):
            if "set_config" in str(stmt):
                return None
            return await orig_execute(stmt, params, *args, **kwargs)

        monkeypatch.setattr(db, "execute", _sqlite_safe_execute)

        db.add(Tenant(id=tenant_id, nome="Fazenda Commodity", slug="fazenda-commodity"))
        db.add(
            Commodity(
                id=commodity_id,
                tenant_id=tenant_id,
                nome="Café Conilon",
                codigo="CAFE-CONILON",
                tipo="GRAO",
                unidade_padrao="SACA_60KG",
                peso_unidade=60.0,
                ativo=True,
            )
        )
        await db.commit()

        c1 = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(
                chave="umidade_pct",
                rotulo="Umidade (%)",
                tipo="NUMERO",
                classificacao_papel="UMIDADE",
            ),
        )
        c2 = await create_campo_captura(
            db,
            str(tenant_id),
            CampoCapturaCreate(
                chave="broca_pct",
                rotulo="Broca (%)",
                tipo="NUMERO",
                classificacao_papel="DEFEITO",
            ),
        )
        g1 = await create_grupo_captura(
            db,
            tenant_id,
            GrupoCapturaCreate(
                nome="Classificação Conilon",
                momentos_padrao=["ABERTURA"],
                direcoes_padrao=["ENTRADA"],
                itens=[
                    GrupoCampoItemInput(campo_captura_id=c1["id"], ordem=0, ativo=True, obrigatorio=True),
                    GrupoCampoItemInput(campo_captura_id=c2["id"], ordem=1, ativo=False, obrigatorio=False),
                ],
            ),
        )
        await put_commodity_grupos_captura(
            db,
            tenant_id,
            commodity_id,
            CommodityGruposCapturaPut(grupos=[ProdutoGrupoItemInput(grupo_id=g1["id"], ordem=0)]),
        )

        # Item inativo dentro do grupo (broca_pct) não é incluído na resolução
        resolvidos = await resolver_campos_captura_para_commodities(db, tenant_id, [commodity_id])
        assert [r["chave"] for r in resolvidos] == ["umidade_pct"]

        # Exclusão física é bloqueada quando em uso, mas arquivar (soft-delete) funciona
        with pytest.raises(HTTPException) as exc_campo:
            await delete_campo_captura(db, str(tenant_id), c1["id"])
        assert exc_campo.value.status_code == 409

        with pytest.raises(HTTPException) as exc_grupo:
            await delete_grupo_captura(db, tenant_id, g1["id"])
        assert exc_grupo.value.status_code == 409

        arquivado = await set_campo_captura_status(db, str(tenant_id), c1["id"], "INATIVO")
        assert arquivado["status"] == "INATIVO"
        assert await resolver_campos_captura_para_commodities(db, tenant_id, [commodity_id]) == []

        reativado = await set_campo_captura_status(db, str(tenant_id), c1["id"], "ATIVO")
        assert reativado["status"] == "ATIVO"

        g_arq = await set_grupo_captura_status(db, tenant_id, g1["id"], "INATIVO")
        assert g_arq["status"] == "INATIVO"
        assert await resolver_campos_captura_para_commodities(db, tenant_id, [commodity_id]) == []

        # Sync com Pondaxis tolera 404 graciosamente
        sync_res = await sync_grupos_captura_pondaxis(db, tenant_id)
        assert sync_res["pending_pondaxis"] is True
        group_payload = client_404.imports[0][1][0]
        assert "momentos_padrao" in group_payload
        assert "etapas_padrao" not in group_payload
        assert "momentos" in group_payload["itens"][0]
        assert "etapas" not in group_payload["itens"][0]

    await engine.dispose()


@pytest.mark.asyncio
async def test_collect_catalog_produtos_exclui_produtos_de_sistema() -> None:
    from integracoes.tara.service import _collect_catalog_items

    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(
            lambda sync_conn: Base.metadata.create_all(
                sync_conn,
                tables=[Tenant.__table__, Produto.__table__],
            )
        )

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    tenant_id = uuid4()
    async with session_factory() as db:
        db.add(Tenant(id=tenant_id, nome="Assinante", slug="assinante"))
        db.add(Produto(id=uuid4(), tenant_id=None, nome="Produto Sistema", tipo="INSUMO", unidade_medida="KG", ativo=True, passa_pela_balanca=True))
        db.add(Produto(id=uuid4(), tenant_id=tenant_id, nome="EPI Assinante", tipo="EPI", unidade_medida="UN", ativo=True, passa_pela_balanca=False))
        db.add(Produto(id=uuid4(), tenant_id=tenant_id, nome="Café Assinante", tipo="GRAO", unidade_medida="SC", ativo=True, passa_pela_balanca=True))
        await db.commit()

        items = await _collect_catalog_items(db, tenant_id, "produtos")
        assert [i["descricao"] for i in items] == ["Café Assinante"]

    await engine.dispose()
