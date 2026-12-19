"""Endpoints internos que orquestram a integração com o Pondaxis."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from core.dependencies import get_current_user, get_session, get_tenant_id, require_tenant_permission

from .client import TaraApiError
from .schemas import (
    AlvoPesagemTipo,
    CampoCapturaCreate,
    CampoCapturaUpdate,
    CatalogImportRequest,
    CatalogKind,
    CommodityGruposCapturaPut,
    ConfiguracaoPesagemPut,
    DeliveryAckRequest,
    EstacaoCamposCapturaPut,
    GrupoCapturaCreate,
    GrupoCapturaUpdate,
    OfficialMarkCreate,
    ProdutoGruposCapturaPut,
    OrderStationUpdate,
    TaraClientRegistration,
    TaraConfigResponse,
    TaraConfigUpsert,
    TaraOperatorCreate,
    TaraOrderCancelRequest,
    TaraOrderCreate,
    TaraOrderUpdate,
    TaraWeighingPage,
    WeighingReconcileRequest,
)
from .service import (
    TaraNotConfigured,
    diagnose_connection,
    get_config,
    list_inbound_events,
    resolve_client,
    save_config,
    sync_deepfarms_catalog,
    sync_weighings,
)

router = APIRouter(prefix="/tara", tags=["Integração Pondaxis"])


def tara_http_exception(exc: TaraApiError | TaraNotConfigured) -> HTTPException:
    return HTTPException(status_code=exc.status_code if isinstance(exc, TaraApiError) else 409, detail=exc.detail if isinstance(exc, TaraApiError) else str(exc))


_error = tara_http_exception


@router.get("/config", response_model=TaraConfigResponse, dependencies=[Depends(require_tenant_permission("integrations:view"))])
async def read_config(tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> TaraConfigResponse:
    config = await get_config(db, str(tenant_id))
    if not config:
        raise HTTPException(404, "Pondaxis não configurado")
    return config


@router.put("/config", response_model=TaraConfigResponse, dependencies=[Depends(require_tenant_permission("integrations:configure"))])
async def write_config(payload: TaraConfigUpsert, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> TaraConfigResponse:
    return await save_config(db, str(tenant_id), payload)


@router.post("/config/testar-conexao", dependencies=[Depends(require_tenant_permission("integrations:configure"))])
async def test_connection(tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> dict[str, object]:
    """Diagnostica a conexão e a associação do Cliente sem retornar credenciais."""
    return await diagnose_connection(db, str(tenant_id))


@router.post("/clients", dependencies=[Depends(require_tenant_permission("integrations:configure"))])
async def register_client(payload: TaraClientRegistration, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).register_client(payload.model_dump(mode="json"))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/orders", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def create_order(
    payload: TaraOrderCreate,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
    current_user: Any = Depends(get_current_user),
) -> Any:
    try:
        data = payload.model_dump(mode="json", exclude_none=True)
        contexto = dict(data.get("contexto") or {})
        nome_usuario = getattr(current_user, "nome", None) or getattr(current_user, "name", None)
        email_usuario = getattr(current_user, "email", None)
        if nome_usuario and not contexto.get("criado_por_nome"):
            contexto["criado_por_nome"] = str(nome_usuario).strip()
        if email_usuario and not contexto.get("criado_por_email"):
            contexto["criado_por_email"] = str(email_usuario).strip()
        if contexto:
            data["contexto"] = contexto
        return await (await resolve_client(db, str(tenant_id))).create_order(data)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.patch("/orders/{order_id}/station", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def redirect_order_station(order_id: str, payload: OrderStationUpdate, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).redirect_order_station(order_id, payload.estacao_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.patch("/orders/{order_id}", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def update_order(order_id: str, payload: TaraOrderUpdate, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).update_order(order_id, payload.model_dump(mode="json", exclude_none=True))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/orders/{order_id}/cancel", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def cancel_order(order_id: str, payload: TaraOrderCancelRequest, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).cancel_order(order_id, payload.model_dump(mode="json", exclude_none=True))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/operators", dependencies=[Depends(require_tenant_permission("balanca:operador:create"))])
async def create_operator(payload: TaraOperatorCreate, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    """Publicamente projeta um operador do DeepFarms na TARA."""
    try:
        return await (await resolve_client(db, str(tenant_id))).create_operator(payload.model_dump(mode="json"))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/operators", dependencies=[Depends(require_tenant_permission("balanca:operador:view"))])
async def list_operators(tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    """Consulta operadores do cliente na Conta TARA."""
    try:
        return await (await resolve_client(db, str(tenant_id))).list_operators()
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/operators/{operator_id}/revoke", dependencies=[Depends(require_tenant_permission("balanca:operador:edit"))])
async def revoke_operator(operator_id: str, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    """Solicita revogação da projeção do operador na TARA."""
    try:
        return await (await resolve_client(db, str(tenant_id))).revoke_operator(operator_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


async def _enriquecer_ordem_romaneio(db: AsyncSession, tenant_id: UUID, order: dict) -> dict:
    """Preenche contexto de romaneio (número, safra, commodity, descrição) quando ausente na ordem."""
    if not isinstance(order, dict):
        return order
    ref = order.get("external_reference") or order.get("referencia_externa") or ""
    if not isinstance(ref, str) or not ref.startswith("agricola:romaneio:"):
        return order
    ctx = dict(order.get("contexto") or {})
    if ctx.get("descricao") and (ctx.get("commodity_nome") or ctx.get("produto_nome")) and ctx.get("numero_romaneio"):
        return order
    try:
        romaneio_id = UUID(ref.removeprefix("agricola:romaneio:").split(":")[0])
    except ValueError:
        return order

    from sqlalchemy import select
    from agricola.romaneios.models import RomaneioColheita
    from agricola.romaneios.service import resolver_contexto_romaneio

    stmt = select(RomaneioColheita).where(
        RomaneioColheita.id == romaneio_id,
        RomaneioColheita.tenant_id == tenant_id,
    )
    romaneio = (await db.execute(stmt)).scalar_one_or_none()
    if romaneio is None:
        return order

    dados = await resolver_contexto_romaneio(db, tenant_id, romaneio)
    for campo in ("numero_romaneio", "safra_nome", "talhao_nome", "commodity_nome", "commodity_codigo", "produto_nome", "descricao"):
        if not ctx.get(campo) and dados.get(campo):
            ctx[campo] = dados[campo]
    return {**order, "contexto": ctx}


def _extract_romaneio_id_para_enriquecer(order: dict) -> UUID | None:
    if not isinstance(order, dict):
        return None
    ref = order.get("external_reference") or order.get("referencia_externa") or ""
    if not isinstance(ref, str) or not ref.startswith("agricola:romaneio:"):
        return None
    ctx = dict(order.get("contexto") or {})
    if ctx.get("descricao") and (ctx.get("commodity_nome") or ctx.get("produto_nome")) and ctx.get("numero_romaneio"):
        return None
    try:
        return UUID(ref.removeprefix("agricola:romaneio:").split(":")[0])
    except ValueError:
        return None


async def _enriquecer_ordens_romaneio(db: AsyncSession, tenant_id: UUID, orders: list[dict]) -> list[dict]:
    """Enriquece ordens de romaneio em lote para evitar N+1 queries na listagem."""
    ids_pendentes = {
        romaneio_id
        for order in orders
        if (romaneio_id := _extract_romaneio_id_para_enriquecer(order)) is not None
    }
    if not ids_pendentes:
        return orders

    from sqlalchemy import select
    from agricola.romaneios.models import RomaneioColheita
    from agricola.romaneios.service import resolver_contexto_romaneio

    stmt = select(RomaneioColheita).where(
        RomaneioColheita.id.in_(list(ids_pendentes)),
        RomaneioColheita.tenant_id == tenant_id,
    )
    romaneios = (await db.execute(stmt)).scalars().all()
    mapa_romaneios = {romaneio.id: romaneio for romaneio in romaneios}
    if not mapa_romaneios:
        return orders

    cache_contexto: dict[UUID, dict[str, Any]] = {}
    resultado: list[dict] = []
    campos = ("numero_romaneio", "safra_nome", "talhao_nome", "commodity_nome", "commodity_codigo", "produto_nome", "descricao")
    for order in orders:
        romaneio_id = _extract_romaneio_id_para_enriquecer(order)
        romaneio = mapa_romaneios.get(romaneio_id) if romaneio_id else None
        if romaneio is None:
            resultado.append(order)
            continue
        if romaneio.id not in cache_contexto:
            cache_contexto[romaneio.id] = await resolver_contexto_romaneio(db, tenant_id, romaneio)
        dados = cache_contexto[romaneio.id]
        ctx = dict(order.get("contexto") or {})
        for campo in campos:
            if not ctx.get(campo) and dados.get(campo):
                ctx[campo] = dados[campo]
        resultado.append({**order, "contexto": ctx})
    return resultado


@router.get("/orders/{order_id}", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_order(order_id: str, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        order = await (await resolve_client(db, str(tenant_id))).get_order(order_id)
        return await _enriquecer_ordem_romaneio(db, tenant_id, order)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/orders", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_orders(limit: int = Query(100, ge=1, le=100), cursor: str | None = None, status: str | None = None, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        res = await (await resolve_client(db, str(tenant_id))).list_orders(limit, cursor, status)
        if isinstance(res, dict) and isinstance(res.get("items"), list):
            res["items"] = await _enriquecer_ordens_romaneio(db, tenant_id, res["items"])
        elif isinstance(res, list):
            res = await _enriquecer_ordens_romaneio(db, tenant_id, res)
        return res
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/orders/{order_id}/official-marks", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_order_official_marks(order_id: str, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).get_order_official_marks(order_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/orders/{order_id}/official-marks", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def create_order_official_mark(order_id: str, payload: OfficialMarkCreate, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).create_order_official_mark(order_id, payload.model_dump(exclude_none=True))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/orders/{order_id}/result-history", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_order_result_history(order_id: str, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).get_order_result_history(order_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/orders/{order_id}/reconciliation", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def reconcile_order(order_id: str, payload: dict[str, Any], tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).reconcile_order(order_id, payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/orders/{order_id}/reconciliation-audit", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_order_reconciliation_audit(order_id: str, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).get_order_reconciliation_audit(order_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/weighings", response_model=TaraWeighingPage, dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_weighings(limit: int = Query(100, ge=1, le=100), cursor: str | None = None, status: str | None = None, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).list_weighings(limit, cursor, status)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/weighings/{weighing_id}/reconcile", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def reconcile_weighing(weighing_id: str, payload: WeighingReconcileRequest, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).reconcile_weighing(weighing_id, payload.model_dump(exclude_none=True))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/events", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_events(limit: int = Query(100, ge=1, le=100), cursor: str | None = None, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).list_events(limit, cursor)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/delivery/pending", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_pending_delivery(limit: int = Query(100, ge=1, le=100), cursor: str | None = None, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).list_pending_delivery(limit, cursor)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/delivery/ack", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def ack_delivery(payload: DeliveryAckRequest, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).ack_delivery(payload.event_ids)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/inbound-events", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_inbound_events(event_type: str | None = None, limit: int = Query(100, ge=1, le=200), tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> list[dict[str, Any]]:
    return await list_inbound_events(db, str(tenant_id), event_type=event_type, limit=limit)


@router.post("/weighings/sync", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def sync_tara_weighings(limit: int = Query(100, ge=1, le=100), tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    try:
        return {"items": await sync_weighings(db, str(tenant_id), limit)}
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/webhooks", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_webhook(tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).get_webhook()
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.put("/webhooks", dependencies=[Depends(require_tenant_permission("balanca:configure"))])
async def write_webhook(payload: dict[str, Any], tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).manage_webhook(payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/webhooks/replay", dependencies=[Depends(require_tenant_permission("balanca:configure"))])
async def replay_webhook(payload: dict[str, Any], tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).replay_webhook(payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/stations", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_stations(tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).list_stations()
    except TaraApiError as exc:
        # GET /v1/stations no Pondaxis exige Bearer de backoffice; não deve
        # derrubar a visão geral quando a credencial API Client está válida.
        if exc.status_code in (401, 403) and "backoffice" in exc.detail.lower():
            return []
        raise _error(exc) from exc
    except TaraNotConfigured as exc:
        raise _error(exc) from exc


@router.post("/stations/activate", dependencies=[Depends(require_tenant_permission("balanca:configure"))])
async def activate_station(payload: dict[str, Any], tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).activate_station(payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/catalogs/{kind}", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_catalog(
    kind: CatalogKind,
    ativo: bool | None = None,
    incluir_inativos: bool | None = None,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> Any:
    params: dict[str, str] = {}
    if ativo is not None:
        params["ativo"] = "true" if ativo else "false"
    if incluir_inativos is not None:
        flag = "true" if incluir_inativos else "false"
        params["incluir_inativos"] = flag
        params["include_inactive"] = flag
    try:
        return await (await resolve_client(db, str(tenant_id))).list_catalog(kind, params=params or None)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.patch("/catalogs/produtos/{produto_id}", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def update_catalog_product(
    produto_id: str,
    payload: dict[str, Any],
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> Any:
    """Atualiza parcialmente um produto no catálogo Pondaxis."""
    try:
        return await (await resolve_client(db, str(tenant_id))).update_catalog_product(produto_id, payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/catalogs/produtos/{produto_id}/inativar", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def inactivate_catalog_product(
    produto_id: str,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> Any:
    """Inativa (soft-delete) um produto no catálogo Pondaxis."""
    try:
        return await (await resolve_client(db, str(tenant_id))).inactivate_catalog_product(produto_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/catalogs/produtos/{produto_id}/reativar", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def reactivate_catalog_product(
    produto_id: str,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> Any:
    """Reativa um produto no catálogo Pondaxis."""
    try:
        return await (await resolve_client(db, str(tenant_id))).reactivate_catalog_product(produto_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/catalogs/{kind}", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def upsert_catalog_item(kind: CatalogKind, payload: dict[str, Any], tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).upsert_catalog_item(kind, payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/catalogs/{kind}/import", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def import_catalog(kind: CatalogKind, payload: CatalogImportRequest, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).import_catalog(kind, payload.items)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/catalogs/{kind}/sync-from-deepfarms", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def sync_catalog_from_deepfarms(kind: CatalogKind, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await sync_deepfarms_catalog(db, str(tenant_id), kind)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/campos-captura", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_campos_captura_endpoint(
    status: str | None = None,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    from .campos_captura_service import list_campos_captura
    return await list_campos_captura(db, str(tenant_id), status=status)


@router.post("/campos-captura", status_code=201, dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def create_campo_captura_endpoint(
    payload: CampoCapturaCreate,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import create_campo_captura
    return await create_campo_captura(db, str(tenant_id), payload)


@router.patch("/campos-captura/{campo_id}", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def update_campo_captura_endpoint(
    campo_id: UUID,
    payload: CampoCapturaUpdate,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import update_campo_captura
    return await update_campo_captura(db, str(tenant_id), campo_id, payload)


@router.delete("/campos-captura/{campo_id}", status_code=204, dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def delete_campo_captura_endpoint(
    campo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> None:
    from .campos_captura_service import delete_campo_captura
    await delete_campo_captura(db, str(tenant_id), campo_id)


@router.post("/campos-captura/{campo_id}/arquivar", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def archive_campo_captura_endpoint(
    campo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import set_campo_captura_status
    return await set_campo_captura_status(db, str(tenant_id), campo_id, "INATIVO")


@router.post("/campos-captura/{campo_id}/reativar", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def reactivate_campo_captura_endpoint(
    campo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import set_campo_captura_status
    return await set_campo_captura_status(db, str(tenant_id), campo_id, "ATIVO")


@router.post("/campos-captura/sync", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def sync_all_campos_captura_endpoint(
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import sync_all_campos_captura
    try:
        return await sync_all_campos_captura(db, str(tenant_id))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/campos-captura/{campo_id}/sync", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def sync_single_campo_captura_endpoint(
    campo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import sync_campo_captura
    try:
        return await sync_campo_captura(db, str(tenant_id), campo_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/stations/{station_id}/capture-fields", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def get_station_capture_fields_endpoint(
    station_id: str,
    source: str = Query(default="local", pattern="^(local|pondaxis)$"),
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> Any:
    if source == "pondaxis":
        try:
            return await (await resolve_client(db, str(tenant_id))).get_station_capture_fields(station_id)
        except (TaraApiError, TaraNotConfigured) as exc:
            raise _error(exc) from exc
    from .campos_captura_service import get_station_capture_fields_config
    return await get_station_capture_fields_config(db, str(tenant_id), station_id)


@router.put("/stations/{station_id}/capture-fields", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def put_station_capture_fields_endpoint(
    station_id: str,
    payload: EstacaoCamposCapturaPut,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .campos_captura_service import put_station_capture_fields_config
    try:
        return await put_station_capture_fields_config(db, str(tenant_id), station_id, payload)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/grupos-captura", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_grupos_captura_endpoint(
    status: str | None = None,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    from .grupos_captura_service import list_grupos_captura
    return await list_grupos_captura(db, str(tenant_id), status=status)


@router.post("/grupos-captura", status_code=201, dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def create_grupo_captura_endpoint(
    payload: GrupoCapturaCreate,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .grupos_captura_service import create_grupo_captura
    return await create_grupo_captura(db, str(tenant_id), payload)


@router.patch("/grupos-captura/{grupo_id}", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def update_grupo_captura_endpoint(
    grupo_id: UUID,
    payload: GrupoCapturaUpdate,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .grupos_captura_service import update_grupo_captura
    return await update_grupo_captura(db, str(tenant_id), grupo_id, payload)


@router.delete("/grupos-captura/{grupo_id}", status_code=204, dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def delete_grupo_captura_endpoint(
    grupo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> None:
    from .grupos_captura_service import delete_grupo_captura
    await delete_grupo_captura(db, str(tenant_id), grupo_id)


@router.get("/produtos/{produto_id}/grupos-captura", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def get_produto_grupos_captura_endpoint(
    produto_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    from .grupos_captura_service import get_produto_grupos_captura
    return await get_produto_grupos_captura(db, str(tenant_id), produto_id)


@router.put("/produtos/{produto_id}/grupos-captura", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def put_produto_grupos_captura_endpoint(
    produto_id: UUID,
    payload: ProdutoGruposCapturaPut,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    from .grupos_captura_service import put_produto_grupos_captura
    return await put_produto_grupos_captura(db, str(tenant_id), produto_id, payload)


@router.post("/grupos-captura/{grupo_id}/arquivar", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def archive_grupo_captura_endpoint(
    grupo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .grupos_captura_service import set_grupo_captura_status
    return await set_grupo_captura_status(db, str(tenant_id), grupo_id, "INATIVO")


@router.post("/grupos-captura/{grupo_id}/reativar", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def reactivate_grupo_captura_endpoint(
    grupo_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .grupos_captura_service import set_grupo_captura_status
    return await set_grupo_captura_status(db, str(tenant_id), grupo_id, "ATIVO")


@router.post("/grupos-captura/sync", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def sync_grupos_captura_endpoint(
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .grupos_captura_service import sync_grupos_captura_pondaxis
    try:
        return await sync_grupos_captura_pondaxis(db, str(tenant_id))
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.post("/produtos/{produto_id}/grupos-captura/sync", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def sync_produto_grupos_endpoint(
    produto_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from .grupos_captura_service import sync_produto_grupos_pondaxis
    try:
        return await sync_produto_grupos_pondaxis(db, str(tenant_id), produto_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/commodities/{commodity_id}/grupos-captura", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def get_commodity_grupos_captura_endpoint(
    commodity_id: UUID,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    from .grupos_captura_service import get_commodity_grupos_captura
    return await get_commodity_grupos_captura(db, str(tenant_id), commodity_id)


@router.put("/commodities/{commodity_id}/grupos-captura", dependencies=[Depends(require_tenant_permission("balanca:write"))])
async def put_commodity_grupos_captura_endpoint(
    commodity_id: UUID,
    payload: CommodityGruposCapturaPut,
    tenant_id: UUID = Depends(get_tenant_id),
    db: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    from .grupos_captura_service import put_commodity_grupos_captura
    return await put_commodity_grupos_captura(db, str(tenant_id), commodity_id, payload)


@router.get("/configuracoes-pesagem/{alvo_tipo}/{alvo_id}")
async def obter_configuracao_pesagem(
    alvo_tipo: AlvoPesagemTipo,
    alvo_id: UUID,
    db: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_tenant_permission("integracoes:read")),
):
    from .configuracao_pesagem_service import get_configuracao_pesagem

    return await get_configuracao_pesagem(db, str(tenant_id), alvo_tipo, alvo_id)


@router.put("/configuracoes-pesagem/{alvo_tipo}/{alvo_id}")
async def salvar_configuracao_pesagem(
    alvo_tipo: AlvoPesagemTipo,
    alvo_id: UUID,
    payload: ConfiguracaoPesagemPut,
    db: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_tenant_permission("integracoes:write")),
):
    from .configuracao_pesagem_service import put_configuracao_pesagem

    return await put_configuracao_pesagem(db, str(tenant_id), alvo_tipo, alvo_id, payload)


@router.get("/configuracoes-pesagem")
async def listar_configuracoes_pesagem(
    alvo_tipo: AlvoPesagemTipo | None = Query(default=None),
    db: AsyncSession = Depends(get_session),
    tenant_id: UUID = Depends(get_tenant_id),
    _: None = Depends(require_tenant_permission("integracoes:read")),
):
    from .configuracao_pesagem_service import list_configuracoes_pesagem

    return await list_configuracoes_pesagem(db, str(tenant_id), alvo_tipo=alvo_tipo)
