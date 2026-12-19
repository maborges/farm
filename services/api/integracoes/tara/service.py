"""Regras de persistência e resolução do conector Pondaxis."""

from __future__ import annotations

from sqlalchemy import desc, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.config import settings
from integracoes.models import (
    BalancaInboundEvent,
    IntegrationCredential,
    MarketplaceIntegracao,
    TenantIntegracao,
)
from integracoes.security import decrypt_integration_secret, encrypt_integration_secret

from .client import TaraApiError, TaraClient, to_paginated
from .schemas import CatalogKind, TaraConfigResponse, TaraConfigUpsert


class TaraNotConfigured(ValueError):
    """Indica ausência de configuração Pondaxis para o tenant."""


async def _provider(db: AsyncSession) -> MarketplaceIntegracao:
    result = await db.execute(select(MarketplaceIntegracao).where(MarketplaceIntegracao.slug == "tara"))
    provider = result.scalar_one_or_none()
    if provider:
        return provider
    provider = MarketplaceIntegracao(nome="Pondaxis", slug="tara", provider_type="WEIGHING", oficial=True, ativa=True)
    db.add(provider)
    await db.flush()
    return provider


async def _config(db: AsyncSession, tenant_id: str, provider_id: int) -> TenantIntegracao | None:
    result = await db.execute(select(TenantIntegracao).where(
        TenantIntegracao.tenant_id == tenant_id, TenantIntegracao.integracao_id == provider_id,
        TenantIntegracao.scope_type == "TENANT", TenantIntegracao.deleted_at.is_(None),
    ))
    return result.scalar_one_or_none()


async def save_config(db: AsyncSession, tenant_id: str, payload: TaraConfigUpsert) -> TaraConfigResponse:
    """Persiste configuração TARA e criptografa o segredo do API Client."""
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_id})
    provider = await _provider(db)
    config = await _config(db, tenant_id, provider.id)
    previous_values = config.configuracoes or {} if config else {}
    values = {
        "base_url": str(payload.base_url).rstrip("/"),
        "client_id": payload.client_id,
        "client_system": payload.client_system or previous_values.get("client_system"),
        "client_tenant_id": payload.client_tenant_id or previous_values.get("client_tenant_id"),
        "tara_client_id": previous_values.get("tara_client_id"),
    }
    if config is None:
        config = TenantIntegracao(tenant_id=tenant_id, integracao_id=provider.id, configuracoes=values, status="ativa", lifecycle_state="ACTIVE")
        db.add(config)
    else:
        config.configuracoes = values
        config.status, config.lifecycle_state = "ativa", "ACTIVE"
    if payload.client_secret:
        await _save_secret(db, tenant_id, provider.id, payload.client_secret, config)
    await db.commit()
    # `set_config(..., true)` é válido somente na transação anterior. Após o
    # commit, restabelecemos o contexto para que o refresh e a leitura da
    # credencial continuem protegidos pelas políticas RLS do tenant.
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_id})
    await db.refresh(config)
    return await config_response(db, config)


async def _save_secret(db: AsyncSession, tenant_id: str, provider_id: int, secret: str, config: TenantIntegracao) -> None:
    result = await db.execute(select(IntegrationCredential).where(
        IntegrationCredential.tenant_id == tenant_id, IntegrationCredential.provider_id == provider_id,
        IntegrationCredential.scope_type == "TENANT", IntegrationCredential.ativo.is_(True),
    ).order_by(desc(IntegrationCredential.version_number)))
    credential = result.scalars().first()
    if credential is None:
        credential = IntegrationCredential(tenant_id=tenant_id, provider_id=provider_id, scope_type="TENANT", version_number=1, segredo_criptografado=encrypt_integration_secret(secret))
        db.add(credential)
        await db.flush()
    else:
        credential.segredo_criptografado = encrypt_integration_secret(secret)
    config.credential_ref_id = credential.id


