"""Serviço de cadastro, associação por estação e sincronização de Campos Dinâmicos de Captura com o Pondaxis."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from integracoes.models import (
    PondaxisCampoCaptura,
    PondaxisEstacaoCampoCaptura,
    PondaxisGrupoCampoItem,
)

from .configuracao_pesagem_service import normalizar_momentos
from .schemas import CampoCapturaCreate, CampoCapturaUpdate, EstacaoCamposCapturaPut
from .service import resolve_client


def _serialize_campo(row: PondaxisCampoCaptura) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "tenant_id": str(row.tenant_id),
        "pondaxis_id": row.pondaxis_id,
        "chave": row.chave,
        "rotulo": row.rotulo,
        "tipo": row.tipo,
        "opcoes": row.opcoes,
        "unidade": row.unidade,
        "valor_padrao": row.valor_padrao,
        "classificacao_papel": getattr(row, "classificacao_papel", "NENHUM") or "NENHUM",
        "obrigatorio_padrao": bool(row.obrigatorio_padrao),
        "momentos_padrao": normalizar_momentos(list(row.momentos_padrao or [])),
        "direcoes_padrao": list(row.direcoes_padrao or []),
        "status": row.status,
        "last_synced_at": row.last_synced_at.isoformat() if row.last_synced_at else None,
    }


def campo_captura_to_pondaxis_payload(row: PondaxisCampoCaptura) -> dict[str, Any]:
    """Converte o registro local para o contrato POST /v1/catalogs/campos-captura(/import)."""
    return {
        "external_id": str(row.id),
        "chave": row.chave,
        "rotulo": row.rotulo,
        "tipo": row.tipo,
        "opcoes": row.opcoes if row.tipo == "SELECAO" else None,
        "unidade": row.unidade,
        "valor_padrao": row.valor_padrao,
        "obrigatorio_padrao": bool(row.obrigatorio_padrao),
        "momentos_padrao": normalizar_momentos(list(row.momentos_padrao or [])),
        "direcoes_padrao": list(row.direcoes_padrao or []),
        "status": row.status,
    }


async def _set_rls(db: AsyncSession, tenant_id: str) -> UUID:
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": str(tenant_id)})
    return UUID(str(tenant_id))


async def list_campos_captura(
    db: AsyncSession, tenant_id: str, status: str | None = None
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = select(PondaxisCampoCaptura).where(PondaxisCampoCaptura.tenant_id == tenant_uuid)
    if status:
        stmt = stmt.where(PondaxisCampoCaptura.status == status)
    stmt = stmt.order_by(PondaxisCampoCaptura.chave.asc())
    rows = (await db.execute(stmt)).scalars().all()
    return [_serialize_campo(r) for r in rows]


async def create_campo_captura(
    db: AsyncSession, tenant_id: str, payload: CampoCapturaCreate
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    existing = (
        await db.execute(
            select(PondaxisCampoCaptura).where(
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
                PondaxisCampoCaptura.chave == payload.chave,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(409, f"Já existe um campo de captura com a chave '{payload.chave}'.")

    row = PondaxisCampoCaptura(
        tenant_id=tenant_uuid,
        chave=payload.chave,
        rotulo=payload.rotulo,
        tipo=payload.tipo,
        opcoes=payload.opcoes,
        unidade=payload.unidade,
        valor_padrao=payload.valor_padrao,
        classificacao_papel=payload.classificacao_papel,
        obrigatorio_padrao=payload.obrigatorio_padrao,
        momentos_padrao=normalizar_momentos(list(payload.momentos_padrao)),
        direcoes_padrao=list(payload.direcoes_padrao),
        status=payload.status,
    )
    db.add(row)
    await db.commit()
    await _set_rls(db, tenant_id)
    await db.refresh(row)
    return _serialize_campo(row)


async def update_campo_captura(
    db: AsyncSession, tenant_id: str, campo_id: UUID, payload: CampoCapturaUpdate
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    row = (
        await db.execute(
            select(PondaxisCampoCaptura).where(
                PondaxisCampoCaptura.id == campo_id,
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Campo de captura não encontrado.")

    data = payload.model_dump(exclude_unset=True)
    if "momentos_padrao" in data:
        data["momentos_padrao"] = normalizar_momentos(data.pop("momentos_padrao") or [])
    for key, value in data.items():
        setattr(row, key, value)

    if row.tipo == "SELECAO":
        opcoes_limpas = [o.strip() for o in (row.opcoes or []) if isinstance(o, str) and o.strip()]
        if not opcoes_limpas:
            raise HTTPException(422, "opcoes é obrigatório e não pode ser vazio quando tipo = SELECAO")
        row.opcoes = opcoes_limpas

    await db.commit()
    await _set_rls(db, tenant_id)
    await db.refresh(row)
    return _serialize_campo(row)


async def delete_campo_captura(db: AsyncSession, tenant_id: str, campo_id: UUID | str) -> None:
    tenant_uuid = await _set_rls(db, tenant_id)
    campo_uuid = UUID(str(campo_id))
    row = (
        await db.execute(
            select(PondaxisCampoCaptura).where(
                PondaxisCampoCaptura.id == campo_uuid,
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Campo de captura não encontrado.")

    em_grupo = (
        await db.execute(
            select(PondaxisGrupoCampoItem.id).where(
                PondaxisGrupoCampoItem.tenant_id == tenant_uuid,
                PondaxisGrupoCampoItem.campo_captura_id == campo_uuid,
            ).limit(1)
        )
    ).scalar_one_or_none()
    em_estacao = (
        await db.execute(
            select(PondaxisEstacaoCampoCaptura.id).where(
                PondaxisEstacaoCampoCaptura.tenant_id == tenant_uuid,
                PondaxisEstacaoCampoCaptura.campo_captura_id == campo_uuid,
            ).limit(1)
        )
    ).scalar_one_or_none()
    if em_grupo is not None or em_estacao is not None:
        raise HTTPException(
            409,
            "Campo em uso em grupo ou estação. Use Arquivar (status INATIVO) para preservar o histórico.",
        )

    await db.delete(row)
    await db.commit()


async def set_campo_captura_status(
    db: AsyncSession, tenant_id: str, campo_id: UUID | str, novo_status: str
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    campo_uuid = UUID(str(campo_id))
    row = (
        await db.execute(
            select(PondaxisCampoCaptura).where(
                PondaxisCampoCaptura.id == campo_uuid,
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Campo de captura não encontrado.")
    row.status = novo_status
    await db.commit()
    await _set_rls(db, tenant_id)
    await db.refresh(row)
    return _serialize_campo(row)


def _apply_pondaxis_sync_response(
    rows_by_ext: dict[str, PondaxisCampoCaptura],
    rows_by_chave: dict[str, PondaxisCampoCaptura],
    response: Any,
    synced_at: datetime,
) -> None:
    items: list[dict[str, Any]] = []
    if isinstance(response, dict):
        if isinstance(response.get("items"), list):
            items = [i for i in response["items"] if isinstance(i, dict)]
        elif response.get("id") or response.get("chave") or response.get("external_id"):
            items = [response]
    elif isinstance(response, list):
        items = [i for i in response if isinstance(i, dict)]

    for item in items:
        ext_id = str(item.get("external_id") or "")
        chave = str(item.get("chave") or "")
        target = rows_by_ext.get(ext_id) or rows_by_chave.get(chave)
        if target is None:
            continue
        if item.get("id"):
            target.pondaxis_id = str(item["id"])
        target.last_synced_at = synced_at


async def sync_campo_captura(
    db: AsyncSession, tenant_id: str, campo_id: UUID
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    row = (
        await db.execute(
            select(PondaxisCampoCaptura).where(
                PondaxisCampoCaptura.id == campo_id,
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Campo de captura não encontrado.")

    payload = campo_captura_to_pondaxis_payload(row)
    client = await resolve_client(db, tenant_id)
    result = await client.upsert_catalog_item("campos-captura", payload)

    await _set_rls(db, tenant_id)
    now = datetime.now(timezone.utc)
    row = (
        await db.execute(
            select(PondaxisCampoCaptura).where(
                PondaxisCampoCaptura.id == campo_id,
                PondaxisCampoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one()
    _apply_pondaxis_sync_response({str(row.id): row}, {row.chave: row}, result, now)
    row.last_synced_at = now
    await db.commit()
    await _set_rls(db, tenant_id)
    await db.refresh(row)
    return {"campo": _serialize_campo(row), "pondaxis_result": result}


async def sync_all_campos_captura(db: AsyncSession, tenant_id: str) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    rows = list(
        (
            await db.execute(
                select(PondaxisCampoCaptura)
                .where(PondaxisCampoCaptura.tenant_id == tenant_uuid)
                .order_by(PondaxisCampoCaptura.chave.asc())
            )
        )
        .scalars()
        .all()
    )
    if not rows:
        return {"kind": "campos-captura", "sent": 0, "result": {"imported": 0}}

    items = [campo_captura_to_pondaxis_payload(r) for r in rows]
    client = await resolve_client(db, tenant_id)
    result = await client.import_catalog("campos-captura", items)

    now = datetime.now(timezone.utc)
    await _set_rls(db, tenant_id)
    rows = list(
        (
            await db.execute(
                select(PondaxisCampoCaptura).where(PondaxisCampoCaptura.tenant_id == tenant_uuid)
            )
        )
        .scalars()
        .all()
    )
    rows_by_ext = {str(r.id): r for r in rows}
    rows_by_chave = {r.chave: r for r in rows}
    _apply_pondaxis_sync_response(rows_by_ext, rows_by_chave, result, now)

    # Se o import não retornou os UUIDs gerados pelo Pondaxis, consulta o catálogo para mapear pondaxis_id.
    if any(r.pondaxis_id is None for r in rows):
        try:
            catalog_items = await client.list_catalog("campos-captura")
            await _set_rls(db, tenant_id)
            rows = list(
                (
                    await db.execute(
                        select(PondaxisCampoCaptura).where(PondaxisCampoCaptura.tenant_id == tenant_uuid)
                    )
                )
                .scalars()
                .all()
            )
            _apply_pondaxis_sync_response(
                {str(r.id): r for r in rows},
                {r.chave: r for r in rows},
                catalog_items,
                now,
            )
        except Exception:
            await _set_rls(db, tenant_id)

    for r in rows:
        r.last_synced_at = now
    await db.commit()
    return {"kind": "campos-captura", "sent": len(items), "result": result}


async def get_station_capture_fields_config(
    db: AsyncSession, tenant_id: str, station_id: str
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisEstacaoCampoCaptura, PondaxisCampoCaptura)
        .join(
            PondaxisCampoCaptura,
            PondaxisEstacaoCampoCaptura.campo_captura_id == PondaxisCampoCaptura.id,
        )
        .where(
            PondaxisEstacaoCampoCaptura.tenant_id == tenant_uuid,
            PondaxisEstacaoCampoCaptura.station_id == station_id,
        )
        .order_by(PondaxisEstacaoCampoCaptura.ordem.asc())
    )
    rows = (await db.execute(stmt)).all()
    return [
        {
            "id": str(assoc.id),
            "station_id": assoc.station_id,
            "campo_captura_id": str(assoc.campo_captura_id),
            "pondaxis_campo_id": campo.pondaxis_id,
            "chave": campo.chave,
            "rotulo": campo.rotulo,
            "tipo": campo.tipo,
            "ordem": assoc.ordem,
            "obrigatorio": assoc.obrigatorio,
            "momentos": (
                normalizar_momentos(assoc.momentos)
                if assoc.momentos is not None
                else normalizar_momentos(list(campo.momentos_padrao or []))
            ),
            "momentos_override": (
                normalizar_momentos(assoc.momentos) if assoc.momentos is not None else None
            ),
            "obrigatorio_efetivo": (
                assoc.obrigatorio if assoc.obrigatorio is not None else bool(campo.obrigatorio_padrao)
            ),
        }
        for assoc, campo in rows
    ]


async def put_station_capture_fields_config(
    db: AsyncSession,
    tenant_id: str,
    station_id: str,
    payload: EstacaoCamposCapturaPut,
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    all_campos = list(
        (
            await db.execute(
                select(PondaxisCampoCaptura).where(PondaxisCampoCaptura.tenant_id == tenant_uuid)
            )
        )
        .scalars()
        .all()
    )
    by_id = {str(c.id): c for c in all_campos}
    by_pondaxis_id = {c.pondaxis_id: c for c in all_campos if c.pondaxis_id}

    resolved_items: list[tuple[PondaxisCampoCaptura, int, bool | None, list[str] | None]] = []
    for item in payload.campos_captura:
        campo = by_id.get(item.campo_captura_id) or by_pondaxis_id.get(item.campo_captura_id)
        if campo is None:
            raise HTTPException(
                404,
                f"Campo de captura '{item.campo_captura_id}' não encontrado para este tenant.",
            )
        resolved_items.append((campo, item.ordem, item.obrigatorio, list(item.momentos) if item.momentos is not None else None))

    await db.execute(
        delete(PondaxisEstacaoCampoCaptura).where(
            PondaxisEstacaoCampoCaptura.tenant_id == tenant_uuid,
            PondaxisEstacaoCampoCaptura.station_id == station_id,
        )
    )
    for campo, ordem, obrigatorio, momentos in resolved_items:
        db.add(
            PondaxisEstacaoCampoCaptura(
                tenant_id=tenant_uuid,
                station_id=station_id,
                campo_captura_id=campo.id,
                ordem=ordem,
                obrigatorio=obrigatorio,
                momentos=momentos,
            )
        )
    await db.commit()

    pondaxis_result: Any = None
    if payload.sincronizar_pondaxis:
        client = await resolve_client(db, tenant_id)
        pondaxis_payload: list[dict[str, Any]] = []
        now = datetime.now(timezone.utc)
        for campo, ordem, obrigatorio, momentos in sorted(resolved_items, key=lambda x: x[1]):
            if not campo.pondaxis_id:
                upsert_resp = await client.upsert_catalog_item(
                    "campos-captura",
                    campo_captura_to_pondaxis_payload(campo),
                )
                if isinstance(upsert_resp, dict) and upsert_resp.get("id"):
                    await _set_rls(db, tenant_id)
                    db_campo = await db.get(PondaxisCampoCaptura, campo.id)
                    if db_campo:
                        db_campo.pondaxis_id = str(upsert_resp["id"])
                        db_campo.last_synced_at = now
                        await db.commit()
                    campo.pondaxis_id = str(upsert_resp["id"])
            if not campo.pondaxis_id:
                raise HTTPException(
                    502,
                    f"Pondaxis não retornou UUID para o campo '{campo.chave}'.",
                )
            pondaxis_payload.append(
                {
                    "campo_captura_id": campo.pondaxis_id,
                    "ordem": ordem,
                    "obrigatorio": obrigatorio if obrigatorio is not None else bool(campo.obrigatorio_padrao),
                    "momentos": momentos if momentos is not None else normalizar_momentos(list(campo.momentos_padrao or [])),
                }
            )
        pondaxis_result = await client.put_station_capture_fields(station_id, pondaxis_payload)

    saved = await get_station_capture_fields_config(db, tenant_id, station_id)
    return {
        "station_id": station_id,
        "campos_captura": saved,
        "pondaxis_result": pondaxis_result,
    }
