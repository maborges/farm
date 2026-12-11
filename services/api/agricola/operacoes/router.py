from core.dependencies import require_tenant_permission
from fastapi import APIRouter, Depends, status, BackgroundTasks, Response, Query, HTTPException
from typing import List
from uuid import UUID
from datetime import date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from loguru import logger
import traceback
from pathlib import Path

from core.dependencies import get_current_admin, get_current_user_claims, get_tenant_id, require_module, require_role
from core.dependencies import get_session
from core.exceptions import AgroSaaSError
from core.cadastros.propriedades.models import AreaRural
from core.utils.pdf_generator import generate_caderno_campo_pdf
from agricola.operacoes.schemas import (
    OperacaoAgricolaCreate,
    OperacaoAgricolaResponse,
    OperacaoAgricolaUpdate,
    OperacaoConcluirRequest,
    OperacaoEstornarRequest,
    OperacaoPreviewRequest,
    OperacaoPreviewResponse,
    OperacaoTipoFaseCreate,
    OperacaoTipoFaseResponse,
    OperacaoTipoFaseUpdate,
    SafraOperacoesPorFaseResponse,
)
from agricola.operacoes.service import OperacaoService, OperacaoTipoFaseService

router = APIRouter(prefix="/operacoes", tags=["Operações Agrícolas — A2"])
ERROR_DEBUG_LOG = Path(__file__).resolve().parents[2] / "error_debug.log"

MODULE = "A2_CAMPO"


async def _enriquecer_talhao_nome(session: AsyncSession, operacoes: list):
    talhao_ids = {op.talhao_id for op in operacoes if getattr(op, "talhao_id", None)}
    if not talhao_ids:
        return [OperacaoAgricolaResponse.model_validate(op) for op in operacoes]

    stmt = select(AreaRural.id, AreaRural.nome).where(AreaRural.id.in_(talhao_ids))
    result = await session.execute(stmt)
    talhoes = {talhao_id: nome for talhao_id, nome in result.all()}

    return [
        OperacaoAgricolaResponse.model_validate(op).model_copy(
            update={"talhao_nome": talhoes.get(op.talhao_id)}
        )
        for op in operacoes
    ]


def verificar_alertas_pos_operacao(operacao_id: UUID, tenant_id: UUID):
    # TODO: implementar worker de alertas (carência, clima)
    pass


@router.get(
    "/export/pdf",
    summary="Exporta caderno de campo em PDF",
)
async def exportar_caderno_pdf(
    safra_id: UUID | None = Query(None),
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
):
    svc = OperacaoService(session, tenant_id)
    filters = {}
    if safra_id:
        filters["safra_id"] = safra_id
    operacoes = await svc.list_all(**filters)

    data_list = [
        {
            "data_realizada": op.data_realizada.strftime("%d/%m/%Y"),
            "tipo": op.tipo,
            "talhao_id": str(op.talhao_id),
            "area_aplicada_ha": float(op.area_aplicada_ha or 0),
            "custo_total": float(op.custo_total or 0),
            "status": op.status,
        }
        for op in operacoes
    ]

    pdf_content = generate_caderno_campo_pdf(data_list)
    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=Caderno_Campo.pdf"},
    )


@router.post(
    "/",
    response_model=OperacaoAgricolaResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Registra operação agrícola no caderno de campo",
)
async def criar_operacao(
    dados: OperacaoAgricolaCreate,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    user: dict = Depends(require_role(["agronomo", "admin", "operador"])),
):
    svc = OperacaoService(session, tenant_id)
    try:
        operacao = await svc.criar(dados)
        await session.commit()
    except (HTTPException, AgroSaaSError):
        raise
    except Exception as exc:
        logger.exception("Erro ao criar operação agrícola")
        with ERROR_DEBUG_LOG.open("a") as f:
            f.write(
                "\n--- OPERACOES CREATE ---\n"
                f"payload={dados.model_dump()}\n"
                f"error={type(exc).__name__}: {exc}\n"
                f"{traceback.format_exc()}\n"
            )
        raise HTTPException(
            status_code=500,
            detail=f"{type(exc).__name__}: {exc}",
        ) from exc
    background_tasks.add_task(
        verificar_alertas_pos_operacao,
        operacao_id=operacao.id,
        tenant_id=tenant_id,
    )
    return (await _enriquecer_talhao_nome(session, [operacao]))[0]


@router.get(
    "/",
    response_model=List[OperacaoAgricolaResponse],
    summary="Lista operações agrícolas",
)
async def listar_operacoes(
    safra_id: UUID | None = Query(None),
    talhao_id: UUID | None = Query(None),
    tipo: str | None = Query(None),
    data_inicio: date | None = Query(None, description="YYYY-MM-DD"),
    data_fim: date | None = Query(None, description="YYYY-MM-DD"),
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
):
    svc = OperacaoService(session, tenant_id)
    filters: dict = {}
    if safra_id:
        filters["safra_id"] = safra_id
    if talhao_id:
        filters["talhao_id"] = talhao_id
    if tipo:
        filters["tipo"] = tipo

    operacoes = await svc.list_all(**filters)

    # Apply date range filter in-memory (simple, avoids raw SQL for now)
    if data_inicio:
        operacoes = [o for o in operacoes if o.data_realizada >= data_inicio]
    if data_fim:
        operacoes = [o for o in operacoes if o.data_realizada <= data_fim]

    return await _enriquecer_talhao_nome(session, operacoes)