async def get_config(db: AsyncSession, tenant_id: str) -> TaraConfigResponse | None:
    """Retorna configuração mascarada do tenant."""
    provider = await _provider(db)
    config = await _config(db, tenant_id, provider.id)
    return await config_response(db, config) if config else None


async def config_response(db: AsyncSession, config: TenantIntegracao) -> TaraConfigResponse:
    """Converte configuração sem expor o segredo persistido."""
    secret = await _secret(db, config)
    values = config.configuracoes or {}
    return TaraConfigResponse(id=config.id, tenant_id=str(config.tenant_id), base_url=values.get("base_url", ""), client_id=values.get("client_id", ""), client_secret_configured=bool(secret), client_system=values.get("client_system"), client_tenant_id=values.get("client_tenant_id"), tara_client_id=values.get("tara_client_id"), status=config.lifecycle_state)


async def _secret(db: AsyncSession, config: TenantIntegracao) -> str:
    if not config.credential_ref_id:
        return ""
    credential = await db.get(IntegrationCredential, config.credential_ref_id)
    return decrypt_integration_secret(credential.segredo_criptografado if credential else None)


async def resolve_client(db: AsyncSession, tenant_id: str) -> TaraClient:
    """Resolve o cliente Pondaxis a partir da configuração persistida ou variáveis de ambiente."""
    provider = await _provider(db)
    config = await _config(db, tenant_id, provider.id)
    values = config.configuracoes or {} if config else {}
    secret = await _secret(db, config) if config else ""
    base_url = values.get("base_url") or settings.pondaxis_api_url or settings.tara_base_url
    client_id = values.get("client_id") or settings.pondaxis_client_id or settings.tara_client_id
    resolved_secret = secret or settings.pondaxis_client_secret or settings.tara_client_secret
    if not all((base_url, client_id, resolved_secret)):
        raise TaraNotConfigured("Integração Pondaxis não configurada para o tenant.")
    client = TaraClient(base_url, client_id, resolved_secret)
    # A chamada HTTP seguinte pode durar vários segundos. Não mantenha uma
    # conexão do pool do DeepFarms ocupada enquanto o Pondaxis responde.
    await db.rollback()
    return client


