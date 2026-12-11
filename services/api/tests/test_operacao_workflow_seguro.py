"""Testes do workflow seguro de operações agrícolas (conclusão, estorno, imutabilidade e preview)."""

from __future__ import annotations

from datetime import date
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from agricola.custos.models import CostAllocation
from agricola.operacoes.models import OperacaoExecucao
from agricola.operacoes.schemas import (
    InsumoOperacaoCreate,
    OperacaoAgricolaCreate,
    OperacaoAgricolaUpdate,
    OperacaoConcluirRequest,
    OperacaoPreviewRequest,
)
from agricola.operacoes.service import OperacaoService
from core.exceptions import BusinessRuleError
from tests.test_operacao_reversao_economica import _contexto, _criar_operacao_realizada


@pytest.mark.asyncio
class TestOperacaoWorkflowSeguro:
    async def test_patch_bloqueia_troca_status_e_edicao_economica_em_realizada(
        self, session: AsyncSession
    ):
        tenant_id, _unidade_id, area_id, safra, _cultivo_id, _pu = await _contexto(session)
        operacao = await _criar_operacao_realizada(
            session,
            tenant_id=tenant_id,
            safra_id=safra.id,
            talhao_id=area_id,
            custo_total=420.0,
            descricao="Aplicação inicial",
        )
        svc = OperacaoService(session, tenant_id)

        with pytest.raises(BusinessRuleError, match="conclusão ou estorno"):
            await svc.atualizar(
                operacao.id,
                OperacaoAgricolaUpdate(status="PLANEJADA"),
                permitir_transicao_direta=False,
            )

        with pytest.raises(BusinessRuleError, match="Estornar Execução"):
            await svc.atualizar(
                operacao.id,
                OperacaoAgricolaUpdate(custo_total=999.0),
                permitir_transicao_direta=False,
            )

        atualizada = await svc.atualizar(
            operacao.id,
            OperacaoAgricolaUpdate(observacoes="Ajuste de observação segura"),
            permitir_transicao_direta=False,
        )
        assert atualizada.observacoes == "Ajuste de observação segura"
        assert float(atualizada.custo_total) == 420.0

    async def test_concluir_execucao_e_estornar_com_motivo(self, session: AsyncSession):
        tenant_id, _unidade_id, area_id, safra, _cultivo_id, _pu = await _contexto(session)
        svc = OperacaoService(session, tenant_id)

        op_planejada = await svc.criar(
            OperacaoAgricolaCreate(
                safra_id=safra.id,
                talhao_id=area_id,
                tipo="OUTROS",
                descricao="OS Calagem planejada",
                fase_safra=safra.status,
                data_realizada=date.today(),
                area_aplicada_ha=5.0,
                custo_total=300.0,
                status="PLANEJADA",
            )
        )
        await session.flush()
        assert op_planejada.status == "PLANEJADA"

        # Concluir explicitamente
        op_realizada = await svc.concluir_execucao(
            op_planejada.id,
            OperacaoConcluirRequest(observacoes="Concluída em campo"),
        )
        await session.flush()
        assert op_realizada.status == "REALIZADA"

        execucoes = list(
            (
                await session.execute(
                    select(OperacaoExecucao.id).where(
                        OperacaoExecucao.operacao_id == op_planejada.id
                    )
                )
            ).scalars().all()
        )
        assert len(execucoes) == 1
        allocs = list(
            (
                await session.execute(
                    select(CostAllocation).where(
                        CostAllocation.tenant_id == tenant_id,
                        CostAllocation.operation_execution_id.in_(execucoes),
                    )
                )
            ).scalars().all()
        )
        assert len(allocs) == 1

        # Motivo curto falha
        with pytest.raises(BusinessRuleError, match="pelo menos 5 caracteres"):
            await svc.estornar_execucao(op_planejada.id, "abc")

        # Estorno válido
        op_estornada = await svc.estornar_execucao(op_planejada.id, "Lançada no talhão errado")
        await session.flush()
        assert op_estornada.status == "ESTORNADA"
        assert "[ESTORNO: Lançada no talhão errado]" in (op_estornada.observacoes or "")

        allocs_pos = list(
            (
                await session.execute(
                    select(CostAllocation).where(
                        CostAllocation.tenant_id == tenant_id,
                        CostAllocation.operation_execution_id.in_(execucoes),
                    )
                )
            ).scalars().all()
        )
        assert allocs_pos == []

        # Operação estornada é somente leitura
        with pytest.raises(BusinessRuleError, match="somente leitura"):
            await svc.atualizar(
                op_planejada.id,
                OperacaoAgricolaUpdate(observacoes="Tentativa pós estorno"),
                permitir_transicao_direta=False,
            )

        resumo = await svc.resumo_por_fase(safra.id)
        assert resumo.custo_total_safra == 0.0

    async def test_preview_execucao_sem_insumos_calcula_custo_adicional(
        self, session: AsyncSession
    ):
        tenant_id, _unidade_id, area_id, _safra, _cultivo_id, _pu = await _contexto(session)
        svc = OperacaoService(session, tenant_id)
        preview = await svc.preview_execucao(
            OperacaoPreviewRequest(
                talhao_id=area_id,
                area_aplicada_ha=4.0,
                custo_adicional=200.0,
                insumos=[],
            )
        )
        assert preview.area_aplicada_ha == 4.0
        assert preview.custo_total_estimado == 200.0
        assert preview.custo_por_ha_estimado == 50.0
        assert preview.estoque_suficiente is True