@router.get(
    "/tipos",
    response_model=List[OperacaoTipoFaseResponse],
    summary="Lista tipos de operação cadastrados",
)
async def listar_tipos_operacao(
    session: AsyncSession = Depends(get_session),
    claims: dict = Depends(get_current_user_claims),
):
    _ = claims
    svc = OperacaoTipoFaseService(session)
    items = await svc.listar()
    await session.commit()
    return [OperacaoTipoFaseResponse.model_validate(i) for i in items]


@router.post(
    "/tipos",
    response_model=OperacaoTipoFaseResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cria tipo de operação",
)
async def criar_tipo_operacao(
    dados: OperacaoTipoFaseCreate,
    session: AsyncSession = Depends(get_session),
    admin: dict = Depends(get_current_admin),
):
    _ = admin
    svc = OperacaoTipoFaseService(session)
    item = await svc.criar(dados)
    await session.commit()
    await session.refresh(item)
    return OperacaoTipoFaseResponse.model_validate(item)


@router.patch(
    "/tipos/{tipo_id}",
    response_model=OperacaoTipoFaseResponse,
    summary="Atualiza tipo de operação",
)
async def atualizar_tipo_operacao(
    tipo_id: UUID,
    dados: OperacaoTipoFaseUpdate,
    session: AsyncSession = Depends(get_session),
    admin: dict = Depends(get_current_admin),
):
    _ = admin
    svc = OperacaoTipoFaseService(session)
    item = await svc.atualizar(tipo_id, dados)
    await session.commit()
    await session.refresh(item)
    return OperacaoTipoFaseResponse.model_validate(item)


@router.delete(
    "/tipos/{tipo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Exclui tipo de operação",
)
async def excluir_tipo_operacao(
    tipo_id: UUID,
    session: AsyncSession = Depends(get_session),
    admin: dict = Depends(get_current_admin),
):
    _ = admin
    svc = OperacaoTipoFaseService(session)
    await svc.excluir(tipo_id)
    await session.commit()


@router.get(
    "/safra/{safra_id}/por-fase",
    response_model=SafraOperacoesPorFaseResponse,
    summary="KPIs e custo de operações agrupados por fase da safra",
)
async def operacoes_por_fase(
    safra_id: UUID,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
):
    svc = OperacaoService(session, tenant_id)
    return await svc.resumo_por_fase(safra_id)


@router.get(
    "/safra/{safra_id}/fase/{fase}",
    response_model=List[OperacaoAgricolaResponse],
    summary="Lista operações de uma fase específica da safra",
)
async def operacoes_de_fase(
    safra_id: UUID,
    fase: str,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
):
    svc = OperacaoService(session, tenant_id)
    ops = await svc.listar_por_safra_e_fase(safra_id, fase.upper())
    return await _enriquecer_talhao_nome(session, ops)


@router.get(
    "/{id}",
    response_model=OperacaoAgricolaResponse,
    summary="Detalhes da operação",
)
async def detalhar_operacao(
    id: UUID,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    ):
    svc = OperacaoService(session, tenant_id)
    operacao = await svc.get_or_fail(id)
    return (await _enriquecer_talhao_nome(session, [operacao]))[0]


@router.patch(
    "/{id}",
    response_model=OperacaoAgricolaResponse,
    summary="Atualiza dados da operação",
)
async def atualizar_operacao(
    id: UUID,
    dados: OperacaoAgricolaUpdate,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    user: dict = Depends(require_role(["agronomo", "admin", "operador"])),
):
    svc = OperacaoService(session, tenant_id)
    operacao = await svc.atualizar(id, dados, permitir_transicao_direta=False)
    await session.commit()
    await session.refresh(operacao)
    return (await _enriquecer_talhao_nome(session, [operacao]))[0]


@router.post(
    "/preview-execucao",
    response_model=OperacaoPreviewResponse,
    summary="Simula impacto FIFO e custo antes de confirmar operação",
)
async def preview_execucao_operacao(
    dados: OperacaoPreviewRequest,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    user: dict = Depends(require_role(["agronomo", "admin", "operador"])),
):
    svc = OperacaoService(session, tenant_id)
    return await svc.preview_execucao(dados)


@router.post(
    "/{id}/concluir",
    response_model=OperacaoAgricolaResponse,
    summary="Conclui OS/operação planejada, baixando estoque e apropriando custo",
)
async def concluir_operacao(
    id: UUID,
    dados: OperacaoConcluirRequest,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    user: dict = Depends(require_role(["agronomo", "admin", "operador"])),
):
    svc = OperacaoService(session, tenant_id)
    operacao = await svc.concluir_execucao(id, dados)
    await session.commit()
    await session.refresh(operacao)
    background_tasks.add_task(verificar_alertas_pos_operacao, operacao.id, tenant_id)
    return (await _enriquecer_talhao_nome(session, [operacao]))[0]


@router.post(
    "/{id}/estornar",
    response_model=OperacaoAgricolaResponse,
    summary="Estorna operação realizada com motivo obrigatório (devolução FIFO + estorno de custo)",
)
async def estornar_operacao(
    id: UUID,
    dados: OperacaoEstornarRequest,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    user: dict = Depends(require_role(["agronomo", "admin"])),
):
    svc = OperacaoService(session, tenant_id)
    operacao = await svc.estornar_execucao(id, dados.motivo)
    await session.commit()
    await session.refresh(operacao)
    return (await _enriquecer_talhao_nome(session, [operacao]))[0]


@router.delete(
    "/{id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove operação do caderno de campo",
)
async def deletar_operacao(
    id: UUID,
    session: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_module(MODULE)),
    user: dict = Depends(require_role(["agronomo", "admin"])),
):
    svc = OperacaoService(session, tenant_id)
    await svc.hard_delete(id)
    await session.commit()