async def diagnose_connection(db: AsyncSession, tenant_id: str) -> dict[str, object]:
    """Valida a credencial e a associação do cliente sem expor segredos."""
    provider = await _provider(db)
    config = await _config(db, tenant_id, provider.id)
    if not config:
        return {
            "tara_reachable": False,
            "credentials_valid": False,
            "client_authorized": False,
            "client_registered": False,
            "status": "CONFIG_INCOMPLETE",
            "message": "A integração Pondaxis ainda não foi configurada. Salve a URL e as credenciais antes de testar.",
        }

    values = config.configuracoes or {}
    client_system = values.get("client_system")
    client_tenant_id = values.get("client_tenant_id")
    if not client_system or not client_tenant_id:
        return {
            "tara_reachable": False,
            "credentials_valid": bool(values.get("client_id")),
            "client_authorized": False,
            "client_registered": False,
            "status": "CLIENT_IDENTITY_INCOMPLETE",
            "message": "Informe o Sistema Cliente e o Identificador do Cliente Pondaxis antes de testar a conexão.",
        }

    try:
        client = await resolve_client(db, tenant_id)
        response = await client.register_client({
            "sistema_cliente": client_system,
            "tenant_cliente_id": client_tenant_id,
            "nome_exibicao": f"{client_system} ({client_tenant_id})",
        })
    except TaraNotConfigured:
        return {
            "tara_reachable": False,
            "credentials_valid": False,
            "client_authorized": False,
            "client_registered": False,
            "status": "CONFIG_INCOMPLETE",
            "message": "Configuração do Pondaxis incompleta. Certifique-se de preencher e salvar a URL base, Client ID e Client Secret.",
        }
    except TaraApiError as exc:
        status_map = {
            401: ("INVALID_CREDENTIALS", "Credenciais não autorizadas. Verifique se o Client ID e Client Secret estão corretos."),
            403: ("CLIENT_NOT_AUTHORIZED", "Acesso não autorizado. A credencial informada não tem permissão para este Cliente Pondaxis."),
            404: ("CLIENT_NOT_REGISTERED", "Cliente ainda não cadastrado na Plataforma Pondaxis."),
            409: ("CLIENT_CONFLICT", "O Cliente já existe com dados cadastrais conflitantes no Pondaxis."),
            422: ("CLIENT_DATA_INVALID", "O Pondaxis recusou os dados de identificação do cliente. Confira Sistema Cliente e Identificador do Cliente Pondaxis."),
        }
        status, message = status_map.get(
            exc.status_code,
            ("TARA_UNAVAILABLE", "Não foi possível estabelecer contato com a Plataforma Pondaxis. Verifique a URL informada e se o serviço está ligado."),
        )
        return {
            "tara_reachable": exc.status_code < 500,
            "credentials_valid": exc.status_code not in (401,),
            "client_authorized": exc.status_code not in (401, 403),
            "client_registered": False,
            "status": status,
            "message": message,
        }
    except Exception:
        return {
            "tara_reachable": False,
            "credentials_valid": False,
            "client_authorized": False,
            "client_registered": False,
            "status": "TARA_UNAVAILABLE",
            "message": "Não foi possível conectar ao servidor do Pondaxis. Verifique se a URL informada está correta e acessível na rede.",
        }

    tara_client_id = response.get("id") or response.get("client_id") if isinstance(response, dict) else None
    if tara_client_id:
        # ``resolve_client`` libera a transação antes da chamada HTTP. Como o
        # contexto de tenant é ``SET LOCAL``, o rollback também o remove. O
        # salvamento abaixo precisa reativá-lo para continuar protegido por
        # RLS.
        await db.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant, true)"),
            {"tenant": tenant_id},
        )
        config.configuracoes = {**values, "tara_client_id": str(tara_client_id)}
        await db.commit()
    return {
        "tara_reachable": True,
        "tenant_valid": True,
        "credentials_valid": True,
        "client_authorized": True,
        "client_registered": True,
        "status": "CONNECTED",
        "message": "Conexão e associação com a Plataforma Pondaxis validadas com sucesso!",
    }


async def sync_weighings(db: AsyncSession, tenant_id: str, limit: int = 100) -> list[dict]:
    """Recupera todas as páginas e salva o cursor apenas após cada sucesso."""
    provider = await _provider(db)
    config = await _config(db, tenant_id, provider.id)
    config_values = dict(config.configuracoes or {}) if config else {}
    client = await resolve_client(db, tenant_id)
    cursor = config_values.get("weighings_next_cursor") if config else None
    items: list[dict] = []
    while True:
        page = to_paginated(await client.list_weighings(limit, cursor))
        items.extend(page.get("items", []))
        next_cursor = page.get("next_cursor")
        # Cada commit encerra a transação local e o próximo ciclo precisa
        # reativar o tenant antes de atualizar o cursor sob RLS.
        await db.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant, true)"),
            {"tenant": tenant_id},
        )
        if config is not None:
            config.configuracoes = {**config_values, "weighings_next_cursor": next_cursor}
            config_values = dict(config.configuracoes)
            await db.commit()
        if next_cursor is None:
            return items
        cursor = next_cursor


def _digits_only(value: str | None) -> str:
    return "".join(ch for ch in (value or "") if ch.isdigit())


def _map_unit(unidade: str | None) -> str:
    upper = (unidade or "KG").upper()
    if upper in ("KG", "SC", "TON"):
        return upper
    if upper in ("T", "TONELADA"):
        return "TON"
    if upper in ("SACA", "SACAS"):
        return "SC"
    return "KG"


