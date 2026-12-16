"""Serviço de Grupos de Campos de Captura e associação N:N com Produtos."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from integracoes.models import (
    PondaxisCampoCaptura,
    PondaxisCommodityGrupoCaptura,
    PondaxisGrupoCampoItem,
    PondaxisGrupoCaptura,
    PondaxisProdutoGrupoCaptura,
)

from .client import TaraApiError
from .schemas import (
    CommodityGruposCapturaPut,
    GrupoCampoItemInput,
    GrupoCapturaCreate,
    GrupoCapturaUpdate,
    ProdutoGruposCapturaPut,
)
from .service import resolve_client


async def _set_rls(db: AsyncSession, tenant_id: str | UUID) -> UUID:
    tenant_str = str(tenant_id)
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_str})
    return UUID(tenant_str)


def _serialize_grupo(
    grupo: PondaxisGrupoCaptura,
    itens: list[tuple[PondaxisGrupoCampoItem, PondaxisCampoCaptura]],
) -> dict[str, Any]:
    return {
        "id": str(grupo.id),
        "tenant_id": str(grupo.tenant_id),
        "pondaxis_id": grupo.pondaxis_id,
        "nome": grupo.nome,
        "descricao": grupo.descricao,
        "tipo_pesagem_padrao": grupo.tipo_pesagem_padrao,
        "etapas_padrao": list(grupo.etapas_padrao or []),
        "direcoes_padrao": list(grupo.direcoes_padrao or []),
        "status": grupo.status,
        "itens": [
            {
                "id": str(item.id),
                "campo_captura_id": str(item.campo_captura_id),
                "chave": campo.chave,
                "rotulo": campo.rotulo,
                "tipo": campo.tipo,
                "opcoes": campo.opcoes,
                "unidade": campo.unidade,
                "valor_padrao": campo.valor_padrao,
                "ordem": item.ordem,
                "ativo": bool(getattr(item, "ativo", True)),
                "obrigatorio": bool(item.obrigatorio),
                "etapas": item.etapas,
                "direcoes": item.direcoes,
            }
            for item, campo in itens
        ],
    }


async def _load_grupo_itens(
    db: AsyncSession, tenant_uuid: UUID, grupo_ids: list[UUID]
) -> dict[UUID, list[tuple[PondaxisGrupoCampoItem, PondaxisCampoCaptura]]]:
    if not grupo_ids:
        return {}
    stmt = (
        select(PondaxisGrupoCampoItem, PondaxisCampoCaptura)
        .join(PondaxisCampoCaptura, PondaxisGrupoCampoItem.campo_captura_id == PondaxisCampoCaptura.id)
        .where(
            PondaxisGrupoCampoItem.tenant_id == tenant_uuid,
            PondaxisGrupoCampoItem.grupo_id.in_(grupo_ids),
        )
        .order_by(PondaxisGrupoCampoItem.ordem.asc())
    )
    by_grupo: dict[UUID, list[tuple[PondaxisGrupoCampoItem, PondaxisCampoCaptura]]] = {gid: [] for gid in grupo_ids}
    for item, campo in (await db.execute(stmt)).all():
        by_grupo.setdefault(item.grupo_id, []).append((item, campo))
    return by_grupo


async def _replace_grupo_itens(
    db: AsyncSession,
    tenant_uuid: UUID,
    grupo_id: UUID,
    itens: list[GrupoCampoItemInput],
) -> None:
    campos = list(
        (await db.execute(select(PondaxisCampoCaptura).where(PondaxisCampoCaptura.tenant_id == tenant_uuid)))
        .scalars()
        .all()
    )
    by_id = {str(c.id): c for c in campos}
    await db.execute(
        delete(PondaxisGrupoCampoItem).where(
            PondaxisGrupoCampoItem.tenant_id == tenant_uuid,
            PondaxisGrupoCampoItem.grupo_id == grupo_id,
        )
    )
    for item in itens:
        campo = by_id.get(item.campo_captura_id)
        if campo is None:
            raise HTTPException(404, f"Campo de captura '{item.campo_captura_id}' não encontrado.")
        db.add(
            PondaxisGrupoCampoItem(
                tenant_id=tenant_uuid,
                grupo_id=grupo_id,
                campo_captura_id=campo.id,
                ordem=item.ordem,
                ativo=bool(getattr(item, "ativo", True)),
                obrigatorio=item.obrigatorio,
                etapas=list(item.etapas) if item.etapas is not None else None,
                direcoes=list(item.direcoes) if item.direcoes is not None else None,
            )
        )


async def list_grupos_captura(
    db: AsyncSession, tenant_id: str | UUID, status: str | None = None
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = select(PondaxisGrupoCaptura).where(PondaxisGrupoCaptura.tenant_id == tenant_uuid)
    if status:
        stmt = stmt.where(PondaxisGrupoCaptura.status == status)
    grupos = list((await db.execute(stmt.order_by(PondaxisGrupoCaptura.nome.asc()))).scalars().all())
    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for g in grupos])
    return [_serialize_grupo(g, itens_map.get(g.id, [])) for g in grupos]


async def create_grupo_captura(
    db: AsyncSession, tenant_id: str | UUID, payload: GrupoCapturaCreate
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    existing = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
                PondaxisGrupoCaptura.nome == payload.nome,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(409, f"Já existe um grupo com o nome '{payload.nome}'.")

    grupo = PondaxisGrupoCaptura(
        tenant_id=tenant_uuid,
        nome=payload.nome,
        descricao=payload.descricao,
        tipo_pesagem_padrao=payload.tipo_pesagem_padrao,
        etapas_padrao=list(payload.etapas_padrao),
        direcoes_padrao=list(payload.direcoes_padrao),
        status=payload.status,
    )
    db.add(grupo)
    await db.flush()
    if payload.itens:
        await _replace_grupo_itens(db, tenant_uuid, grupo.id, payload.itens)
    await db.commit()
    await _set_rls(db, tenant_uuid)
    await db.refresh(grupo)
    itens_map = await _load_grupo_itens(db, tenant_uuid, [grupo.id])
    return _serialize_grupo(grupo, itens_map.get(grupo.id, []))


async def update_grupo_captura(
    db: AsyncSession, tenant_id: str | UUID, grupo_id: UUID, payload: GrupoCapturaUpdate
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupo = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.id == grupo_id,
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if grupo is None:
        raise HTTPException(404, "Grupo de captura não encontrado.")

    data = payload.model_dump(exclude_unset=True)
    itens = data.pop("itens", None)
    for key, value in data.items():
        setattr(grupo, key, value)
    if payload.itens is not None:
        await _replace_grupo_itens(db, tenant_uuid, grupo.id, payload.itens)
    await db.commit()
    await _set_rls(db, tenant_uuid)
    await db.refresh(grupo)
    itens_map = await _load_grupo_itens(db, tenant_uuid, [grupo.id])
    return _serialize_grupo(grupo, itens_map.get(grupo.id, []))


async def delete_grupo_captura(db: AsyncSession, tenant_id: str | UUID, grupo_id: UUID | str) -> None:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupo_uuid = UUID(str(grupo_id))
    grupo = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.id == grupo_uuid,
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if grupo is None:
        raise HTTPException(404, "Grupo de captura não encontrado.")

    em_produto = (
        await db.execute(
            select(PondaxisProdutoGrupoCaptura.id).where(
                PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
                PondaxisProdutoGrupoCaptura.grupo_id == grupo_uuid,
            ).limit(1)
        )
    ).scalar_one_or_none()
    em_commodity = (
        await db.execute(
            select(PondaxisCommodityGrupoCaptura.id).where(
                PondaxisCommodityGrupoCaptura.tenant_id == tenant_uuid,
                PondaxisCommodityGrupoCaptura.grupo_id == grupo_uuid,
            ).limit(1)
        )
    ).scalar_one_or_none()
    if em_produto is not None or em_commodity is not None:
        raise HTTPException(
            409,
            "Grupo vinculado a produto ou commodity. Use Arquivar (status INATIVO) para preservar o histórico.",
        )

    await db.delete(grupo)
    await db.commit()


async def set_grupo_captura_status(
    db: AsyncSession, tenant_id: str | UUID, grupo_id: UUID | str, novo_status: str
) -> dict[str, Any]:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupo_uuid = UUID(str(grupo_id))
    grupo = (
        await db.execute(
            select(PondaxisGrupoCaptura).where(
                PondaxisGrupoCaptura.id == grupo_uuid,
                PondaxisGrupoCaptura.tenant_id == tenant_uuid,
            )
        )
    ).scalar_one_or_none()
    if grupo is None:
        raise HTTPException(404, "Grupo de captura não encontrado.")
    grupo.status = novo_status
    await db.commit()
    await _set_rls(db, tenant_uuid)
    await db.refresh(grupo)
    itens_map = await _load_grupo_itens(db, tenant_uuid, [grupo.id])
    return _serialize_grupo(grupo, itens_map.get(grupo.id, []))


async def get_produto_grupos_captura(
    db: AsyncSession, tenant_id: str | UUID, produto_id: UUID
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisProdutoGrupoCaptura, PondaxisGrupoCaptura)
        .join(PondaxisGrupoCaptura, PondaxisProdutoGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id == produto_id,
        )
        .order_by(PondaxisProdutoGrupoCaptura.ordem.asc())
    )
    rows = (await db.execute(stmt)).all()
    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for _, g in rows])
    return [
        {
            "id": str(assoc.id),
            "produto_id": str(assoc.produto_id),
            "grupo_id": str(assoc.grupo_id),
            "ordem": assoc.ordem,
            "grupo": _serialize_grupo(grupo, itens_map.get(grupo.id, [])),
        }
        for assoc, grupo in rows
    ]


async def put_produto_grupos_captura(
    db: AsyncSession,
    tenant_id: str | UUID,
    produto_id: UUID,
    payload: ProdutoGruposCapturaPut,
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupos = list(
        (await db.execute(select(PondaxisGrupoCaptura).where(PondaxisGrupoCaptura.tenant_id == tenant_uuid)))
        .scalars()
        .all()
    )
    by_id = {str(g.id): g for g in grupos}

    resolved: list[tuple[PondaxisGrupoCaptura, int]] = []
    for item in payload.grupos:
        grupo = by_id.get(item.grupo_id)
        if grupo is None:
            raise HTTPException(404, f"Grupo de captura '{item.grupo_id}' não encontrado.")
        resolved.append((grupo, item.ordem))

    await db.execute(
        delete(PondaxisProdutoGrupoCaptura).where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id == produto_id,
        )
    )
    for grupo, ordem in resolved:
        db.add(
            PondaxisProdutoGrupoCaptura(
                tenant_id=tenant_uuid,
                produto_id=produto_id,
                grupo_id=grupo.id,
                ordem=ordem,
            )
        )
    await db.commit()
    return await get_produto_grupos_captura(db, tenant_uuid, produto_id)


async def _resolver_de_grupos(
    db: AsyncSession,
    tenant_uuid: UUID,
    grupos: list[PondaxisGrupoCaptura],
) -> list[dict[str, Any]]:
    if not grupos:
        return []
    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for g in grupos])

    by_chave: dict[str, dict[str, Any]] = {}
    ordered_keys: list[str] = []

    for grupo in grupos:
        for item, campo in itens_map.get(grupo.id, []):
            if campo.status != "ATIVO" or not getattr(item, "ativo", True):
                continue
            etapas = list(item.etapas) if item.etapas is not None else list(grupo.etapas_padrao or [])
            direcoes = list(item.direcoes) if item.direcoes is not None else list(grupo.direcoes_padrao or [])
            if campo.chave not in by_chave:
                ordered_keys.append(campo.chave)
                entry: dict[str, Any] = {
                    "chave": campo.chave,
                    "rotulo": campo.rotulo,
                    "tipo": campo.tipo,
                    "obrigatorio": bool(item.obrigatorio),
                    "etapas": etapas,
                    "direcoes": direcoes,
                }
                if campo.tipo == "SELECAO" and campo.opcoes:
                    entry["opcoes"] = list(campo.opcoes)
                if campo.unidade is not None:
                    entry["unidade"] = campo.unidade
                if campo.valor_padrao is not None:
                    entry["valor_padrao"] = campo.valor_padrao
                by_chave[campo.chave] = entry
            else:
                existing = by_chave[campo.chave]
                existing["obrigatorio"] = existing["obrigatorio"] or bool(item.obrigatorio)
                if not existing["etapas"] or not etapas:
                    existing["etapas"] = []
                else:
                    existing["etapas"] = list(dict.fromkeys([*existing["etapas"], *etapas]))
                if not existing["direcoes"] or not direcoes:
                    existing["direcoes"] = []
                else:
                    existing["direcoes"] = list(dict.fromkeys([*existing["direcoes"], *direcoes]))

    return [by_chave[k] for k in ordered_keys]


async def resolver_campos_captura_para_produtos(
    db: AsyncSession,
    tenant_id: str | UUID,
    produto_ids: list[UUID],
) -> list[dict[str, Any]]:
    """Resolve campos de captura de 0, 1 ou N grupos vinculados aos produtos para envio em contexto.campos_captura."""
    if not produto_ids:
        return []
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisGrupoCaptura)
        .join(PondaxisProdutoGrupoCaptura, PondaxisProdutoGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id.in_(produto_ids),
            PondaxisGrupoCaptura.status == "ATIVO",
        )
        .order_by(PondaxisProdutoGrupoCaptura.ordem.asc())
    )
    grupos = list((await db.execute(stmt)).scalars().all())
    return await _resolver_de_grupos(db, tenant_uuid, grupos)


async def resolver_tipo_pesagem_para_produtos(
    db: AsyncSession,
    tenant_id: str | UUID,
    produto_ids: list[UUID],
) -> str | None:
    """Resolve o tipo padrão configurado nos grupos ativos dos produtos.

    Quando vários grupos configuram tipos diferentes, rejeita a solicitação em
    vez de selecionar um valor arbitrário. Grupos sem tipo definido não entram
    em conflito.
    """
    if not produto_ids:
        return None
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisGrupoCaptura.nome, PondaxisGrupoCaptura.tipo_pesagem_padrao)
        .join(PondaxisProdutoGrupoCaptura, PondaxisProdutoGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisProdutoGrupoCaptura.produto_id.in_(produto_ids),
            PondaxisGrupoCaptura.status == "ATIVO",
            PondaxisGrupoCaptura.tipo_pesagem_padrao.is_not(None),
        )
        .order_by(PondaxisProdutoGrupoCaptura.ordem.asc(), PondaxisGrupoCaptura.nome.asc())
    )
    configuracoes = list((await db.execute(stmt)).all())
    tipos = {tipo for _, tipo in configuracoes if tipo}
    if len(tipos) > 1:
        grupos = ", ".join(f"{nome}: {tipo}" for nome, tipo in configuracoes)
        raise HTTPException(
            status_code=409,
            detail=(
                "Os grupos de captura dos produtos definem tipos de pesagem diferentes. "
                f"Ajuste os grupos para usar o mesmo tipo. Configurações: {grupos}."
            ),
        )
    return next(iter(tipos), None)


async def resolver_tipo_pesagem_para_commodities(
    db: AsyncSession,
    tenant_id: str | UUID,
    commodity_ids: list[UUID],
) -> str | None:
    """Resolve o tipo padrão dos grupos de captura associados às commodities."""
    if not commodity_ids:
        return None
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisGrupoCaptura.nome, PondaxisGrupoCaptura.tipo_pesagem_padrao)
        .join(PondaxisCommodityGrupoCaptura, PondaxisCommodityGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisCommodityGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisCommodityGrupoCaptura.commodity_id.in_(commodity_ids),
            PondaxisGrupoCaptura.status == "ATIVO",
            PondaxisGrupoCaptura.tipo_pesagem_padrao.is_not(None),
        )
        .order_by(PondaxisCommodityGrupoCaptura.ordem.asc(), PondaxisGrupoCaptura.nome.asc())
    )
    configuracoes = list((await db.execute(stmt)).all())
    tipos = {tipo for _, tipo in configuracoes if tipo}
    if len(tipos) > 1:
        grupos = ", ".join(f"{nome}: {tipo}" for nome, tipo in configuracoes)
        raise HTTPException(
            status_code=409,
            detail=(
                "Os grupos de captura das commodities definem tipos de pesagem diferentes. "
                f"Ajuste os grupos para usar o mesmo tipo. Configurações: {grupos}."
            ),
        )
    return next(iter(tipos), None)


async def get_commodity_grupos_captura(
    db: AsyncSession, tenant_id: str | UUID, commodity_id: UUID
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisCommodityGrupoCaptura, PondaxisGrupoCaptura)
        .join(PondaxisGrupoCaptura, PondaxisCommodityGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisCommodityGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisCommodityGrupoCaptura.commodity_id == commodity_id,
        )
        .order_by(PondaxisCommodityGrupoCaptura.ordem.asc())
    )
    rows = (await db.execute(stmt)).all()
    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for _, g in rows])
    return [
        {
            "id": str(assoc.id),
            "commodity_id": str(assoc.commodity_id),
            "grupo_id": str(assoc.grupo_id),
            "ordem": assoc.ordem,
            "grupo": _serialize_grupo(grupo, itens_map.get(grupo.id, [])),
        }
        for assoc, grupo in rows
    ]


async def put_commodity_grupos_captura(
    db: AsyncSession,
    tenant_id: str | UUID,
    commodity_id: UUID,
    payload: CommodityGruposCapturaPut,
) -> list[dict[str, Any]]:
    tenant_uuid = await _set_rls(db, tenant_id)
    grupos = list(
        (await db.execute(select(PondaxisGrupoCaptura).where(PondaxisGrupoCaptura.tenant_id == tenant_uuid)))
        .scalars()
        .all()
    )
    by_id = {str(g.id): g for g in grupos}

    resolved: list[tuple[PondaxisGrupoCaptura, int]] = []
    for item in payload.grupos:
        grupo = by_id.get(item.grupo_id)
        if grupo is None:
            raise HTTPException(404, f"Grupo de captura '{item.grupo_id}' não encontrado.")
        resolved.append((grupo, item.ordem))

    await db.execute(
        delete(PondaxisCommodityGrupoCaptura).where(
            PondaxisCommodityGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisCommodityGrupoCaptura.commodity_id == commodity_id,
        )
    )
    for grupo, ordem in resolved:
        db.add(
            PondaxisCommodityGrupoCaptura(
                tenant_id=tenant_uuid,
                commodity_id=commodity_id,
                grupo_id=grupo.id,
                ordem=ordem,
            )
        )
    await db.commit()
    return await get_commodity_grupos_captura(db, tenant_uuid, commodity_id)


async def resolver_campos_captura_para_commodities(
    db: AsyncSession,
    tenant_id: str | UUID,
    commodity_ids: list[UUID],
) -> list[dict[str, Any]]:
    """Resolve campos de captura de 0, 1 ou N grupos vinculados às commodities (Colheita/Comercialização)."""
    if not commodity_ids:
        return []
    tenant_uuid = await _set_rls(db, tenant_id)
    stmt = (
        select(PondaxisGrupoCaptura)
        .join(PondaxisCommodityGrupoCaptura, PondaxisCommodityGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
        .where(
            PondaxisCommodityGrupoCaptura.tenant_id == tenant_uuid,
            PondaxisCommodityGrupoCaptura.commodity_id.in_(commodity_ids),
            PondaxisGrupoCaptura.status == "ATIVO",
        )
        .order_by(PondaxisCommodityGrupoCaptura.ordem.asc())
    )
    grupos = list((await db.execute(stmt)).scalars().all())
    return await _resolver_de_grupos(db, tenant_uuid, grupos)


async def sync_grupos_captura_pondaxis(db: AsyncSession, tenant_id: str | UUID) -> dict[str, Any]:
    """Sincroniza grupos de captura para /v1/catalogs/grupos-campos-captura/import (tolerante a 404)."""
    tenant_uuid = await _set_rls(db, tenant_id)
    grupos = list(
        (
            await db.execute(
                select(PondaxisGrupoCaptura)
                .where(PondaxisGrupoCaptura.tenant_id == tenant_uuid)
                .order_by(PondaxisGrupoCaptura.nome.asc())
            )
        )
        .scalars()
        .all()
    )
    if not grupos:
        return {"sent": 0, "pending_pondaxis": False, "result": {"imported": 0}}

    # Keep plain values for the response reconciliation below. The ORM instances
    # may be expired by the time the remote request completes, and reading an
    # expired attribute from an AsyncSession would attempt implicit IO.
    grupo_refs = [(g.id, str(g.id), g.nome) for g in grupos]

    itens_map = await _load_grupo_itens(db, tenant_uuid, [g.id for g in grupos])
    payload_items = [
        {
            "external_id": str(g.id),
            "nome": g.nome,
            "descricao": g.descricao,
            "etapas_padrao": list(g.etapas_padrao or []),
            "direcoes_padrao": list(g.direcoes_padrao or []),
            "status": g.status,
            "itens": [
                {
                    "campo_captura_id": campo.pondaxis_id or str(campo.id),
                    "external_campo_id": str(campo.id),
                    "ordem": item.ordem,
                    "ativo": bool(getattr(item, "ativo", True)),
                    "obrigatorio": bool(item.obrigatorio),
                    "etapas": item.etapas,
                    "direcoes": item.direcoes,
                }
                for item, campo in itens_map.get(g.id, [])
            ],
        }
        for g in grupos
    ]
    client = await resolve_client(db, str(tenant_uuid))
    try:
        result = await client.import_catalog("grupos-campos-captura", payload_items)
    except TaraApiError as exc:
        if exc.status_code == 404:
            return {
                "sent": 0,
                "pending_pondaxis": True,
                "message": "Endpoint /v1/catalogs/grupos-campos-captura/import ainda não disponível no Pondaxis.",
            }
        raise

    if isinstance(result, dict) and isinstance(result.get("items"), list):
        await _set_rls(db, tenant_uuid)
        by_ext = {external_id: (grupo_id, nome) for grupo_id, external_id, nome in grupo_refs}
        by_nome = {nome: grupo_id for grupo_id, _, nome in grupo_refs}
        for item in result["items"]:
            if not isinstance(item, dict):
                continue
            target = by_ext.get(str(item.get("external_id") or ""))
            grupo_id = target[0] if target else by_nome.get(str(item.get("nome") or ""))
            pondaxis_id = item.get("id")
            if grupo_id and pondaxis_id:
                await db.execute(
                    update(PondaxisGrupoCaptura)
                    .where(
                        PondaxisGrupoCaptura.id == grupo_id,
                        PondaxisGrupoCaptura.tenant_id == tenant_uuid,
                    )
                    .values(pondaxis_id=str(pondaxis_id))
                )
        await db.commit()

    return {"sent": len(payload_items), "pending_pondaxis": False, "result": result}


async def sync_produto_grupos_pondaxis(
    db: AsyncSession, tenant_id: str | UUID, produto_id: UUID
) -> dict[str, Any]:
    """Sincroniza primeiro o produto e depois seus grupos para o Pondaxis."""
    tenant_uuid = await _set_rls(db, tenant_id)
    from core.cadastros.produtos.models import Produto

    produto = (
        await db.execute(
            select(Produto).where(
                Produto.id == produto_id,
                Produto.ativo.is_(True),
                (Produto.tenant_id == tenant_uuid) | (Produto.tenant_id.is_(None)),
            )
        )
    ).scalar_one_or_none()
    if produto is None:
        raise HTTPException(404, "Produto não encontrado para este tenant.")

    assocs = (
        await db.execute(
            select(PondaxisProdutoGrupoCaptura, PondaxisGrupoCaptura)
            .join(PondaxisGrupoCaptura, PondaxisProdutoGrupoCaptura.grupo_id == PondaxisGrupoCaptura.id)
            .where(
                PondaxisProdutoGrupoCaptura.tenant_id == tenant_uuid,
                PondaxisProdutoGrupoCaptura.produto_id == produto_id,
            )
            .order_by(PondaxisProdutoGrupoCaptura.ordem.asc())
        )
    ).all()
    grupos_payload = [
        {"grupo_id": grupo.pondaxis_id or str(grupo.id), "ordem": assoc.ordem}
        for assoc, grupo in assocs
    ]
    unidade = (produto.unidade_medida or "KG").upper()
    if unidade in ("T", "TONELADA"):
        unidade = "TON"
    elif unidade in ("SACA", "SACAS"):
        unidade = "SC"
    elif unidade not in ("KG", "SC", "TON"):
        unidade = "KG"
    produto_payload = {
        "external_id": str(produto.id),
        "codigo": (produto.codigo_interno or produto.sku or str(produto.id)[:12]).upper(),
        "descricao": produto.nome,
        "unidade_padrao": unidade,
        "peso_unidade_kg": float(produto.qtd_conteudo)
        if produto.qtd_conteudo
        else 60.0 if unidade == "SC" else 1.0,
    }
    produto_ref = str(produto.id)
    client = await resolve_client(db, str(tenant_uuid))
    await client.import_catalog("produtos", [produto_payload])
    try:
        result = await client.put_product_capture_groups(produto_ref, grupos_payload)
    except TaraApiError as exc:
        if exc.status_code == 404:
            return {
                "synced": False,
                "pending_pondaxis": True,
                "message": "Endpoint /v1/catalogs/produtos/{ref}/capture-groups ainda não disponível no Pondaxis.",
            }
        raise
    return {"synced": True, "pending_pondaxis": False, "result": result}
