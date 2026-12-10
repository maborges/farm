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