async def _collect_catalog_items(db: AsyncSession, tenant_id: str, kind: CatalogKind) -> list[dict]:
    """Coleta cadastros nativos do DeepFarms e mapeia para o contrato Pondaxis."""
    if kind == "produtos":
        from core.cadastros.produtos.models import Produto
        rows = (
            await db.execute(
                select(Produto).where(
                    Produto.ativo.is_(True),
                    Produto.tenant_id == tenant_id,
                    Produto.passa_pela_balanca.is_(True),
                )
            )
        ).scalars().all()
        return [
            {
                "external_id": str(r.id),
                "codigo": (r.codigo_interno or r.sku or str(r.id)[:12]).upper(),
                "descricao": r.nome,
                "unidade_padrao": _map_unit(r.unidade_medida),
                "peso_unidade_kg": float(r.qtd_conteudo) if r.qtd_conteudo else 60.0 if _map_unit(r.unidade_medida) == "SC" else 1.0,
            }
            for r in rows
        ]
    if kind == "sacarias":
        from core.cadastros.produtos.models import Produto
        rows = (await db.execute(select(Produto).where(Produto.ativo.is_(True), Produto.tipo == "EMBALAGEM", Produto.tenant_id == tenant_id))).scalars().all()
        return [
            {
                "external_id": str(r.id),
                "codigo": (r.codigo_interno or r.sku or str(r.id)[:12]).upper(),
                "descricao": r.nome,
                "tara_kg": float(r.qtd_conteudo) if r.qtd_conteudo else 1.0,
                "movimento": "AMBOS",
            }
            for r in rows
        ]
    if kind in ("participantes", "motoristas"):
        from core.cadastros.pessoas.models import Pessoa, PessoaDocumento
        pessoas = (await db.execute(select(Pessoa).where(Pessoa.tenant_id == tenant_id, Pessoa.ativo.is_(True)))).scalars().all()
        docs = (await db.execute(select(PessoaDocumento).where(PessoaDocumento.pessoa_id.in_([p.id for p in pessoas])))).scalars().all() if pessoas else []
        doc_by_pessoa: dict[str, str] = {}
        for d in docs:
            if d.tipo in ("CPF", "CNPJ") and str(d.pessoa_id) not in doc_by_pessoa:
                doc_by_pessoa[str(d.pessoa_id)] = _digits_only(d.numero)
        items = []
        for p in pessoas:
            doc = doc_by_pessoa.get(str(p.id), "")
            if not doc:
                continue
            tags = [str(t).upper() for t in (p.tags or [])]
            if kind == "motoristas":
                if "MOTORISTA" in tags or p.tipo == "PF":
                    items.append({"external_id": str(p.id), "documento": doc, "nome": p.nome_exibicao})
            else:
                tipo = "CLIENTE" if "CLIENTE" in tags else "FORNECEDOR" if "FORNECEDOR" in tags else "FILIAL" if "FILIAL" in tags else "AMBOS"
                items.append({"external_id": str(p.id), "documento": doc, "nome": p.nome_exibicao, "tipo": tipo, "cidade_uf": ""})
        return items
    if kind == "veiculos":
        from core.cadastros.equipamentos.models import Equipamento
        rows = (await db.execute(select(Equipamento).where(Equipamento.tenant_id == tenant_id, Equipamento.placa.is_not(None)))).scalars().all()
        return [
            {
                "external_id": str(r.id),
                "placa": (r.placa or "").replace("-", "").upper(),
                "tipo": r.tipo or "CAMINHAO",
                "tara_referencia_kg": float((r.dados_extras or {}).get("tara_referencia_kg", 0)) or None,
            }
            for r in rows if r.placa
        ]
    if kind == "lotes":
        from pecuaria.animal.models import LoteAnimal
        from pecuaria.models.piquete import Piquete
        lotes = (await db.execute(select(LoteAnimal).where(LoteAnimal.tenant_id == tenant_id, LoteAnimal.ativo.is_(True)))).scalars().all()
        piquetes = (await db.execute(select(Piquete).where(Piquete.tenant_id == tenant_id, Piquete.ativo.is_(True)))).scalars().all()
        items = [{"external_id": f"lote:{l.id}", "codigo": l.identificacao[:40], "descricao": l.identificacao} for l in lotes]
        items.extend({"external_id": f"piquete:{p.id}", "codigo": p.nome[:40], "descricao": p.nome} for p in piquetes)
        return items
    if kind == "categorias":
        from pecuaria.animal.models import CategoriaAnimal
        return [
            {
                "external_id": f"cat:{cat.value}",
                "codigo": cat.value,
                "descricao": cat.value.replace("_", " ").title(),
                "sexo": "F" if any(k in cat.value for k in ("VACA", "NOVILHA", "BEZERRA", "MATRIZ")) else "M" if any(k in cat.value for k in ("BOI", "TOURO", "GARROTE", "BEZERRO")) else "AMBOS",
            }
            for cat in CategoriaAnimal
        ]
    if kind == "campos-captura":
        from integracoes.models import PondaxisCampoCaptura
        from .configuracao_pesagem_service import normalizar_momentos
        rows = (
            await db.execute(
                select(PondaxisCampoCaptura)
                .where(PondaxisCampoCaptura.tenant_id == tenant_id)
                .order_by(PondaxisCampoCaptura.chave.asc())
            )
        ).scalars().all()
        return [
            {
                "external_id": str(r.id),
                "chave": r.chave,
                "rotulo": r.rotulo,
                "tipo": r.tipo,
                "opcoes": r.opcoes if r.tipo == "SELECAO" else None,
                "unidade": r.unidade,
                "valor_padrao": r.valor_padrao,
                "obrigatorio_padrao": bool(r.obrigatorio_padrao),
                "momentos_padrao": normalizar_momentos(list(r.momentos_padrao or [])),
                "direcoes_padrao": list(r.direcoes_padrao or []),
                "status": r.status,
            }
            for r in rows
        ]
    return []


