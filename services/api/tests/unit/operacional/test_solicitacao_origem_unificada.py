import uuid
from unittest.mock import AsyncMock, MagicMock, patch
import pytest

from operacional.models.compras import SolicitacaoCompra
from operacional.schemas.compras import SolicitacaoCompraCreate
from operacional.services.compras_service import ComprasService


def test_solicitacao_schema_aceita_origens_sem_id_e_exige_id_para_processos():
    produto_id = uuid.uuid4()
    deposito_id = uuid.uuid4()

    # Origem geral sem origem_id (ex: ADMINISTRATIVO, TREINAMENTO, PECUARIA, MANUAL)
    for origem in ("MANUAL", "ADMINISTRATIVO", "TREINAMENTO", "PECUARIA", "REPOSICAO_ESTOQUE"):
        dto = SolicitacaoCompraCreate(
            produto_id=produto_id,
            deposito_id=deposito_id,
            quantidade_solicitada=2.0,
            unidade="UN",
            origem_tipo=origem,
        )
        assert dto.origem_tipo == origem
        assert dto.origem_id is None

    # Origem de processo sem origem_id deve falhar
    with pytest.raises(ValueError, match="origem_id é obrigatório"):
        SolicitacaoCompraCreate(
            produto_id=produto_id,
            deposito_id=deposito_id,
            quantidade_solicitada=5.0,
            unidade="UN",
            origem_tipo="ORDEM_SERVICO",
        )

    # Origem não suportada deve falhar
    with pytest.raises(ValueError, match="Tipo de origem não suportado"):
        SolicitacaoCompraCreate(
            produto_id=produto_id,
            deposito_id=deposito_id,
            quantidade_solicitada=1.0,
            unidade="UN",
            origem_tipo="ORIGEM_INEXISTENTE",
        )


@pytest.mark.asyncio
async def test_transicionar_status_solicitacao_emite_domain_event():
    tenant_id = uuid.uuid4()
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()

    svc = ComprasService(session, tenant_id)
    solicitacao = SolicitacaoCompra(
        id=uuid.uuid4(),
        tenant_id=tenant_id,
        numero="SOL-2026-000010",
        origem_tipo="ORDEM_SERVICO",
        origem_id=uuid.uuid4(),
        status="APROVADA",
    )

    with patch("events.DomainEventOutboxService") as outbox_cls:
        outbox_instance = MagicMock()
        outbox_instance.enqueue = AsyncMock()
        outbox_cls.return_value = outbox_instance

        await svc._transicionar_status_solicitacao(solicitacao, "EM_COTACAO")

        assert solicitacao.status == "EM_COTACAO"
        outbox_instance.enqueue.assert_awaited_once()
        event = outbox_instance.enqueue.call_args.args[0]
        assert event.event_type == "compras.solicitacao.status_alterado"
        assert event.metadata["origem_tipo"] == "ORDEM_SERVICO"
        assert event.metadata["status_anterior"] == "APROVADA"
        assert event.metadata["status_novo"] == "EM_COTACAO"


@pytest.mark.asyncio
async def test_validar_produtos_proprios_bloqueia_produto_sistema():
    from core.cadastros.produtos.models import Produto
    from core.exceptions import BusinessRuleError

    tenant_id = uuid.uuid4()
    produto_sistema_id = uuid.uuid4()
    produto_sistema = Produto(
        id=produto_sistema_id,
        tenant_id=None,
        nome="Glifosato Padrão",
        tipo="INSUMO",
        unidade_medida="L",
    )

    scalars_mock = MagicMock()
    scalars_mock.all.return_value = [produto_sistema]
    result_mock = MagicMock()
    result_mock.scalars.return_value = scalars_mock

    session = MagicMock()
    session.execute = AsyncMock(return_value=result_mock)

    svc = ComprasService(session, tenant_id)
    with pytest.raises(BusinessRuleError, match="adotados no seu catálogo"):
        await svc._validar_produtos_proprios([produto_sistema_id])


@pytest.mark.asyncio
async def test_cancelar_solicitacao_com_pedido_enviado_invalida_confirmacao_e_emite_evento():
    from operacional.models.compras import PedidoCompra, PedidoConfirmacaoFornecedor

    tenant_id = uuid.uuid4()
    sol_id = uuid.uuid4()
    pedido_id = uuid.uuid4()
    sol = SolicitacaoCompra(
        id=sol_id,
        tenant_id=tenant_id,
        numero="SOL-2026-000020",
        origem_tipo="SAFRA",
        origem_id=uuid.uuid4(),
        status="PEDIDO_EMITIDO",
    )
    pedido = PedidoCompra(
        id=pedido_id,
        tenant_id=tenant_id,
        solicitacao_id=sol_id,
        fornecedor_nome="Fornecedor X",
        valor_total=500.0,
        status="ENVIADO",
    )
    confirmacao = PedidoConfirmacaoFornecedor(
        id=uuid.uuid4(),
        pedido_id=pedido_id,
        status="PENDENTE",
    )

    sol_res = MagicMock()
    sol_res.scalar_one_or_none.return_value = sol
    pedidos_res = MagicMock()
    pedidos_res.scalars.return_value.all.return_value = [pedido]
    conf_res = MagicMock()
    conf_res.scalars.return_value.all.return_value = [confirmacao]

    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.execute = AsyncMock(side_effect=[sol_res, pedidos_res, conf_res])

    svc = ComprasService(session, tenant_id)
    svc._enriquecer_itens_solicitacao = AsyncMock(return_value=[])
    svc._enriquecer_solicitante_nome = AsyncMock(return_value=sol)
    svc._enriquecer_origem_solicitacoes = AsyncMock()

    with patch("events.DomainEventOutboxService") as outbox_cls:
        outbox_instance = MagicMock()
        outbox_instance.enqueue = AsyncMock()
        outbox_cls.return_value = outbox_instance

        res = await svc.atualizar_status(sol_id, "CANCELADA")

        assert res.status == "CANCELADA"
        assert pedido.status == "CANCELADO"
        assert confirmacao.status == "CANCELADO"
        event_types = [call.args[0].event_type for call in outbox_instance.enqueue.call_args_list]
        assert "compras.pedido.cancelado_apos_envio" in event_types
        assert "compras.solicitacao.status_alterado" in event_types


@pytest.mark.asyncio
async def test_maquina_de_estados_bloqueia_retrocesso_e_edicao_apos_aprovacao():
    from core.exceptions import BusinessRuleError
    from operacional.schemas.compras import SolicitacaoItemCreate

    tenant_id = uuid.uuid4()
    sol_id = uuid.uuid4()
    sol = SolicitacaoCompra(
        id=sol_id,
        tenant_id=tenant_id,
        numero="SOL-2026-000030",
        origem_tipo="MANUAL",
        status="APROVADA",
    )

    sol_res = MagicMock()
    sol_res.scalar_one_or_none.return_value = sol

    session = MagicMock()
    session.execute = AsyncMock(return_value=sol_res)
    svc = ComprasService(session, tenant_id)

    with pytest.raises(BusinessRuleError, match="não é permitida"):
        await svc.atualizar_status(sol_id, "EM_ANALISE")

    with pytest.raises(BusinessRuleError, match="ABERTA ou EM_ANALISE"):
        await svc.adicionar_item_solicitacao(
            sol_id,
            SolicitacaoItemCreate(
                produto_id=uuid.uuid4(),
                deposito_id=uuid.uuid4(),
                quantidade_solicitada=1.0,
                unidade="UN",
            ),
        )
