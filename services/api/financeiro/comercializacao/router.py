from core.dependencies import require_tenant_permission
"""
Router — ComercializacaoCommodity
"""
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status as http_status
from sqlalchemy.ext.asyncio import AsyncSession

from core.dependencies import get_session, get_tenant_id
from core.exceptions import EntityNotFoundError, BusinessRuleError
from .schemas import ComercializacaoCreate, ComercializacaoUpdate, ComercializacaoResponse
from .service import ComercializacaoService

router = APIRouter(prefix="/comercializacoes", tags=["Financeiro — Comercializações"])


@router.get("/", response_model=list[ComercializacaoResponse])
async def listar(
    status: Optional[str] = Query(None),
    commodity_id: Optional[uuid.UUID] = Query(None),
    comprador_id: Optional[uuid.UUID] = Query(None),
    session: AsyncSession = Depends(get_session),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
):
    svc = ComercializacaoService(session, tenant_id)
    return await svc.listar(status=status, commodity_id=commodity_id, comprador_id=comprador_id)


@router.post("/", response_model=ComercializacaoResponse, status_code=201)
async def criar(
    data: ComercializacaoCreate,
    session: AsyncSession = Depends(get_session),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
):
    svc = ComercializacaoService(session, tenant_id)
    try:
        obj = await svc.criar(data)
        await session.commit()
        await session.refresh(obj)
        return obj
    except EntityNotFoundError as e:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, str(e))


@router.post("/{comercializacao_id}/solicitar-pesagem-balanca", status_code=201)
async def solicitar_pesagem_balanca(
    comercializacao_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
):
    """Vincula a comercialização a uma pesagem oficial na estação de balança
    (venda de carga)."""
    from core.cadastros.commodities.models import Commodity
    from core.cadastros.pessoas.models import Pessoa
    from sqlalchemy import select
    from .models import ComercializacaoCommodity
    from integracoes.tara.client import TaraApiError
    from integracoes.tara.router import tara_http_exception
    from integracoes.tara.schemas import TaraOrderCreate
    from integracoes.tara.service import TaraNotConfigured, resolve_client
    from integracoes.tara.product_context import product_reference
    from integracoes.tara.grupos_captura_service import resolver_tipo_pesagem_para_commodities

    row = (
        await session.execute(
            select(ComercializacaoCommodity, Commodity, Pessoa)
            .join(Commodity, ComercializacaoCommodity.commodity_id == Commodity.id)
            .outerjoin(Pessoa, ComercializacaoCommodity.comprador_id == Pessoa.id)
            .where(
                ComercializacaoCommodity.id == comercializacao_id,
                ComercializacaoCommodity.tenant_id == tenant_id,
            )
        )
    ).first()
    if not row:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "Comercialização não encontrada")

    comercializacao, commodity, comprador = row
    contrato_ref = comercializacao.numero_contrato or str(comercializacao.id)[:8]
    comprador_nome = comprador.nome if comprador else "Comprador"
    descricao = f"Venda {contrato_ref} · {commodity.nome} · {comprador_nome}"

    from integracoes.tara.configuracao_pesagem_service import resolver_configuracao_pesagem
    from integracoes.tara.grupos_captura_service import resolver_campos_captura_para_commodities
    commodity_id = getattr(comercializacao, "commodity_id", None)
    cfg = await resolver_configuracao_pesagem(session, tenant_id, "COMMODITY", commodity_id, "SAIDA")
    tipo_pesagem = cfg["tipo_pesagem"]
    campos_captura = (
        await resolver_campos_captura_para_commodities(
            session, tenant_id, [commodity_id], direcao="SAIDA", tipo_pesagem=tipo_pesagem
        )
        if commodity_id
        else []
    )

    try:
        ordem = await (await resolve_client(session, str(tenant_id))).create_order(
            TaraOrderCreate(
                client_system="deepfarms",
                client_tenant_id=str(tenant_id),
                external_reference=f"financeiro:comercializacao:{comercializacao_id}",
                correlation_id=f"comercializacao-pesagem:{comercializacao_id}",
                subject_type="VEICULO",
                tipo_pesagem=tipo_pesagem,
                natureza_operacao="EXPEDICAO",
                modalidade="MULTIPLA" if tipo_pesagem == "MULTIPLA" else None,
                contexto={
                    "descricao": descricao,
                    "tipo_balanca": "RODOVIARIA",
                    "produto_nome": commodity.nome,
                    "produto_codigo": commodity.codigo,
                    **product_reference(commodity.id, commodity.codigo, commodity.descricao or commodity.nome),
                    "numero_contrato": comercializacao.numero_contrato,
                    "comprador_nome": comprador_nome,
                    **({"campos_captura": campos_captura} if campos_captura else {}),
                },
            ).model_dump(mode="json", exclude_none=True),
        )
    except (TaraApiError, TaraNotConfigured) as exc:
        raise tara_http_exception(exc) from exc
    return {"ordem_pesagem_id": ordem["id"], "status": ordem["status"]}


@router.get("/{comercializacao_id}", response_model=ComercializacaoResponse)
async def obter(
    comercializacao_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
):
    svc = ComercializacaoService(session, tenant_id)
    try:
        return await svc.obter(comercializacao_id)
    except EntityNotFoundError:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "Comercialização não encontrada")


@router.patch("/{comercializacao_id}", response_model=ComercializacaoResponse)
async def atualizar(
    comercializacao_id: uuid.UUID,
    data: ComercializacaoUpdate,
    session: AsyncSession = Depends(get_session),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
):
    svc = ComercializacaoService(session, tenant_id)
    try:
        obj = await svc.obter(comercializacao_id)
    except EntityNotFoundError:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "Comercialização não encontrada")

    if data.status and data.status != obj.status:
        try:
            await svc.transicionar_status(obj, data.status, data.data_entrega_real)
        except BusinessRuleError as e:
            raise HTTPException(http_status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
        await session.refresh(obj)
        patch = data.model_dump(exclude_none=True, exclude={"status", "data_entrega_real"})
    else:
        patch = data.model_dump(exclude_none=True)

    for k, v in patch.items():
        setattr(obj, k, v)

    await session.commit()
    await session.refresh(obj)
    return obj


@router.delete("/{comercializacao_id}", status_code=204)
async def remover(
    comercializacao_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
    tenant_id: uuid.UUID = Depends(get_tenant_id),
):
    svc = ComercializacaoService(session, tenant_id)
    try:
        await svc.remover(comercializacao_id)
        await session.commit()
    except EntityNotFoundError:
        raise HTTPException(http_status.HTTP_404_NOT_FOUND, "Comercialização não encontrada")
    except BusinessRuleError as e:
        raise HTTPException(http_status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
