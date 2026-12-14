"""Endpoints internos que orquestram a integração com o Pondaxis."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from core.dependencies import get_session, get_tenant_id, require_tenant_permission

from .client import TaraApiError
from .schemas import (
    CatalogImportRequest,
    CatalogKind,
    DeliveryAckRequest,
    OfficialMarkCreate,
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
async def create_order(payload: TaraOrderCreate, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).create_order(payload.model_dump(mode="json", exclude_none=True))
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


@router.get("/orders/{order_id}", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def read_order(order_id: str, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).get_order(order_id)
    except (TaraApiError, TaraNotConfigured) as exc:
        raise _error(exc) from exc


@router.get("/orders", dependencies=[Depends(require_tenant_permission("balanca:read"))])
async def list_orders(limit: int = Query(100, ge=1, le=100), cursor: str | None = None, status: str | None = None, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).list_orders(limit, cursor, status)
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
async def list_catalog(kind: CatalogKind, tenant_id: UUID = Depends(get_tenant_id), db: AsyncSession = Depends(get_session)) -> Any:
    try:
        return await (await resolve_client(db, str(tenant_id))).list_catalog(kind)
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
