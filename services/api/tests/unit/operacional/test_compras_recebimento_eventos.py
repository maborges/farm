"""Testes unitários dos eventos de recebimento, pesagem, recusa, encerramento e fechamento fiscal."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from core.exceptions import BusinessRuleError
from operacional.models.compras import ItemPedidoCompra, PedidoCompra, RecebimentoEvento, RecebimentoParcial
from operacional.schemas.compras import (
    EncerrarSaldoRequest,
    FechamentoFiscalRequest,
    RecusaEntregaItem,
    RecusaEntregaRequest,
)
from operacional.services.compras_recebimento_service import ComprasRecebimentoService


class _ScalarListResult:
    def __init__(self, items: list):
        self._items = items

    def scalars(self):
        return self

    def all(self):
        return self._items


def test_migration_recebimento_eventos_is_incremental_and_reversible() -> None:
    source = Path("migrations/versions/20261213_compras_recebimento_eventos.py").read_text()
    assert 'revision = "20261213_compras_recebimento_eventos"' in source
    assert 'down_revision = "20261213_compras_item_pesagem"' in source
    assert "compras_recebimentos_eventos" in source
    assert "op.drop_table(\"compras_recebimentos_eventos\")" in source


def test_validar_pesagem_obrigatoria_bloqueia_sem_peso() -> None:
    svc = ComprasRecebimentoService(AsyncMock(), uuid.uuid4())
    pedido = SimpleNamespace(peso_liquido_kg=None)
    item = SimpleNamespace(requer_pesagem=True, peso_liquido_kg=None)

    with pytest.raises(BusinessRuleError, match="Pesagem obrigatória na balança"):
        svc.validar_pesagem_obrigatoria(pedido, item)


def test_validar_pesagem_obrigatoria_libera_com_peso_ou_opcional() -> None:
    svc = ComprasRecebimentoService(AsyncMock(), uuid.uuid4())
    pedido_sem_peso = SimpleNamespace(peso_liquido_kg=None)
    item_opcional = SimpleNamespace(requer_pesagem=False, peso_liquido_kg=None)
    item_pesado = SimpleNamespace(requer_pesagem=True, peso_liquido_kg=1250.5)

    svc.validar_pesagem_obrigatoria(pedido_sem_peso, item_opcional)
    svc.validar_pesagem_obrigatoria(pedido_sem_peso, item_pesado)


def test_validar_divergencia_quantidade_respeita_tolerancia_e_justificativa() -> None:
    svc = ComprasRecebimentoService(AsyncMock(), uuid.uuid4())
    item = SimpleNamespace(quantidade_solicitada=100.0, quantidade_recebida=0.0)

    assert svc.validar_divergencia_quantidade(item, 100.0, 5.0, None) is False
    assert svc.validar_divergencia_quantidade(item, 104.0, 5.0, None) is True

    with pytest.raises(BusinessRuleError, match="excede a tolerância"):
        svc.validar_divergencia_quantidade(item, 110.0, 5.0, None)

    assert svc.validar_divergencia_quantidade(item, 110.0, 5.0, "Diferença de umidade na balança") is True


@pytest.mark.asyncio
async def test_recusar_entrega_registra_evento_sem_gerar_estoque_ou_despesa() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    item_id = uuid.uuid4()

    pedido = PedidoCompra(id=pedido_id, tenant_id=tenant_id, fornecedor_nome="Fornecedor A", status="ENVIADO")
    item = ItemPedidoCompra(
        id=item_id,
        pedido_id=pedido_id,
        produto_id=uuid.uuid4(),
        unidade="SC",
        quantidade_solicitada=50.0,
        quantidade_recebida=0.0,
        quantidade_recusada=0.0,
        status_item="PENDENTE",
    )

    session = AsyncMock()
    session.add = MagicMock()
    session.get.side_effect = [pedido, item]

    svc = ComprasRecebimentoService(session, tenant_id)
    req = RecusaEntregaRequest(
        itens=[RecusaEntregaItem(item_pedido_id=item_id, quantidade_recusada=10.0, motivo="AVARIA", observacao="Sacos rasgados")]
    )
    res = await svc.recusar_entrega(pedido_id, req, usuario_id=uuid.uuid4())

    assert res.status == "ENVIADO"
    assert item.quantidade_recusada == 10.0
    assert item.quantidade_recebida == 0.0
    eventos = [call.args[0] for call in session.add.call_args_list if isinstance(call.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].tipo_evento == "RECUSA_ENTREGA"
    assert eventos[0].motivo == "AVARIA"
    assert eventos[0].quantidade == 10.0


@pytest.mark.asyncio
async def test_encerrar_saldo_pedido_marca_encerrado_e_conclui_pedido() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    item_id = uuid.uuid4()

    pedido = PedidoCompra(id=pedido_id, tenant_id=tenant_id, fornecedor_nome="Fornecedor A", status="RECEBIDO_PARCIAL")
    item = ItemPedidoCompra(
        id=item_id,
        pedido_id=pedido_id,
        produto_id=uuid.uuid4(),
        unidade="SC",
        quantidade_solicitada=100.0,
        quantidade_recebida=80.0,
        status_item="PARCIAL",
    )

    session = AsyncMock()
    session.add = MagicMock()
    session.get.return_value = pedido
    session.execute.return_value = _ScalarListResult([item])

    svc = ComprasRecebimentoService(session, tenant_id)
    res = await svc.encerrar_saldo_pedido(pedido_id, EncerrarSaldoRequest(motivo="Fornecedor sem saldo restante"))

    assert item.status_item == "ENCERRADO"
    assert res.status == "RECEBIDO"
    eventos = [call.args[0] for call in session.add.call_args_list if isinstance(call.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].tipo_evento == "ENCERRAMENTO_SALDO"
    assert eventos[0].quantidade == 20.0


@pytest.mark.asyncio
async def test_fechar_fiscal_recebimento_gera_despesa_e_fecha_conferencia() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    recebimento_id = uuid.uuid4()

    pedido = PedidoCompra(id=pedido_id, tenant_id=tenant_id, fornecedor_nome="Fornecedor A", status="RECEBIDO")
    recebimento = RecebimentoParcial(
        id=recebimento_id,
        pedido_id=pedido_id,
        data_recebimento=datetime.now(timezone.utc),
        status_conferencia="AGUARDANDO_FECHAMENTO",
    )

    session = AsyncMock()
    session.add = MagicMock()
    session.get.side_effect = [recebimento, pedido]

    svc = ComprasRecebimentoService(session, tenant_id)
    with patch("operacional.services.compras_service.ComprasService") as compras_cls:
        compras_inst = compras_cls.return_value
        compras_inst._garantir_despesa_financeira_compra = AsyncMock()

        res = await svc.fechar_fiscal_recebimento(
            recebimento_id,
            FechamentoFiscalRequest(numero_nf="NF-9988", chave_nfe="35261200000000000000550010000099881000099881"),
        )

    assert res.status_conferencia == "FECHADO"
    assert res.numero_nf == "NF-9988"
    compras_inst._garantir_despesa_financeira_compra.assert_awaited_once()
    eventos = [call.args[0] for call in session.add.call_args_list if isinstance(call.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].tipo_evento == "FECHAMENTO_FISCAL"


@pytest.mark.asyncio
async def test_ajustar_financeiro_devolucao_abate_despesa_em_aberto() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    dev_id = uuid.uuid4()

    devolucao = SimpleNamespace(id=dev_id, pedido_id=pedido_id)
    despesa = SimpleNamespace(id=uuid.uuid4(), status="A_PAGAR", valor_total=1000.0, ativo=True)

    session = AsyncMock()
    session.add = MagicMock()
    session.execute.side_effect = [
        _ScalarListResult([uuid.uuid4()]),
        _ScalarListResult([despesa]),
    ]

    svc = ComprasRecebimentoService(session, tenant_id)
    ajuste = await svc.ajustar_financeiro_devolucao(devolucao, 350.0)

    assert ajuste["tipo"] == "ABATIMENTO_DESPESA"
    assert ajuste["valor_abatido"] == 350.0
    assert despesa.valor_total == 650.0
    assert despesa.status == "A_PAGAR"


@pytest.mark.asyncio
async def test_atualizar_previsao_entrega_salva_data_e_evento() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    previsao = datetime(2026, 12, 15, 14, 30, tzinfo=timezone.utc)
    pedido = PedidoCompra(id=pedido_id, tenant_id=tenant_id, fornecedor_nome="Fornecedor A", status="ENVIADO")

    session = AsyncMock()
    session.add = MagicMock()
    session.get.return_value = pedido

    svc = ComprasRecebimentoService(session, tenant_id)
    res = await svc.atualizar_previsao_entrega(pedido_id, previsao, observacao="Caminhão sai às 10h")

    assert res.data_previsao_entrega == previsao
    eventos = [call.args[0] for call in session.add.call_args_list if isinstance(call.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].tipo_evento == "PREVISAO_ENTREGA"
    assert eventos[0].observacao == "Caminhão sai às 10h"


@pytest.mark.asyncio
async def test_cancelar_pesagens_abertas_pedido_cancela_apenas_ordens_pendentes() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    ev_solicitada_1 = SimpleNamespace(
        tipo_evento="PESAGEM_SOLICITADA",
        metadata_json={"ordem_pesagem_id": "ord-1"},
    )
    ev_solicitada_2 = SimpleNamespace(
        tipo_evento="PESAGEM_SOLICITADA",
        metadata_json={"ordem_pesagem_id": "ord-2"},
    )
    ev_ja_cancelada = SimpleNamespace(
        tipo_evento="PESAGEM_CANCELADA",
        metadata_json={"ordem_pesagem_id": "ord-1"},
    )

    session = AsyncMock()
    session.add = MagicMock()
    session.execute.return_value = _ScalarListResult([ev_solicitada_1, ev_solicitada_2, ev_ja_cancelada])

    mock_client = AsyncMock()
    mock_client.cancel_order = AsyncMock(return_value={"status": "CANCELADA"})

    svc = ComprasRecebimentoService(session, tenant_id)
    with patch("integracoes.tara.service.resolve_client", AsyncMock(return_value=mock_client)):
        canceladas = await svc.cancelar_pesagens_abertas_pedido(pedido_id, motivo="Solicitação cancelada")

    assert canceladas == ["ord-2"]
    mock_client.cancel_order.assert_awaited_once_with(
        "ord-2",
        {"motivo": "Solicitação cancelada", "abort_in_progress": True},
    )
    eventos = [call.args[0] for call in session.add.call_args_list if isinstance(call.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].tipo_evento == "PESAGEM_CANCELADA"
    assert eventos[0].metadata_json == {"ordem_pesagem_id": "ord-2"}


@pytest.mark.asyncio
async def test_solicitar_pesagem_balanca_envia_produto_no_contexto() -> None:
    from operacional.routers.compras import SolicitarPesagemPedidoRequest, solicitar_pesagem_balanca

    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    tenant = SimpleNamespace(id=tenant_id)
    pedido = SimpleNamespace(
        id=pedido_id,
        tenant_id=tenant_id,
        numero="PED-2026-000006",
        fornecedor_nome="FORNECEDOR LTDA",
        status="ENVIADO",
        peso_liquido_kg=None,
        data_previsao_entrega=None,
    )
    produto_id = uuid.uuid4()
    item = SimpleNamespace(id=uuid.uuid4(), produto_id=produto_id, quantidade_solicitada=15000.0,
                           quantidade_recebida=0.0, peso_liquido_kg=None, unidade="KG")

    class ProductProxy:
        expired = False

        def _value(self, value):
            if self.expired:
                raise RuntimeError("tentativa de carregar atributo ORM após rollback")
            return value

        id = property(lambda self: self._value(produto_id))
        nome = property(lambda self: self._value("Farelo de Soja"))
        descricao = property(lambda self: self._value("Farelo de soja para ração"))
        codigo_interno = property(lambda self: self._value("FS-01"))
        sku = property(lambda self: self._value("SKU-FS"))
        passa_pela_balanca = property(lambda self: self._value(True))

    produto = ProductProxy()

    session = AsyncMock()
    session.add = MagicMock()
    session.get.return_value = pedido
    session.execute.return_value = SimpleNamespace(all=lambda: [(item, produto)], scalar_one=lambda: pedido)

    mock_client = AsyncMock()
    mock_client.create_order = AsyncMock(return_value={"id": "ord-99", "status": "ABERTA"})

    async def resolve_client_after_rollback(*_args):
        produto.expired = True
        return mock_client

    with (
        patch("integracoes.tara.service.resolve_client", AsyncMock(side_effect=resolve_client_after_rollback)),
        patch.object(ComprasRecebimentoService, "validar_nova_solicitacao_pesagem", AsyncMock()),
        patch.object(ComprasRecebimentoService, "listar_eventos_pedido", AsyncMock(return_value=[])),
        patch("integracoes.tara.grupos_captura_service.resolver_campos_captura_para_produtos", AsyncMock(return_value=[])),
        patch("integracoes.tara.configuracao_pesagem_service.resolver_configuracao_pesagem", AsyncMock(return_value={"passa_pela_balanca": True, "subject_type": "VEICULO", "tipo_pesagem": "UNICA", "configurado_para_direcao": True})),
    ):
        res = await solicitar_pesagem_balanca(
            pedido_id=pedido_id,
            dados=SolicitarPesagemPedidoRequest(),
            tenant=tenant,
            session=session,
        )

    assert res["ordem_pesagem_id"] == "ord-99"
    payload = mock_client.create_order.call_args.args[0]
    assert payload["tipo_pesagem"] == "UNICA"
    ctx = payload["contexto"]
    assert ctx["produto_nome"] == "Farelo de Soja"
    assert ctx["produto_codigo"] == "FS-01"
    assert ctx["produto_id"] == str(produto_id)
    assert ctx["produto"]["external_id"] == str(produto_id)
    assert ctx["produto"]["codigo"] == "FS-01"
    assert ctx["produto"]["descricao"] == "Farelo de soja para ração"
    assert ctx["carga"]["produto"]["external_id"] == str(produto_id)
    assert "Farelo de Soja" in ctx["descricao"]
    assert "PED-2026-000006" in ctx["descricao"]
    assert "FORNECEDOR LTDA" in ctx["descricao"]


@pytest.mark.asyncio
async def test_solicitar_pesagem_item_aninha_sacaria_no_contexto_carga() -> None:
    from operacional.routers.compras import SolicitarPesagemItemRequest, solicitar_pesagem_item_balanca

    tenant_id, pedido_id, item_id, produto_id = (uuid.uuid4() for _ in range(4))
    tenant = SimpleNamespace(id=tenant_id)
    pedido = SimpleNamespace(
        id=pedido_id, tenant_id=tenant_id, numero="PC-1", fornecedor_nome="Fornecedor",
        status="ENVIADO", data_previsao_entrega=None,
    )
    item = SimpleNamespace(
        id=item_id, produto_id=produto_id, quantidade_solicitada=10, unidade="KG",
        status_item="ABERTO",
    )
    produto = SimpleNamespace(
        id=produto_id, nome="Grão", descricao="Grão", codigo_interno="GRAO", sku=None,
    )
    deposito = SimpleNamespace(nome="Armazém")
    first_result = SimpleNamespace(first=lambda: (item, pedido, produto, deposito))
    locked_result = SimpleNamespace(scalar_one=lambda: pedido)
    session = AsyncMock()
    session.add = MagicMock()
    session.execute = AsyncMock(side_effect=[first_result, None, locked_result])

    client = AsyncMock()
    client.create_order = AsyncMock(return_value={"id": "ord-sacaria", "status": "PENDENTE"})
    with (
        patch("integracoes.tara.service.resolve_client", AsyncMock(return_value=client)),
        patch.object(ComprasRecebimentoService, "validar_nova_solicitacao_pesagem", AsyncMock()),
        patch.object(ComprasRecebimentoService, "listar_eventos_pedido", AsyncMock(return_value=[])),
        patch.object(ComprasRecebimentoService, "registrar_evento", AsyncMock()),
        patch(
            "integracoes.tara.configuracao_pesagem_service.resolver_configuracao_pesagem",
            AsyncMock(return_value={"subject_type": "VEICULO", "tipo_pesagem": "UNICA"}),
        ),
        patch(
            "integracoes.tara.grupos_captura_service.resolver_campos_captura_para_produtos",
            AsyncMock(return_value=[]),
        ),
    ):
        await solicitar_pesagem_item_balanca(
            pedido_id=pedido_id,
            item_id=item_id,
            dados=SolicitarPesagemItemRequest(sacaria_codigo="SAC-01"),
            tenant=tenant,
            session=session,
        )

    contexto = client.create_order.call_args.args[0]["contexto"]
    assert contexto["carga"]["sacaria"] == {"codigo": "SAC-01"}
    assert "sacaria_codigo" not in contexto


@pytest.mark.asyncio
async def test_solicitar_pesagem_balanca_multiplos_itens_envia_lista_itens() -> None:
    from operacional.routers.compras import SolicitarPesagemPedidoRequest, solicitar_pesagem_balanca

    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    tenant = SimpleNamespace(id=tenant_id)
    pedido = SimpleNamespace(
        id=pedido_id,
        tenant_id=tenant_id,
        numero="PED-2026-000007",
        fornecedor_nome="AGRO SUL",
        status="ENVIADO",
        peso_liquido_kg=None,
        data_previsao_entrega=None,
    )
    item1 = SimpleNamespace(id=uuid.uuid4(), produto_id=uuid.uuid4(), quantidade_solicitada=10.0, quantidade_recebida=0.0, peso_liquido_kg=None, unidade="TON")
    item2 = SimpleNamespace(id=uuid.uuid4(), produto_id=uuid.uuid4(), quantidade_solicitada=5.0, quantidade_recebida=0.0, peso_liquido_kg=None, unidade="TON")
    rows = [
        (item1, SimpleNamespace(id=item1.produto_id, nome="Milho Grão", descricao=None, codigo_interno="MG-1", sku=None, passa_pela_balanca=True)),
        (item2, SimpleNamespace(id=item2.produto_id, nome="Farelo de Soja", descricao=None, codigo_interno=None, sku="FS-2", passa_pela_balanca=True)),
    ]

    session = AsyncMock()
    session.add = MagicMock()
    session.get.return_value = pedido
    session.execute.return_value = SimpleNamespace(all=lambda: rows, scalar_one=lambda: pedido)

    mock_client = AsyncMock()
    mock_client.create_order = AsyncMock(return_value={"id": "ord-100", "status": "ABERTA"})

    with (
        patch("integracoes.tara.service.resolve_client", AsyncMock(return_value=mock_client)),
        patch.object(ComprasRecebimentoService, "validar_nova_solicitacao_pesagem", AsyncMock()),
        patch.object(ComprasRecebimentoService, "listar_eventos_pedido", AsyncMock(return_value=[])),
        patch("integracoes.tara.grupos_captura_service.resolver_campos_captura_para_produtos", AsyncMock(return_value=[])),
        patch("integracoes.tara.configuracao_pesagem_service.resolver_configuracao_pesagem", AsyncMock(return_value={"passa_pela_balanca": True, "subject_type": "VEICULO", "tipo_pesagem": "DUPLA", "configurado_para_direcao": True})),
    ):
        await solicitar_pesagem_balanca(
            pedido_id=pedido_id,
            dados=SolicitarPesagemPedidoRequest(tipo_pesagem="DUPLA"),
            tenant=tenant,
            session=session,
        )

    assert mock_client.create_order.await_count == 2
    contexts = [call.args[0]["contexto"] for call in mock_client.create_order.await_args_list]
    assert {ctx["produto_nome"] for ctx in contexts} == {"Milho Grão", "Farelo de Soja"}


@pytest.mark.asyncio
async def test_comercializacao_solicitar_pesagem_envia_produto_no_contexto() -> None:
    from financeiro.comercializacao.router import solicitar_pesagem_balanca as solicitar_pesagem_venda

    tenant_id = uuid.uuid4()
    com_id = uuid.uuid4()
    com = SimpleNamespace(id=com_id, numero_contrato="CTR-2026-10")
    commodity = SimpleNamespace(id=uuid.uuid4(), nome="Soja em Grão", descricao="Soja", codigo="SOJA")
    comprador = SimpleNamespace(nome="Trading Exportadora")

    session = AsyncMock()
    session.execute.return_value = SimpleNamespace(first=lambda: (com, commodity, comprador))

    mock_client = AsyncMock()
    mock_client.create_order = AsyncMock(return_value={"id": "ord-venda-1", "status": "ABERTA"})

    with (
        patch("integracoes.tara.service.resolve_client", AsyncMock(return_value=mock_client)),
        patch("integracoes.tara.grupos_captura_service.resolver_tipo_pesagem_para_commodities", AsyncMock(return_value=None)),
    ):
        res = await solicitar_pesagem_venda(comercializacao_id=com_id, session=session, tenant_id=tenant_id)

    assert res["ordem_pesagem_id"] == "ord-venda-1"
    payload = mock_client.create_order.call_args.args[0]
    assert payload["natureza_operacao"] == "EXPEDICAO"
    ctx = payload["contexto"]
    assert ctx["produto_nome"] == "Soja em Grão"
    assert ctx["produto_codigo"] == "SOJA"
    assert ctx["produto"]["external_id"] == str(commodity.id)
    assert "Soja em Grão" in ctx["descricao"]


@pytest.mark.asyncio
async def test_atualizar_pesagem_aberta_refresca_produto_sem_apagar_contexto_existente() -> None:
    from operacional.routers.compras import atualizar_pesagens_balanca

    tenant_id, pedido_id, item_id, product_id = (uuid.uuid4() for _ in range(4))

    class ExpiringPedido:
        def __init__(self):
            self.expired = False
            self.id = pedido_id
            self.tenant_id = tenant_id

        def _value(self, value):
            if self.expired:
                raise RuntimeError("tentativa de carregar atributo ORM após rollback")
            return value

        numero = property(lambda self: self._value("PED-ATUAL"))
        fornecedor_nome = property(lambda self: self._value("Fornecedor"))
        data_previsao_entrega = property(lambda self: self._value(None))

    pedido = ExpiringPedido()
    item = SimpleNamespace(id=item_id, produto_id=product_id, quantidade_solicitada=42.0, unidade="KG")
    produto = SimpleNamespace(
        id=product_id, nome="Café", descricao="Café tipo A", codigo_interno="CAF-A", sku=None,
    )
    evento = SimpleNamespace(
        tipo_evento="PESAGEM_SOLICITADA", item_pedido_id=item_id,
        metadata_json={"ordem_pesagem_id": "ord-open"},
    )
    session = AsyncMock()
    session.get.return_value = pedido
    session.execute.return_value = SimpleNamespace(all=lambda: [(item, produto)])
    session.add = MagicMock()
    tenant = SimpleNamespace(id=tenant_id)
    client = AsyncMock()
    client.get_order.return_value = {
        "id": "ord-open", "status": "ABERTA",
        "contexto": {"placa": "ABC1D23", "observacoes": "Manter prioridade", "produto_id": None},
    }

    async def resolve_client_after_rollback(*_args):
        pedido.expired = True
        return client

    with (
        patch("integracoes.tara.service.resolve_client", AsyncMock(side_effect=resolve_client_after_rollback)),
        patch.object(ComprasRecebimentoService, "listar_ordens_pesagem_abertas", AsyncMock(return_value=[{"ordem_pesagem_id": "ord-open"}])),
        patch.object(ComprasRecebimentoService, "listar_eventos_pedido", AsyncMock(return_value=[evento])),
        patch("integracoes.tara.grupos_captura_service.resolver_campos_captura_para_produtos", AsyncMock(return_value=[])),
    ):
        result = await atualizar_pesagens_balanca(pedido_id, tenant, session)

    assert result["atualizadas"] == ["ord-open"]
    ctx = client.update_order.call_args.args[1]["contexto"]
    assert ctx["placa"] == "ABC1D23"
    assert ctx["observacoes"] == "Manter prioridade"
    assert ctx["produto_id"] == str(product_id)
    assert ctx["produto"]["external_id"] == str(product_id)
    assert ctx["produto"]["codigo"] == "CAF-A"
    assert ctx["produto"]["descricao"] == "Café tipo A"


@pytest.mark.asyncio
async def test_atualizar_pesagem_nao_altera_ordem_que_ja_comecou() -> None:
    from operacional.routers.compras import atualizar_pesagens_balanca

    tenant_id, pedido_id = uuid.uuid4(), uuid.uuid4()
    pedido = SimpleNamespace(
        id=pedido_id,
        tenant_id=tenant_id,
        numero="PED-STARTED",
        fornecedor_nome="Fornecedor",
        data_previsao_entrega=None,
    )
    session = AsyncMock()
    session.get.return_value = pedido
    session.execute.return_value = SimpleNamespace(all=lambda: [])
    session.add = MagicMock()
    tenant = SimpleNamespace(id=tenant_id)
    client = AsyncMock()
    client.get_order.return_value = {"status": "EM_PESAGEM", "contexto": {"placa": "ABC1D23"}}

    with (
        patch("integracoes.tara.service.resolve_client", AsyncMock(return_value=client)),
        patch.object(ComprasRecebimentoService, "listar_ordens_pesagem_abertas", AsyncMock(return_value=[{"ordem_pesagem_id": "ord-running"}])),
        patch.object(ComprasRecebimentoService, "listar_eventos_pedido", AsyncMock(return_value=[])),
    ):
        result = await atualizar_pesagens_balanca(pedido_id, tenant, session)

    assert result["atualizadas"] == []
    assert result["ignoradas"][0]["ordem_pesagem_id"] == "ord-running"
    client.update_order.assert_not_awaited()


@pytest.mark.asyncio
async def test_tem_pesagem_aberta_controla_retorno_e_libera_parcial() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()

    session = AsyncMock()
    svc = ComprasRecebimentoService(session, tenant_id)

    # 1. Solicitada e ainda sem retorno -> bloqueada
    session.execute.return_value = _ScalarListResult([
        SimpleNamespace(tipo_evento="PESAGEM_SOLICITADA", item_pedido_id=None, metadata_json=None),
    ])
    assert await svc.tem_pesagem_aberta(pedido_id) is True

    # 2. Retorno vinculado -> liberada para nova entrega parcial
    session.execute.return_value = _ScalarListResult([
        SimpleNamespace(tipo_evento="PESAGEM_SOLICITADA", item_pedido_id=None, metadata_json=None),
        SimpleNamespace(tipo_evento="PESAGEM_VINCULADA", item_pedido_id=None, metadata_json=None),
    ])
    assert await svc.tem_pesagem_aberta(pedido_id) is False


@pytest.mark.asyncio
async def test_solicitar_pesagem_balanca_bloqueia_duplicidade_com_409() -> None:
    from fastapi import HTTPException
    from operacional.routers.compras import SolicitarPesagemPedidoRequest, solicitar_pesagem_balanca

    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    tenant = SimpleNamespace(id=tenant_id)
    pedido = SimpleNamespace(id=pedido_id, tenant_id=tenant_id, status="ENVIADO", peso_liquido_kg=None,
                             numero="PED-TESTE", fornecedor_nome="Fornecedor", data_previsao_entrega=None)

    session = AsyncMock()
    session.get.return_value = pedido
    item_id, produto_id = uuid.uuid4(), uuid.uuid4()
    item = SimpleNamespace(id=item_id, produto_id=produto_id, quantidade_solicitada=10000.0,
                           quantidade_recebida=0.0, peso_liquido_kg=None, unidade="KG")
    produto = SimpleNamespace(id=produto_id, nome="Produto", descricao=None, codigo_interno=None,
                              sku=None, passa_pela_balanca=True)
    session.execute.return_value = SimpleNamespace(all=lambda: [(item, produto)])

    with (
        patch.object(ComprasRecebimentoService, "listar_eventos_pedido", AsyncMock(return_value=[
            SimpleNamespace(tipo_evento="PESAGEM_SOLICITADA", item_pedido_id=item_id,
                            metadata_json={"ordem_pesagem_id": "ord-1"})
        ])),
        patch.object(ComprasRecebimentoService, "validar_nova_solicitacao_pesagem",
                     AsyncMock(side_effect=BusinessRuleError("já existe pesagem aberta"))),
        patch("integracoes.tara.service.resolve_client", AsyncMock()),
    ):
        with pytest.raises(HTTPException) as exc_info:
            await solicitar_pesagem_balanca(
                pedido_id=pedido_id,
                dados=SolicitarPesagemPedidoRequest(tipo_pesagem="DUPLA"),
                tenant=tenant,
                session=session,
            )
    assert exc_info.value.status_code == 409


@pytest.mark.asyncio
async def test_validar_nova_solicitacao_pesagem_permite_multiplos_caminhoes_com_placa_e_valida_saldo() -> None:
    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    pedido = SimpleNamespace(id=pedido_id, peso_liquido_kg=None)
    item = SimpleNamespace(quantidade_solicitada=60000.0, quantidade_recebida=0.0, peso_liquido_kg=None)

    session = AsyncMock()
    svc = ComprasRecebimentoService(session, tenant_id)

    # 1. Já existe placa ABC1D23 aberta com 30t -> permite outra placa DEF2E34 com 30t
    session.execute.side_effect = [
        _ScalarListResult([
            SimpleNamespace(
                tipo_evento="PESAGEM_SOLICITADA",
                item_pedido_id=None,
                metadata_json={"ordem_pesagem_id": "ord-1", "placa": "ABC1D23", "fracionado": True, "peso_previsto_kg": 30000.0},
            )
        ]),
        _ScalarListResult([item]),
    ]
    await svc.validar_nova_solicitacao_pesagem(pedido, placa="DEF2E34", fracionado=True, peso_previsto_kg=30000.0, reconciliar_pondaxis=False)

    # 2. Mesma placa ABC1D23 em aberto -> bloqueia
    session.execute.side_effect = [
        _ScalarListResult([
            SimpleNamespace(
                tipo_evento="PESAGEM_SOLICITADA",
                item_pedido_id=None,
                metadata_json={"ordem_pesagem_id": "ord-1", "placa": "ABC1D23", "fracionado": True, "peso_previsto_kg": 30000.0},
            )
        ]),
        _ScalarListResult([item]),
    ]
    with pytest.raises(BusinessRuleError, match="placa ABC1D23"):
        await svc.validar_nova_solicitacao_pesagem(pedido, placa="ABC1D23", fracionado=True, peso_previsto_kg=10000.0, reconciliar_pondaxis=False)

    # 3. Soma dos pesos previstos excede saldo -> bloqueia
    session.execute.side_effect = [
        _ScalarListResult([
            SimpleNamespace(
                tipo_evento="PESAGEM_SOLICITADA",
                item_pedido_id=None,
                metadata_json={"ordem_pesagem_id": "ord-1", "placa": "ABC1D23", "fracionado": True, "peso_previsto_kg": 30000.0},
            )
        ]),
        _ScalarListResult([item]),
    ]
    with pytest.raises(BusinessRuleError, match="excede o saldo pendente"):
        await svc.validar_nova_solicitacao_pesagem(pedido, placa="XYZ9Z99", fracionado=True, peso_previsto_kg=35000.0, reconciliar_pondaxis=False)


@pytest.mark.asyncio
async def test_listar_fila_expedicao_omite_pedidos_somente_servico() -> None:
    tenant_id = uuid.uuid4()
    prod_servico_id = uuid.uuid4()
    prod_fisico_id = uuid.uuid4()

    pedido_servico = PedidoCompra(id=uuid.uuid4(), tenant_id=tenant_id, fornecedor_nome="Freteiro", status="ENVIADO")
    pedido_fisico = PedidoCompra(id=uuid.uuid4(), tenant_id=tenant_id, fornecedor_nome="Agro", status="ENVIADO")

    item_servico = ItemPedidoCompra(
        id=uuid.uuid4(),
        pedido_id=pedido_servico.id,
        produto_id=prod_servico_id,
        unidade="UN",
        quantidade_solicitada=1.0,
        quantidade_recebida=0.0,
        status_item="PENDENTE",
    )
    item_fisico = ItemPedidoCompra(
        id=uuid.uuid4(),
        pedido_id=pedido_fisico.id,
        produto_id=prod_fisico_id,
        unidade="SC",
        quantidade_solicitada=10.0,
        quantidade_recebida=0.0,
        status_item="PENDENTE",
    )

    session = AsyncMock()
    session.execute.side_effect = [
        _ScalarListResult([pedido_servico, pedido_fisico]),
        _ScalarListResult([item_servico]),
        _ScalarListResult([]),
        _ScalarListResult([item_fisico]),
        _ScalarListResult([]),
    ]
    session.get.side_effect = [
        SimpleNamespace(id=prod_servico_id, nome="Frete", tipo="SERVICO"),
        SimpleNamespace(id=prod_fisico_id, nome="Ureia", tipo="FERTILIZANTE"),
    ]

    svc = ComprasRecebimentoService(session, tenant_id)
    fila = await svc.listar_fila_expedicao()

    assert len(fila) == 1
    assert fila[0]["id"] == pedido_fisico.id


@pytest.mark.asyncio
async def test_recusar_entrega_com_nf_origem_gera_pendencia_devolucao_fiscal() -> None:
    from operacional.models.compras import DevolucaoFornecedor, ItemDevolucao

    tenant_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    item_id = uuid.uuid4()
    fornecedor_id = uuid.uuid4()
    deposito_id = uuid.uuid4()

    pedido = PedidoCompra(
        id=pedido_id,
        tenant_id=tenant_id,
        fornecedor_id=fornecedor_id,
        fornecedor_nome="Fornecedor A",
        status="ENVIADO",
    )
    item = ItemPedidoCompra(
        id=item_id,
        pedido_id=pedido_id,
        produto_id=uuid.uuid4(),
        deposito_id=deposito_id,
        unidade="SC",
        quantidade_solicitada=50.0,
        quantidade_recebida=0.0,
        quantidade_recusada=0.0,
        preco_estimado_unitario=120.0,
        status_item="PENDENTE",
    )

    session = AsyncMock()
    session.add = MagicMock()
    session.get.side_effect = [pedido, item]

    svc = ComprasRecebimentoService(session, tenant_id)
    req = RecusaEntregaRequest(
        itens=[RecusaEntregaItem(item_pedido_id=item_id, quantidade_recusada=5.0, motivo="AVARIA")],
        exige_nf_devolucao=True,
        numero_nf_origem="000123",
        chave_nfe_origem="35261200000000000000550010000001231000001231",
    )
    await svc.recusar_entrega(pedido_id, req)

    devs = [c.args[0] for c in session.add.call_args_list if isinstance(c.args[0], DevolucaoFornecedor)]
    itens_dev = [c.args[0] for c in session.add.call_args_list if isinstance(c.args[0], ItemDevolucao)]
    assert len(devs) == 1
    assert devs[0].status == "PENDENTE_NF"
    assert devs[0].tipo_origem == "RECUSA_PARCIAL_NF"
    assert devs[0].chave_nfe_origem == "35261200000000000000550010000001231000001231"
    assert len(itens_dev) == 1
    assert itens_dev[0].quantidade == 5.0


@pytest.mark.asyncio
async def test_registrar_nf_devolucao_conclui_pendencia_fiscal() -> None:
    from operacional.models.compras import DevolucaoFornecedor
    from operacional.schemas.compras import DevolucaoRegistrarNfRequest

    tenant_id = uuid.uuid4()
    dev_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    dev = DevolucaoFornecedor(
        id=dev_id,
        tenant_id=tenant_id,
        fornecedor_id=uuid.uuid4(),
        pedido_id=pedido_id,
        motivo="AVARIA",
        status="PENDENTE_NF",
        tipo_origem="RECUSA_PARCIAL_NF",
    )

    session = AsyncMock()
    session.add = MagicMock()
    session.get.return_value = dev

    svc = ComprasRecebimentoService(session, tenant_id)
    res = await svc.registrar_nf_devolucao(
        dev_id,
        DevolucaoRegistrarNfRequest(
            numero_nf_devolucao="999001",
            chave_nfe_devolucao="35261200000000000000550010009990011009990011",
        ),
    )

    assert res.numero_nf_devolucao == "999001"
    assert res.chave_nfe_devolucao == "35261200000000000000550010009990011009990011"
    assert res.status == "CONCLUIDA"
    eventos = [c.args[0] for c in session.add.call_args_list if isinstance(c.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].motivo == "NF_DEVOLUCAO_REGISTRADA"