async def sync_deepfarms_catalog(db: AsyncSession, tenant_id: str, kind: CatalogKind) -> dict[str, object]:
    """Coleta cadastros do DeepFarms e envia em lote para /v1/catalogs/{kind}/import."""
    if kind == "campos-captura":
        from .campos_captura_service import sync_all_campos_captura
        return await sync_all_campos_captura(db, tenant_id)
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_id})
    items = await _collect_catalog_items(db, tenant_id, kind)
    if not items:
        return {"kind": kind, "sent": 0, "result": {"imported": 0}}
    client = await resolve_client(db, tenant_id)
    result = await client.import_catalog(kind, items)
    return {"kind": kind, "sent": len(items), "result": result}


async def list_inbound_events(db: AsyncSession, tenant_id: str, event_type: str | None = None, limit: int = 100) -> list[dict[str, object]]:
    """Lista eventos e alertas recebidos via Webhook persistidos no DeepFarms."""
    await db.execute(text("SELECT set_config('app.current_tenant_id', :tenant, true)"), {"tenant": tenant_id})
    stmt = select(BalancaInboundEvent).where(BalancaInboundEvent.tenant_id == tenant_id)
    if event_type:
        stmt = stmt.where(BalancaInboundEvent.event_type == event_type)
    stmt = stmt.order_by(desc(BalancaInboundEvent.received_at)).limit(limit)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "event_id": str(r.event_id),
            "account_id": str(r.account_id),
            "event_type": r.event_type,
            "idempotency_key": r.idempotency_key,
            "payload": r.payload,
            "received_at": r.received_at.isoformat() if r.received_at else None,
            "processed_at": r.processed_at.isoformat() if r.processed_at else None,
        }
        for r in rows
    ]
