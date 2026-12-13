import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from typing import List
from sqlalchemy.ext.asyncio import AsyncSession

from core.dependencies import get_session, get_tenant_id, require_module
from core.exceptions import BusinessRuleError, EntityNotFoundError

from pecuaria.schemas.lote_schema import (
    LoteBovinoCreate,
    LoteBovinoResponse,
    LoteBovinoUpdate,
)
from pecuaria.services.lote_service import LoteBovinoService
from pecuaria.schemas.lote_resumo_sanitario_schema import LoteResumoSanitarioResponse
from pecuaria.services.lote_resumo_sanitario_service import LoteResumoSanitarioService
from pecuaria.schemas.lote_indicadores_schema import LoteIndicadoresResponse
from pecuaria.services.lote_indicadores_service import LoteIndicadoresService

# A Trava impeditiva "P1" - Licença do Módulo Pecuária
router = APIRouter(
    prefix="/pecuaria/lotes",
    tags=["Pecuária - Rebanho (P1)"],
    dependencies=[Depends(require_module("P1_REBANHO"))]
)

@router.get("", response_model=List[LoteBovinoResponse])
async def listar_lotes(
    unidade_produtiva_id: uuid.UUID | None = None,
    categoria: str | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
):
    """Lista Lotes de Animais na propriedade, filtrado por fazenda e/ou categoria."""
    svc = LoteBovinoService(tenant_id)
    filters: dict = {}
    if unidade_produtiva_id:
        filters["unidade_produtiva_id"] = unidade_produtiva_id
    if categoria:
        filters["categoria"] = categoria
    svc.session = db
    return await svc.list_all(skip=skip, limit=limit, **filters)


@router.post("", response_model=LoteBovinoResponse, status_code=status.HTTP_201_CREATED)
async def criar_lote(
    payload: LoteBovinoCreate,
    tenant_id: uuid.UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
):
    """Registra a fundação de um novo Lote na fazenda (Compra ou Nascimento)."""
    svc = LoteBovinoService(tenant_id)
    lote = await svc.create_lote(db, obj_in=payload)
    await db.commit()
    return lote


@router.patch("/{lote_id}", response_model=LoteBovinoResponse)
async def atualizar_lote(
    lote_id: uuid.UUID,
    payload: LoteBovinoUpdate,
    tenant_id: uuid.UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
):
    """Atualiza parâmetros híbridos, econômicos e piquete de um lote."""
    svc = LoteBovinoService(tenant_id)
    try:
        lote = await svc.update_lote(db, lote_id, payload)
        await db.commit()
        return lote
    except EntityNotFoundError as exc:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except BusinessRuleError as exc:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/{lote_id}/resumo-sanitario", response_model=LoteResumoSanitarioResponse)
async def resumir_sanitario(
    lote_id: uuid.UUID,
    tenant_id: uuid.UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
):
    """Resumo sanitário e econômico do lote com foco em vacinação."""
    svc = LoteResumoSanitarioService(db, tenant_id)
    return await svc.resumir(lote_id)


@router.get("/{lote_id}/indicadores", response_model=LoteIndicadoresResponse)
async def indicadores(
    lote_id: uuid.UUID,
    tenant_id: uuid.UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
):
    """Indicadores zootécnicos e econômicos consolidados do lote."""
    svc = LoteIndicadoresService(db, tenant_id)
    return await svc.resumir(lote_id)


@router.post("/{lote_id}/pesagens/solicitar-balanca", status_code=status.HTTP_201_CREATED)
async def solicitar_pesagem_lote_balanca(
    lote_id: uuid.UUID,
    quantidade_cabecas: int | None = None,
    estacao_id: str | None = None,
    peso_previsto_kg: float | None = None,
    fracionado: bool = False,
    observacoes: str | None = None,
    tenant_id: uuid.UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
):
    """Solicita pesagem coletiva do lote na balança de curral (Pondaxis)."""
    from sqlalchemy import select
    from integracoes.tara.client import TaraApiError
    from integracoes.tara.router import tara_http_exception
    from integracoes.tara.schemas import TaraOrderCreate
    from integracoes.tara.service import TaraNotConfigured, resolve_client
    from pecuaria.animal.models import LoteAnimal

    lote = (
        await db.execute(
            select(LoteAnimal).where(LoteAnimal.id == lote_id, LoteAnimal.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if not lote:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lote não encontrado")

    qtd = quantidade_cabecas or int(lote.quantidade_cabecas or 0) or 1
    sessao = uuid.uuid4().hex[:8]
    contexto = {
        "descricao": f"Lote {lote.identificacao} ({qtd} cabeças)",
        "tipo_balanca": "CURRAL",
        "modo_pesagem": "LOTE_COLETIVO",
        "lote_codigo": lote.identificacao[:40],
        "lote_nome": lote.identificacao,
        "quantidade_cabecas": qtd,
        **({"peso_previsto_kg": peso_previsto_kg} if peso_previsto_kg is not None else {}),
        **({"fracionado": True} if fracionado else {}),
        **({"observacoes": observacoes} if observacoes else {}),
    }

    try:
        ordem = await (await resolve_client(db, str(tenant_id))).create_order(
            TaraOrderCreate(
                client_system="deepfarms",
                client_tenant_id=str(tenant_id),
                external_reference=f"pecuaria:lote:{lote_id}:{sessao}",
                correlation_id=f"pecuaria-lote-pesagem:{lote_id}:{sessao}",
                subject_type="ANIMAL",
                estacao_id=estacao_id,
                tipo_pesagem="UNICA",
                contexto=contexto,
            ).model_dump(mode="json", exclude_none=True),
        )
    except (TaraApiError, TaraNotConfigured) as exc:
        raise tara_http_exception(exc) from exc
    return {"ordem_pesagem_id": ordem["id"], "status": ordem["status"]}
