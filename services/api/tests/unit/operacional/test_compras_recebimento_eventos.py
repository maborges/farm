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
        {"motivo": "Solicitação cancelada", "abort_in_progress": False},
    )
    eventos = [call.args[0] for call in session.add.call_args_list if isinstance(call.args[0], RecebimentoEvento)]
    assert len(eventos) == 1
    assert eventos[0].tipo_evento == "PESAGEM_CANCELADA"
    assert eventos[0].metadata_json == {"ordem_pesagem_id": "ord-2"}
