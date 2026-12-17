from core.dependencies import require_tenant_permission
from fastapi import APIRouter, Body, Depends, HTTPException, status, Response, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, text, update
from typing import List, Literal, Optional
import uuid
from datetime import datetime, date, timezone
from loguru import logger

from core.dependencies import get_session, get_current_tenant, get_current_user_claims, require_module
from core.exceptions import BusinessRuleError, TenantViolationError, EntityNotFoundError
from core.models.tenant import Tenant
from operacional.models.compras import (
    PedidoCompra, ItemPedidoCompra, CotacaoFornecedor,
    RecebimentoParcial, ItemRecebimento, DevolucaoFornecedor, ItemDevolucao,
    SolicitacaoCompra, CotacaoCompra
)
from operacional.schemas.compras import (
    RecebimentoCreate, RecebimentoResponse, EstornoRecebimentoRequest,
    RecusaEntregaRequest, EncerrarSaldoRequest, FechamentoFiscalRequest,
    PrevisaoEntregaUpdate, RecebimentoEventoResponse, ExpedicaoPedidoResponse,
    DevolucaoCreate, DevolucaoRegistrarNfRequest, DevolucaoStatusUpdate, DevolucaoResponse,
    SolicitacaoCompraCreate, SolicitacaoCompraResponse, SolicitacaoCompraStatusUpdate,
    SolicitacaoItemCreate,
    SolicitacaoItemUpdate,
    CotacaoSolicitacaoCreate, CotacaoSolicitacaoResponse, CotacaoItemUpdate, CotacaoUpdate,
    AlocacaoRequest,
    PedidoCompraResponse, PedidoCompraStatusUpdate, CondicoesPagamentoUpdate, AdiantamentoUpdate,
    PrecoHistoricoResponse, MelhorFornecedorResponse, PrecoIdealResponse,
    FornecedorConsistenciaResponse, EconomiaAnalyticsResponse,
    EconomiaSerieTemporalResponse, EconomiaCategoriaResponse,
    EconomiaUsuarioResponse, EconomiaFornecedorResponse
)
from core.cadastros.models import ProdutoCatalogo as Produto
from operacional.services.estoque_service import EstoqueService
from operacional.services.estoque_ledger import registrar_ledger_estoque
from operacional.services.fornecedores_service import salvar_fornecedor_legado
from operacional.schemas.estoque import EntradaEstoqueRequest, LoteCreate
from operacional.models.estoque import LoteEstoque, SaldoEstoque
from pydantic import BaseModel, Field
from operacional.services.compras_service import ComprasService
from operacional.services.compras_recebimento_service import ComprasRecebimentoService

router = APIRouter(prefix="/compras", tags=["Operacional — Compras"], dependencies=[Depends(require_module("O3_COMPRAS"))])

# --- SCHEMAS ---
class FornecedorCreate(BaseModel):
    nome_fantasia: str
    cnpj_cpf: Optional[str] = None
    email: Optional[str] = None
    telefone: Optional[str] = None
    condicoes_pagamento: Optional[str] = None
    prazo_entrega_dias: Optional[int] = None
    avaliacao: Optional[float] = None

class FornecedorResponse(BaseModel):
    id: uuid.UUID
    pessoa_id: uuid.UUID
    nome_fantasia: str
    cnpj_cpf: Optional[str]
    email: Optional[str]
    telefone: Optional[str]
    condicoes_pagamento: Optional[str]
    prazo_entrega_dias: Optional[int]
    avaliacao: Optional[float]
    class Config: from_attributes = True

# --- ENDPOINTS ---

@router.get("/fornecedores", response_model=List[FornecedorResponse])
async def list_fornecedores(
    q: Optional[str] = None,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    resultado = await svc.listar_fornecedores(q)
    await session.commit()
    return resultado


@router.post("/fornecedores", response_model=FornecedorResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def create_fornecedor(
    data: FornecedorCreate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    forn, _created = await salvar_fornecedor_legado(
        session,
        tenant.id,
        **data.model_dump(),
    )
    await session.commit()
    svc = ComprasService(session, tenant.id)
    return await svc._montar_fornecedor_response(forn)


@router.get("/fornecedores/consistencia", response_model=List[FornecedorConsistenciaResponse])
async def get_consistencia_fornecedores(
    item_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna a análise de consistência de preços por fornecedor para um item."""
    svc = ComprasService(session, tenant.id)
    return await svc.obter_consistencia_fornecedores(item_id)


@router.get("/fornecedores/{fornecedor_id}", response_model=FornecedorResponse)
async def get_fornecedor(
    fornecedor_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    forn = await svc.obter_fornecedor(fornecedor_id)
    if not forn:
        raise HTTPException(status_code=404, detail="Fornecedor não encontrado")
    return forn


@router.put("/fornecedores/{fornecedor_id}", response_model=FornecedorResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def update_fornecedor(
    fornecedor_id: uuid.UUID,
    data: FornecedorCreate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    forn = await svc.obter_fornecedor_orm(fornecedor_id)
    if not forn:
        raise HTTPException(status_code=404, detail="Fornecedor não encontrado")

    forn, _created = await salvar_fornecedor_legado(
        session,
        tenant.id,
        fornecedor=forn,
        **data.model_dump(),
    )

    session.add(forn)
    await session.commit()
    return await svc._montar_fornecedor_response(forn)


@router.get("/pedidos", response_model=List[PedidoCompraResponse])
async def list_pedidos(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    return await svc.listar_pedidos(skip=skip, limit=limit)


@router.get("/pedidos/{pedido_id}", response_model=PedidoCompraResponse)
async def get_pedido(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    stmt = select(PedidoCompra).where(PedidoCompra.id == pedido_id, PedidoCompra.tenant_id == tenant.id)
    ped = (await session.execute(stmt)).scalar_one_or_none()
    if not ped:
        raise HTTPException(status_code=404, detail="Pedido não encontrado")

    svc = ComprasService(session, tenant.id)
    return await svc._enriquecer_pedido(ped)


@router.patch("/pedidos/{pedido_id}/status", response_model=PedidoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def update_pedido_status(
    pedido_id: uuid.UUID,
    data: PedidoCompraStatusUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    pedido = await svc.atualizar_status_pedido(pedido_id, data.status)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado")

    await session.commit()
    await session.refresh(pedido)
    return await svc._enriquecer_pedido(pedido)


@router.post("/pedidos/{pedido_id}/enviar", response_model=PedidoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def enviar_pedido_fornecedor(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    pedido = await svc.enviar_pedido_fornecedor(pedido_id)
    await session.commit()
    return await svc._enriquecer_pedido(pedido)


@router.patch("/pedidos/{pedido_id}/condicoes-pagamento", response_model=PedidoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def update_condicoes_pagamento(
    pedido_id: uuid.UUID,
    data: CondicoesPagamentoUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    pedido = await svc.atualizar_condicoes_pagamento(pedido_id, data.condicoes_pagamento)
    await session.commit()
    await session.refresh(pedido)
    return pedido


@router.patch("/pedidos/{pedido_id}/adiantamento", response_model=PedidoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def update_adiantamento(
    pedido_id: uuid.UUID,
    data: AdiantamentoUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    pedido = await svc.atualizar_adiantamento(pedido_id, data.valor_adiantamento)
    await session.commit()
    await session.refresh(pedido)
    return pedido


@router.get("/pedidos/{pedido_id}/pdf")
async def get_pedido_pdf(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Gera e retorna o PDF operacional do pedido de compra."""
    svc = ComprasService(session, tenant.id)
    pdf_content = await svc.gerar_pdf_pedido(pedido_id)

    if not pdf_content:
        raise HTTPException(status_code=404, detail="Pedido não encontrado.")

    pedido = await session.get(PedidoCompra, pedido_id)
    nome_arquivo = pedido.numero if pedido and pedido.numero else str(pedido_id)

    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename={nome_arquivo}.pdf"
        }
    )


class SolicitarPesagemItemFracaoInput(BaseModel):
    item_id: uuid.UUID
    subject_type: Literal["VEICULO", "PRODUTO", "VOLUME", "ANIMAL"] | None = None
    tipo_pesagem: Literal[
        "DUPLA", "MULTIPLA", "UNICA", "DUPLA_ENTRADA_DESCARGA", "DUPLA_SAIDA_CARREGAMENTO"
    ] | None = None
    estacao_id: str | None = None
    peso_previsto_kg: float | None = None
    fracionado: bool = False
    placa: str | None = None
    motorista_documento: str | None = None
    observacoes: str | None = None
    data_agendada: datetime | None = None
    salvar_como_padrao: bool = False


class SolicitarPesagemPedidoRequest(BaseModel):
    tipo_pesagem: Literal[
        "DUPLA", "MULTIPLA", "UNICA", "DUPLA_ENTRADA_DESCARGA", "DUPLA_SAIDA_CARREGAMENTO"
    ] | None = None
    natureza_operacao: Literal["RECEBIMENTO", "EXPEDICAO", "TRANSFERENCIA", "DEVOLUCAO", "OUTRA"] | None = None
    estacao_id: str | None = None
    peso_previsto_kg: float | None = None
    fracionado: bool = False
    placa: str | None = None
    motorista_documento: str | None = None
    observacoes: str | None = None
    data_previsao_entrega: datetime | None = None
    itens: list[SolicitarPesagemItemFracaoInput] | None = None


class SolicitarPesagemItemRequest(BaseModel):
    subject_type: Literal["VEICULO", "PRODUTO", "VOLUME", "ANIMAL"] | None = None
    tipo_pesagem: Literal[
        "UNICA", "DUPLA", "MULTIPLA", "DUPLA_ENTRADA_DESCARGA", "DUPLA_SAIDA_CARREGAMENTO"
    ] | None = None
    estacao_id: str | None = None
    peso_previsto_kg: float | None = None
    fracionado: bool = False
    sacaria_codigo: str | None = None
    observacoes: str | None = None
    data_previsao_entrega: datetime | None = None


class ItemRequerPesagemUpdate(BaseModel):
    requer_pesagem: bool


def _produto_contexto_atual(produto, quantidade: float, unidade: str) -> dict:
    from integracoes.tara.product_context import product_reference

    return {
        "produto_nome": produto.nome,
        **product_reference(produto.id, produto.codigo_interno or produto.sku, produto.descricao or produto.nome),
        "quantidade": float(quantidade),
        "unidade": unidade,
    }


@router.get("/pedidos/{pedido_id}/preparar-pesagem",
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def preparar_pesagem_pedido(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Retorna os itens do pedido com saldo pendente e configuração padrão de pesagem para o modal."""
    from core.cadastros.produtos.models import Produto
    from integracoes.tara.configuracao_pesagem_service import resolver_configuracao_pesagem
    from operacional.services.compras_recebimento_service import converter_quantidade_para_kg

    tenant_uuid = tenant.id
    tenant_id = str(tenant_uuid)
    pedido = await session.get(PedidoCompra, pedido_id)
    if not pedido or pedido.tenant_id != tenant_uuid:
        raise HTTPException(status_code=404, detail="Pedido de compra não encontrado")

    itens_rows = (
        await session.execute(
            select(ItemPedidoCompra, Produto)
            .join(Produto, ItemPedidoCompra.produto_id == Produto.id)
            .where(ItemPedidoCompra.pedido_id == pedido_id)
        )
    ).all()

    rec_svc = ComprasRecebimentoService(session, tenant_uuid)
    itens_resp = []
    for item, prod in itens_rows:
        cfg = await resolver_configuracao_pesagem(session, tenant_id, "PRODUTO", prod.id, "ENTRADA")
        saldo_un = max(0.0, float(item.quantidade_solicitada or 0.0) - float(item.quantidade_recebida or 0.0))
        saldo_kg = converter_quantidade_para_kg(saldo_un, item.unidade, getattr(prod, "qtd_conteudo", None))
        peso_pesado = float(item.peso_liquido_kg or 0.0)
        abertas = await rec_svc.listar_ordens_pesagem_abertas(pedido_id, item_pedido_id=item.id)
        saldo_atendido = saldo_kg is not None and saldo_kg > 0 and peso_pesado >= saldo_kg
        passa = bool(cfg["passa_pela_balanca"] or getattr(prod, "passa_pela_balanca", False))
        prazo_item = getattr(item, "prazo_entrega_dias", None)
        prazo_efetivo = prazo_item if prazo_item is not None else getattr(pedido, "prazo_entrega_dias", None)
        data_pesagem_sugerida = None
        if prazo_efetivo is not None:
            from datetime import timedelta

            base_dt = getattr(pedido, "data_envio", None) or getattr(pedido, "created_at", None) or datetime.now(timezone.utc)
            data_pesagem_sugerida = (base_dt + timedelta(days=int(prazo_efetivo))).isoformat()
        elif getattr(pedido, "data_previsao_entrega", None) is not None:
            data_pesagem_sugerida = pedido.data_previsao_entrega.isoformat()
        itens_resp.append(
            {
                "item_id": str(item.id),
                "produto_id": str(prod.id),
                "produto_nome": prod.nome,
                "unidade": item.unidade,
                "quantidade_solicitada": float(item.quantidade_solicitada or 0.0),
                "quantidade_recebida": float(item.quantidade_recebida or 0.0),
                "saldo_pendente_unidade": saldo_un,
                "saldo_pendente_kg": saldo_kg,
                "peso_pesado_kg": peso_pesado,
                "ordens_abertas": len(abertas),
                "saldo_atendido": saldo_atendido,
                "passa_pela_balanca": passa,
                "subject_type_padrao": cfg["subject_type"],
                "tipo_pesagem_padrao": cfg["tipo_pesagem"],
                "configurado_para_direcao": cfg["configurado_para_direcao"],
                "pre_selecionado": passa and not saldo_atendido and item.status_item not in {"COMPLETO", "CANCELADO"},
                "prazo_entrega_dias": prazo_efetivo,
                "data_pesagem_sugerida": data_pesagem_sugerida,
            }
        )
    return {"pedido_id": str(pedido_id), "pedido_numero": pedido.numero, "itens": itens_resp}


@router.post("/pedidos/{pedido_id}/solicitar-pesagem-balanca", status_code=201,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def solicitar_pesagem_balanca(
    pedido_id: uuid.UUID,
    dados: SolicitarPesagemPedidoRequest | None = Body(default=None),
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Gera 1 ordem de pesagem no Pondaxis para cada item/fração confirmado do pedido."""
    from core.cadastros.produtos.models import Produto
    from integracoes.tara.client import TaraApiError
    from integracoes.tara.configuracao_pesagem_service import (
        put_configuracao_pesagem,
        resolver_configuracao_pesagem,
    )
    from integracoes.tara.grupos_captura_service import resolver_campos_captura_para_produtos
    from integracoes.tara.router import tara_http_exception
    from integracoes.tara.schemas import ConfiguracaoPesagemPut, TaraOrderCreate
    from integracoes.tara.service import TaraNotConfigured, resolve_client

    tenant_uuid = tenant.id
    tenant_id = str(tenant_uuid)
    pedido = await session.get(PedidoCompra, pedido_id)
    if not pedido or pedido.tenant_id != tenant_uuid:
        raise HTTPException(status_code=404, detail="Pedido de compra não encontrado")
    if pedido.status in {"RECEBIDO", "CANCELADO", "RECUSADO_FORNECEDOR"}:
        raise HTTPException(
            status_code=400,
            detail=f"Não é possível solicitar pesagem para pedido com status {pedido.status}.",
        )
    # resolve_client encerra a transação antes da chamada HTTP e o rollback
    # expira os objetos ORM carregados nesta sessão. Preserve os dados usados
    # abaixo em objetos simples antes de resolver o cliente.
    from types import SimpleNamespace

    pedido = SimpleNamespace(
        id=pedido.id,
        tenant_id=pedido.tenant_id,
        numero=pedido.numero,
        fornecedor_nome=pedido.fornecedor_nome,
        status=pedido.status,
        peso_liquido_kg=pedido.peso_liquido_kg,
        data_previsao_entrega=pedido.data_previsao_entrega,
    )
    req = dados or SolicitarPesagemPedidoRequest()

    itens_rows_orm = (
        await session.execute(
            select(ItemPedidoCompra, Produto)
            .join(Produto, ItemPedidoCompra.produto_id == Produto.id)
            .where(ItemPedidoCompra.pedido_id == pedido_id)
        )
    ).all()
    itens_rows = [
        (
            SimpleNamespace(
                id=item.id,
                produto_id=item.produto_id,
                quantidade_solicitada=item.quantidade_solicitada,
                quantidade_recebida=item.quantidade_recebida,
                peso_liquido_kg=item.peso_liquido_kg,
                unidade=item.unidade,
            ),
            SimpleNamespace(
                id=prod.id,
                nome=prod.nome,
                descricao=prod.descricao,
                codigo_interno=prod.codigo_interno,
                sku=prod.sku,
                passa_pela_balanca=prod.passa_pela_balanca,
            ),
        )
        for item, prod in itens_rows_orm
    ]
    itens_by_id = {item.id: (item, prod) for item, prod in itens_rows}

    solicitacoes: list[SolicitarPesagemItemFracaoInput] = []
    if req.itens:
        solicitacoes = req.itens
    else:
        elegiveis = [(item, prod) for item, prod in itens_rows if getattr(prod, "passa_pela_balanca", False)]
        if not elegiveis:
            elegiveis = list(itens_rows)
        for item, _ in elegiveis:
            solicitacoes.append(
                SolicitarPesagemItemFracaoInput(
                    item_id=item.id,
                    tipo_pesagem=req.tipo_pesagem,
                    estacao_id=req.estacao_id,
                    peso_previsto_kg=req.peso_previsto_kg,
                    fracionado=req.fracionado,
                    placa=req.placa,
                    motorista_documento=req.motorista_documento,
                    observacoes=req.observacoes,
                )
            )

    if not solicitacoes:
        raise HTTPException(status_code=400, detail="Nenhum item selecionado para pesagem.")

    # Se houver 2+ frações para o mesmo item no lote, todas são consideradas fracionadas.
    contagem_por_item: dict[uuid.UUID, int] = {}
    for sol in solicitacoes:
        if sol.item_id not in itens_by_id:
            raise HTTPException(status_code=404, detail=f"Item {sol.item_id} não pertence ao pedido.")
        contagem_por_item[sol.item_id] = contagem_por_item.get(sol.item_id, 0) + 1

    rec_svc = ComprasRecebimentoService(session, tenant_uuid)
    ordens_criadas: list[dict] = []

    try:
        client = await resolve_client(session, tenant_id)
        await session.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": tenant_id},
        )
        if req.data_previsao_entrega is not None:
            pedido.data_previsao_entrega = req.data_previsao_entrega
            await session.execute(
                update(PedidoCompra)
                .where(PedidoCompra.id == pedido_id, PedidoCompra.tenant_id == tenant_uuid)
                .values(data_previsao_entrega=req.data_previsao_entrega)
            )
        previsao_entrega = req.data_previsao_entrega or pedido.data_previsao_entrega

        eventos_pesagem = await rec_svc.listar_eventos_pedido(pedido_id)
        sessoes_por_item: dict[uuid.UUID, int] = {}
        for ev in eventos_pesagem:
            if ev.tipo_evento == "PESAGEM_SOLICITADA" and ev.item_pedido_id and (ev.metadata_json or {}).get("ordem_pesagem_id"):
                sessoes_por_item[ev.item_pedido_id] = sessoes_por_item.get(ev.item_pedido_id, 0) + 1

        for sol in solicitacoes:
            item, prod = itens_by_id[sol.item_id]
            fracionado_efetivo = bool(sol.fracionado or contagem_por_item[sol.item_id] > 1)
            try:
                await rec_svc.validar_nova_solicitacao_pesagem(
                    pedido,
                    item_pedido_id=item.id,
                    placa=sol.placa,
                    fracionado=fracionado_efetivo,
                    peso_previsto_kg=sol.peso_previsto_kg,
                    reconciliar_pondaxis=False,
                )
            except BusinessRuleError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc

            cfg = await resolver_configuracao_pesagem(session, tenant_id, "PRODUTO", prod.id, "ENTRADA")
            subject_type = sol.subject_type or cfg["subject_type"]
            tipo_pesagem = sol.tipo_pesagem or cfg["tipo_pesagem"]
            natureza = req.natureza_operacao or ("RECEBIMENTO" if tipo_pesagem == "MULTIPLA" else None)
            campos_captura = await resolver_campos_captura_para_produtos(
                session, tenant_id, [prod.id], direcao="ENTRADA", tipo_pesagem=tipo_pesagem
            )

            sessoes_por_item[item.id] = sessoes_por_item.get(item.id, 0) + 1
            sessao = f"s{sessoes_por_item[item.id]}"
            referencia_externa = f"operacional:compra_item:{item.id}:{sessao}"
            correlacao = f"compra-item-pesagem:{item.id}:{sessao}"
            item_ctx = _produto_contexto_atual(prod, item.quantidade_solicitada, item.unidade)

            data_item = sol.data_agendada or previsao_entrega
            ordem = await client.create_order(
                TaraOrderCreate(
                    client_system="deepfarms",
                    client_tenant_id=tenant_id,
                    external_reference=referencia_externa,
                    correlation_id=correlacao,
                    subject_type=subject_type,
                    estacao_id=sol.estacao_id or req.estacao_id,
                    tipo_pesagem=tipo_pesagem,
                    natureza_operacao=natureza,
                    modalidade="MULTIPLA" if tipo_pesagem == "MULTIPLA" else None,
                    data_agendada=data_item.isoformat() if data_item else None,
                    contexto={
                        "descricao": f"Pedido {pedido.numero or 'de Compra'} · {prod.nome} · {pedido.fornecedor_nome}",
                        "tipo_balanca": "RODOVIARIA" if subject_type == "VEICULO" else "ESTOQUE",
                        "pedido_numero": pedido.numero,
                        "fornecedor_nome": pedido.fornecedor_nome,
                        **item_ctx,
                        "quantidade_solicitada": float(item.quantidade_solicitada),
                        **({"peso_previsto_kg": sol.peso_previsto_kg} if sol.peso_previsto_kg is not None else {}),
                        **({"fracionado": True} if fracionado_efetivo else {}),
                        **({"placa": sol.placa} if sol.placa else {}),
                        **({"motorista_documento": sol.motorista_documento} if sol.motorista_documento else {}),
                        **({"observacoes": sol.observacoes} if sol.observacoes else {}),
                        **({"data_previsao_entrega": data_item.isoformat()} if data_item else {}),
                        **({"campos_captura": campos_captura} if campos_captura else {}),
                    },
                ).model_dump(mode="json", exclude_none=True),
            )
            await rec_svc.registrar_evento(
                pedido_id=pedido_id,
                item_pedido_id=item.id,
                tipo_evento="PESAGEM_SOLICITADA",
                motivo=f"ORDEM:{ordem['id']}",
                metadata_json={
                    "ordem_pesagem_id": str(ordem["id"]),
                    "tipo_pesagem": tipo_pesagem,
                    "subject_type": subject_type,
                    "placa": sol.placa.strip().upper() if sol.placa else None,
                    "fracionado": fracionado_efetivo,
                    "peso_previsto_kg": sol.peso_previsto_kg,
                },
            )
            if sol.salvar_como_padrao:
                await put_configuracao_pesagem(
                    session,
                    tenant_id,
                    "PRODUTO",
                    prod.id,
                    ConfiguracaoPesagemPut(
                        passa_pela_balanca=True,
                        subject_type_padrao=subject_type,
                        tipo_pesagem_entrada=tipo_pesagem,
                    ),
                )
            ordens_criadas.append(
                {
                    "ordem_pesagem_id": ordem["id"],
                    "status": ordem["status"],
                    "item_id": str(item.id),
                }
            )
    except (TaraApiError, TaraNotConfigured) as exc:
        raise tara_http_exception(exc) from exc

    await session.commit()
    return {
        "ordens": ordens_criadas,
        "ordem_pesagem_id": ordens_criadas[0]["ordem_pesagem_id"],
        "status": ordens_criadas[0]["status"],
    }


@router.post("/pedidos/{pedido_id}/itens/{item_id}/solicitar-pesagem-balanca", status_code=201,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def solicitar_pesagem_item_balanca(
    pedido_id: uuid.UUID,
    item_id: uuid.UUID,
    dados: SolicitarPesagemItemRequest | None = Body(default=None),
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Solicita pesagem de estoque (plataforma/bancada) para um item específico do pedido."""
    from core.cadastros.produtos.models import Produto
    from integracoes.tara.client import TaraApiError
    from integracoes.tara.router import tara_http_exception
    from integracoes.tara.schemas import TaraOrderCreate
    from integracoes.tara.service import TaraNotConfigured, resolve_client
    from integracoes.tara.product_context import product_reference
    from operacional.models.estoque import Deposito

    tenant_uuid = tenant.id
    tenant_id = str(tenant_uuid)
    row = (
        await session.execute(
            select(ItemPedidoCompra, PedidoCompra, Produto, Deposito)
            .join(PedidoCompra, ItemPedidoCompra.pedido_id == PedidoCompra.id)
            .join(Produto, ItemPedidoCompra.produto_id == Produto.id)
            .outerjoin(Deposito, ItemPedidoCompra.deposito_id == Deposito.id)
            .where(
                ItemPedidoCompra.id == item_id,
                ItemPedidoCompra.pedido_id == pedido_id,
                PedidoCompra.tenant_id == tenant_uuid,
            )
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Item do pedido não encontrado")

    item, pedido, produto, deposito = row
    if pedido.status in {"RECEBIDO", "CANCELADO", "RECUSADO_FORNECEDOR"} or item.status_item in {
        "COMPLETO",
        "ENCERRADO",
        "CANCELADO",
    }:
        raise HTTPException(
            status_code=400,
            detail="Não é possível solicitar pesagem para item/pedido já concluído ou cancelado.",
        )
    req = dados or SolicitarPesagemItemRequest()
    try:
        await ComprasRecebimentoService(session, tenant_uuid).validar_nova_solicitacao_pesagem(
            pedido,
            item_pedido_id=item_id,
            fracionado=req.fracionado,
            peso_previsto_kg=req.peso_previsto_kg,
        )
    except BusinessRuleError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    contexto = {
        "descricao": f"Pedido {pedido.numero or 'de Compra'} · {produto.nome} · {pedido.fornecedor_nome}",
        "tipo_balanca": "ESTOQUE",
        "modo_pesagem": "PRODUTO_ESTOQUE",
        "pedido_numero": pedido.numero,
        "fornecedor_nome": pedido.fornecedor_nome,
        "produto_nome": produto.nome,
        **product_reference(produto.id, produto.codigo_interno or produto.sku, produto.descricao or produto.nome),
        "deposito_nome": deposito.nome if deposito else None,
        "unidade": item.unidade,
        "quantidade_solicitada": item.quantidade_solicitada,
        **({"peso_previsto_kg": req.peso_previsto_kg} if req.peso_previsto_kg is not None else {}),
        **({"fracionado": True} if req.fracionado else {}),
        **({"sacaria_codigo": req.sacaria_codigo} if req.sacaria_codigo else {}),
        **({"observacoes": req.observacoes} if req.observacoes else {}),
    }

    from integracoes.tara.configuracao_pesagem_service import resolver_configuracao_pesagem
    from integracoes.tara.grupos_captura_service import resolver_campos_captura_para_produtos

    cfg = await resolver_configuracao_pesagem(session, tenant_id, "PRODUTO", item.produto_id, "ENTRADA")
    tipo_pesagem = req.tipo_pesagem or cfg["tipo_pesagem"]
    subject_type = req.subject_type or cfg["subject_type"]
    campos_captura = await resolver_campos_captura_para_produtos(
        session,
        tenant_id,
        [item.produto_id] if getattr(item, "produto_id", None) else [],
        direcao="ENTRADA",
        tipo_pesagem=tipo_pesagem,
    )

    try:
        client = await resolve_client(session, tenant_id)
        await session.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": tenant_id},
        )
        pedido = (
            await session.execute(
                select(PedidoCompra)
                .where(PedidoCompra.id == pedido_id, PedidoCompra.tenant_id == tenant_uuid)
                .with_for_update()
            )
        ).scalar_one()
        try:
            await ComprasRecebimentoService(session, tenant_uuid).validar_nova_solicitacao_pesagem(
                pedido,
                item_pedido_id=item_id,
                fracionado=req.fracionado,
                peso_previsto_kg=req.peso_previsto_kg,
                reconciliar_pondaxis=False,
            )
        except BusinessRuleError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        eventos_pesagem = await ComprasRecebimentoService(session, tenant_uuid).listar_eventos_pedido(pedido_id)
        ids_existentes = {
            str((evento.metadata_json or {}).get("ordem_pesagem_id"))
            for evento in eventos_pesagem
            if evento.tipo_evento == "PESAGEM_SOLICITADA"
            and evento.item_pedido_id == item_id
            and (evento.metadata_json or {}).get("ordem_pesagem_id")
        }
        sessao = f"s{len(ids_existentes) + 1}"
        if req.data_previsao_entrega is not None:
            pedido.data_previsao_entrega = req.data_previsao_entrega
            session.add(pedido)
        previsao_entrega = req.data_previsao_entrega or pedido.data_previsao_entrega
        referencia_externa = f"operacional:compra_item:{item_id}:{sessao}"
        correlacao = f"compra-item-pesagem:{item_id}:{sessao}"
        ordem = await client.create_order(
            TaraOrderCreate(
                client_system="deepfarms",
                client_tenant_id=tenant_id,
                external_reference=referencia_externa,
                correlation_id=correlacao,
                subject_type=subject_type,
                estacao_id=req.estacao_id,
                tipo_pesagem=tipo_pesagem,
                natureza_operacao="RECEBIMENTO" if tipo_pesagem == "MULTIPLA" else None,
                modalidade="MULTIPLA" if tipo_pesagem == "MULTIPLA" else None,
                data_agendada=previsao_entrega.isoformat() if previsao_entrega else None,
                contexto={
                    **contexto,
                    **({"data_previsao_entrega": previsao_entrega.isoformat()} if previsao_entrega else {}),
                    **({"campos_captura": campos_captura} if campos_captura else {}),
                },
            ).model_dump(mode="json", exclude_none=True),
        )
    except (TaraApiError, TaraNotConfigured) as exc:
        raise tara_http_exception(exc) from exc
    await ComprasRecebimentoService(session, tenant_uuid).registrar_evento(
        pedido_id=pedido_id,
        item_pedido_id=item_id,
        tipo_evento="PESAGEM_SOLICITADA",
        motivo=f"ORDEM:{ordem['id']}",
        metadata_json={
            "ordem_pesagem_id": str(ordem["id"]),
            "tipo_pesagem": tipo_pesagem,
            "fracionado": bool(req.fracionado),
            "peso_previsto_kg": req.peso_previsto_kg,
        },
    )
    await session.commit()
    return {"ordem_pesagem_id": ordem["id"], "status": ordem["status"]}


class CancelarPesagemRequest(BaseModel):
    motivo: str = Field("Solicitação de pesagem cancelada pelo usuário", min_length=3, max_length=255)


@router.post(
    "/pedidos/{pedido_id}/atualizar-pesagens-balanca",
    status_code=200,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def atualizar_pesagens_balanca(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Atualiza ordens Pondaxis ainda não iniciadas com os dados atuais do pedido."""
    from core.cadastros.produtos.models import Produto
    from integracoes.tara.client import TaraApiError
    from integracoes.tara.router import tara_http_exception
    from integracoes.tara.service import TaraNotConfigured, resolve_client
    from integracoes.tara.product_context import merge_order_context

    pedido = await session.get(PedidoCompra, pedido_id)
    if not pedido or pedido.tenant_id != tenant.id:
        raise HTTPException(status_code=404, detail="Pedido de compra não encontrado")

    recebimento = ComprasRecebimentoService(session, tenant.id)
    abertas = await recebimento.listar_ordens_pesagem_abertas(pedido_id)
    if not abertas:
        return {"atualizadas": [], "ignoradas": [], "falhas": [], "mensagem": "Nenhuma solicitação em aberto encontrada."}

    itens_rows = (
        await session.execute(
            select(ItemPedidoCompra, Produto)
            .join(Produto, ItemPedidoCompra.produto_id == Produto.id)
            .where(ItemPedidoCompra.pedido_id == pedido_id)
        )
    ).all()
    eventos = await recebimento.listar_eventos_pedido(pedido_id)
    item_por_ordem = {
        str((ev.metadata_json or {}).get("ordem_pesagem_id")): ev.item_pedido_id
        for ev in eventos
        if ev.tipo_evento == "PESAGEM_SOLICITADA" and (ev.metadata_json or {}).get("ordem_pesagem_id")
    }
    tenant_id = str(tenant.id)
    from integracoes.tara.grupos_captura_service import resolver_campos_captura_para_produtos
    campos_por_item = {
        str(item.id): await resolver_campos_captura_para_produtos(session, tenant_id, [item.produto_id])
        for item, _ in itens_rows
    }
    campos_todos = await resolver_campos_captura_para_produtos(
        session, tenant_id, [item.produto_id for item, _ in itens_rows]
    )
    snapshots = {
        str(item.id): _produto_contexto_atual(produto, item.quantidade_solicitada, item.unidade)
        for item, produto in itens_rows
    }
    pedido_contexto = {
        "pedido_numero": pedido.numero,
        "fornecedor_nome": pedido.fornecedor_nome,
        "data_previsao_entrega": (
            pedido.data_previsao_entrega.isoformat() if pedido.data_previsao_entrega else None
        ),
    }
    try:
        client = await resolve_client(session, tenant_id)
        await session.execute(text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"), {"tenant_id": tenant_id})
        atualizadas: list[str] = []
        ignoradas: list[dict[str, str]] = []
        falhas: list[dict[str, str]] = []
        for solicitacao in abertas:
            order_id = solicitacao["ordem_pesagem_id"]
            try:
                order = await client.get_order(order_id)
                data = order if isinstance(order, dict) else {}
                for key in ("order", "data", "item"):
                    if isinstance(data.get(key), dict):
                        data = data[key]
                        break
                status_ordem = str(data.get("status") or "").strip().upper()
                if status_ordem not in {"ABERTA", "ABERTO", "PENDENTE", "AGENDADA"}:
                    ignoradas.append({"ordem_pesagem_id": order_id, "motivo": f"A ordem já foi iniciada ou encerrada ({status_ordem or 'status desconhecido'})."})
                    continue
                item_id = item_por_ordem.get(order_id)
                produtos = [snapshots[str(item_id)]] if item_id and str(item_id) in snapshots else list(snapshots.values())
                produto_principal = produtos[0] if produtos else {}
                contexto_atual = {
                    **pedido_contexto,
                    "itens": produtos if len(produtos) > 1 or item_id is None else None,
                    "produto_nome": ", ".join(p["produto_nome"] for p in produtos if p.get("produto_nome")) or None,
                    "quantidade_solicitada": produto_principal.get("quantidade") if len(produtos) == 1 else None,
                    "unidade": produto_principal.get("unidade") if len(produtos) == 1 else None,
                    **(
                        {k: v for k, v in produto_principal.items() if k not in {"produto_nome", "quantidade", "unidade"}}
                        if produto_principal
                        else {}
                    ),
                    **(
                        {k: v for k, v in produto_principal.items() if k in {"produto_id", "produto_codigo", "produto_descricao", "produto", "carga"}}
                        if item_id is None and produto_principal
                        else {}
                    ),
                    "campos_captura": (campos_por_item.get(str(item_id)) if item_id else campos_todos) or None,
                }
                contexto_atual = {k: v for k, v in contexto_atual.items() if v is not None}
                contexto_remoto = data.get("contexto") if isinstance(data.get("contexto"), dict) else {}
                await client.update_order(order_id, {"contexto": merge_order_context(contexto_remoto, contexto_atual)})
                atualizadas.append(order_id)
                await recebimento.registrar_evento(
                    pedido_id=pedido_id,
                    item_pedido_id=item_id,
                    tipo_evento="PESAGEM_ATUALIZADA",
                    motivo=f"ORDEM:{order_id}",
                    metadata_json={"ordem_pesagem_id": order_id, "status": status_ordem},
                )
            except Exception as exc:
                logger.exception(
                    "Falha ao atualizar ordem Pondaxis de pesagem: pedido_id={} ordem_id={}",
                    pedido_id,
                    order_id,
                )
                falhas.append({"ordem_pesagem_id": order_id, "erro": str(exc)})
        await session.commit()
        return {"atualizadas": atualizadas, "ignoradas": ignoradas, "falhas": falhas}
    except (TaraApiError, TaraNotConfigured) as exc:
        raise tara_http_exception(exc) from exc


@router.post(
    "/pedidos/{pedido_id}/cancelar-pesagem",
    status_code=200,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def cancelar_pesagem_pedido(
    pedido_id: uuid.UUID,
    dados: CancelarPesagemRequest | None = Body(default=None),
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Cancela apenas as ordens de pesagem em aberto no Pondaxis, sem cancelar o Pedido de Compra."""
    tenant_uuid = tenant.id
    pedido = await session.get(PedidoCompra, pedido_id)
    if not pedido or pedido.tenant_id != tenant_uuid:
        raise HTTPException(status_code=404, detail="Pedido de compra não encontrado")
    motivo = dados.motivo if dados else "Solicitação de pesagem cancelada pelo usuário"
    falhas: list[dict[str, str]] = []
    canceladas = await ComprasRecebimentoService(session, tenant_uuid).cancelar_pesagens_abertas_pedido(
        pedido_id, motivo=motivo, usuario_id=claims.get("sub"), falhas=falhas
    )
    await session.commit()
    return {"pedido_id": str(pedido_id), "ordens_canceladas": canceladas, "ordens_com_falha": falhas}


@router.patch("/pedidos/{pedido_id}/itens/{item_id}/requer-pesagem", status_code=200,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def atualizar_item_requer_pesagem(
    pedido_id: uuid.UUID,
    item_id: uuid.UUID,
    dados: ItemRequerPesagemUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Define se o item do pedido exige pesagem na balança de estoque."""
    item = (
        await session.execute(
            select(ItemPedidoCompra)
            .join(PedidoCompra, ItemPedidoCompra.pedido_id == PedidoCompra.id)
            .where(
                ItemPedidoCompra.id == item_id,
                ItemPedidoCompra.pedido_id == pedido_id,
                PedidoCompra.tenant_id == tenant.id,
            )
        )
    ).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Item do pedido não encontrado")

    item.requer_pesagem = dados.requer_pesagem
    await session.commit()
    return {"id": str(item.id), "requer_pesagem": item.requer_pesagem}


@router.patch("/pedidos/{pedido_id}/receber", status_code=200,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def receber_pedido(
    pedido_id: uuid.UUID,
    data: RecebimentoCreate | None = None,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    svc = ComprasService(session, tenant.id)
    try:
        pedido = await svc.receber_pedido(pedido_id, data=data, recebido_por_id=claims.get("sub"))
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado")

    await session.commit()
    return {"message": "Pedido marcado como recebido", "pedido_id": str(pedido.id), "status": pedido.status}


@router.post("/pedidos/{pedido_id}/estornar-recebimento", response_model=PedidoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def estornar_recebimento_pedido(
    pedido_id: uuid.UUID,
    data: EstornoRecebimentoRequest,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Desfaz um recebimento feito por engano — só permitido enquanto o
    estoque recebido ainda não foi consumido."""
    svc = ComprasService(session, tenant.id)
    try:
        pedido = await svc.estornar_recebimento(pedido_id, motivo=data.motivo, usuario_id=claims.get("sub"))
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await session.commit()
    await session.refresh(pedido)
    return await svc._enriquecer_pedido(pedido)


@router.get(
    "/expedicao/fila",
    response_model=List[ExpedicaoPedidoResponse],
    dependencies=[Depends(require_tenant_permission("estoque:movimentacoes:view"))],
)
async def listar_fila_expedicao(
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Lista pedidos aguardando recebimento pela expedição (sem expor valores financeiros)."""
    svc = ComprasRecebimentoService(session, tenant.id)
    return await svc.listar_fila_expedicao()


@router.patch(
    "/pedidos/{pedido_id}/previsao-entrega",
    status_code=200,
    dependencies=[Depends(require_tenant_permission("estoque:movimentacoes:create"))],
)
async def atualizar_previsao_entrega_pedido(
    pedido_id: uuid.UUID,
    data: PrevisaoEntregaUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Define ou atualiza a data/hora de previsão de chegada da carga pela expedição."""
    svc = ComprasRecebimentoService(session, tenant.id)
    try:
        pedido = await svc.atualizar_previsao_entrega(
            pedido_id,
            data_previsao_entrega=data.data_previsao_entrega,
            observacao=data.observacao,
            usuario_id=claims.get("sub"),
        )
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    await session.commit()
    return {
        "id": str(pedido.id),
        "data_previsao_entrega": pedido.data_previsao_entrega.isoformat() if pedido.data_previsao_entrega else None,
    }


@router.post(
    "/pedidos/{pedido_id}/conferir-expedicao",
    status_code=200,
    dependencies=[Depends(require_tenant_permission("estoque:movimentacoes:create"))],
)
async def conferir_recebimento_expedicao(
    pedido_id: uuid.UUID,
    data: RecebimentoCreate,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Registra conferência física da expedição: dá entrada imediata no estoque e deixa o fechamento fiscal pendente."""
    svc = ComprasService(session, tenant.id)
    try:
        pedido = await svc.receber_pedido(
            pedido_id,
            data=data,
            recebido_por_id=claims.get("sub"),
            fechar_fiscal=False,
        )
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido não encontrado")

    await session.commit()
    return {
        "message": "Conferência da expedição registrada; estoque atualizado e aguardando fechamento fiscal",
        "pedido_id": str(pedido.id),
        "status": pedido.status,
    }


@router.post(
    "/pedidos/{pedido_id}/recusar-entrega",
    status_code=200,
    dependencies=[Depends(require_tenant_permission("estoque:movimentacoes:create"))],
)
async def recusar_entrega_pedido(
    pedido_id: uuid.UUID,
    data: RecusaEntregaRequest,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Registra recusa de entrega no ato (total ou por item) sem gerar estoque nem despesa."""
    svc = ComprasRecebimentoService(session, tenant.id)
    try:
        pedido = await svc.recusar_entrega(pedido_id, data, usuario_id=claims.get("sub"))
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    await session.commit()
    return {
        "message": "Recusa de entrega registrada",
        "pedido_id": str(pedido.id),
        "status": pedido.status,
    }


@router.post(
    "/pedidos/{pedido_id}/encerrar-saldo",
    status_code=200,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def encerrar_saldo_pedido(
    pedido_id: uuid.UUID,
    data: EncerrarSaldoRequest,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Encerra o saldo pendente de um pedido parcial quando não haverá nova entrega."""
    svc = ComprasRecebimentoService(session, tenant.id)
    try:
        pedido = await svc.encerrar_saldo_pedido(pedido_id, data, usuario_id=claims.get("sub"))
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    await session.commit()
    return {
        "message": "Saldo remanescente encerrado",
        "pedido_id": str(pedido.id),
        "status": pedido.status,
    }


@router.post(
    "/recebimentos/{recebimento_id}/fechar-fiscal",
    response_model=RecebimentoResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def fechar_fiscal_recebimento(
    recebimento_id: uuid.UUID,
    data: FechamentoFiscalRequest,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Valida NF/preço real de uma conferência da expedição e libera a Despesa financeira."""
    svc = ComprasRecebimentoService(session, tenant.id)
    try:
        recebimento = await svc.fechar_fiscal_recebimento(
            recebimento_id, data, usuario_id=claims.get("sub")
        )
    except BusinessRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    await session.commit()
    await session.refresh(recebimento)
    return recebimento


@router.get(
    "/pedidos/{pedido_id}/recebimentos",
    response_model=List[RecebimentoResponse],
    dependencies=[Depends(require_tenant_permission("estoque:movimentacoes:view"))],
)
async def listar_recebimentos_pedido(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Lista os recebimentos (parciais ou totais) de um pedido com seus itens e status fiscal."""
    pedido = await session.get(PedidoCompra, pedido_id)
    if not pedido or pedido.tenant_id != tenant.id:
        raise HTTPException(status_code=404, detail="Pedido não encontrado")
    recebimentos = list(
        (
            await session.execute(
                select(RecebimentoParcial)
                .where(RecebimentoParcial.pedido_id == pedido.id)
                .order_by(RecebimentoParcial.data_recebimento.desc())
            )
        )
        .scalars()
        .all()
    )
    resultado = []
    for rec in recebimentos:
        itens_rec = list(
            (
                await session.execute(
                    select(ItemRecebimento).where(ItemRecebimento.recebimento_id == rec.id)
                )
            )
            .scalars()
            .all()
        )
        resultado.append(
            {
                "id": rec.id,
                "pedido_id": rec.pedido_id,
                "data_recebimento": rec.data_recebimento,
                "numero_nf": rec.numero_nf,
                "chave_nfe": rec.chave_nfe,
                "observacoes": rec.observacoes,
                "status_conferencia": rec.status_conferencia,
                "fechado_fiscal_em": rec.fechado_fiscal_em,
                "divergencia_justificativa": rec.divergencia_justificativa,
                "itens": itens_rec,
            }
        )
    return resultado


@router.get(
    "/pedidos/{pedido_id}/eventos-recebimento",
    response_model=List[RecebimentoEventoResponse],
    dependencies=[Depends(require_tenant_permission("estoque:movimentacoes:view"))],
)
async def listar_eventos_recebimento_pedido(
    pedido_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Lista a timeline auditável de eventos de recebimento, pesagem, recusa e devolução."""
    svc = ComprasRecebimentoService(session, tenant.id)
    return await svc.listar_eventos_pedido(pedido_id)


@router.get(
    "/devolucoes",
    response_model=List[DevolucaoResponse],
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def listar_devolucoes(
    pendente_nf: bool = Query(False),
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Lista devoluções e recusas fiscais pendentes de emissão de NF-e de devolução."""
    svc = ComprasRecebimentoService(session, tenant.id)
    return await svc.listar_devolucoes(pendente_nf=pendente_nf)


@router.patch(
    "/devolucoes/{dev_id}/registrar-nf",
    response_model=DevolucaoResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def registrar_nf_devolucao(
    dev_id: uuid.UUID,
    data: DevolucaoRegistrarNfRequest,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Registra número, chave e data da NF-e de devolução emitida em emissor externo."""
    svc = ComprasRecebimentoService(session, tenant.id)
    try:
        devolucao = await svc.registrar_nf_devolucao(dev_id, data, usuario_id=claims.get("sub"))
    except BusinessRuleError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    await session.commit()
    await session.refresh(devolucao)
    return devolucao


@router.post(
    "/devolucoes",
    response_model=DevolucaoResponse,
    status_code=201,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def criar_devolucao(
    data: DevolucaoCreate,
    tenant: Tenant = Depends(get_current_tenant),
    claims: dict = Depends(get_current_user_claims),
    session: AsyncSession = Depends(get_session),
):
    """Cria uma devolução ao fornecedor vinculada ao lote/pedido."""
    svc = ComprasRecebimentoService(session, tenant.id)
    devolucao = await svc.criar_devolucao(data, usuario_id=claims.get("sub"))
    await session.commit()
    await session.refresh(devolucao)
    return devolucao


@router.patch(
    "/devolucoes/{dev_id}/status",
    response_model=DevolucaoResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))],
)
async def atualizar_status_devolucao(
    dev_id: uuid.UUID,
    data: DevolucaoStatusUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    svc = ComprasService(session, tenant.id)
    if data.status == "CONCLUIDA":
        devolucao = await svc.concluir_devolucao(dev_id)
        if not devolucao:
            raise HTTPException(status_code=404, detail="Devolução não encontrada")
        await session.commit()
        return devolucao

    devolucao = await session.get(DevolucaoFornecedor, dev_id)
    if not devolucao or devolucao.tenant_id != tenant.id:
        raise HTTPException(status_code=404, detail="Devolução não encontrada")

    devolucao.status = data.status
    if data.numero_nf_devolucao is not None:
        devolucao.numero_nf_devolucao = data.numero_nf_devolucao
    session.add(devolucao)
    await session.commit()
    return devolucao


@router.get("/historico-precos")
async def historico_precos(
    limit: int = 100,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    from core.cadastros.produtos.models import Produto
    stmt = (
        select(
            ItemPedidoCompra.produto_id,
            Produto.nome.label("nome_produto"),
            func.coalesce(ItemPedidoCompra.preco_real_unitario, ItemPedidoCompra.preco_estimado_unitario).label("preco_unitario"),
            ItemPedidoCompra.quantidade_recebida,
            PedidoCompra.updated_at.label("data_recebimento"),
            PedidoCompra.id.label("pedido_id"),
            PedidoCompra.fornecedor_nome.label("nome_fornecedor"),
        )
        .join(PedidoCompra, ItemPedidoCompra.pedido_id == PedidoCompra.id)
        .join(Produto, ItemPedidoCompra.produto_id == Produto.id)
        .where(
            PedidoCompra.tenant_id == tenant.id,
            PedidoCompra.status == "RECEBIDO",
        )
        .order_by(PedidoCompra.updated_at.desc())
        .limit(limit)
    )
    rows = (await session.execute(stmt)).all()
    return [
        {
            "produto_id": str(row.produto_id),
            "nome_produto": row.nome_produto,
            "preco_real_unitario": row.preco_unitario,
            "quantidade_recebida": row.quantidade_recebida,
            "data_recebimento": row.data_recebimento.isoformat() if row.data_recebimento else None,
            "pedido_id": str(row.pedido_id),
            "nome_fornecedor": row.nome_fornecedor,
        }
        for row in rows
    ]


@router.get("/precos/historico", response_model=PrecoHistoricoResponse)
async def get_precos_historico_item(
    item_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna o histórico detalhado de preços para um item específico."""
    svc = ComprasService(session, tenant.id)
    return await svc.get_historico_precos(item_id)


@router.get("/precos/melhor-fornecedor", response_model=Optional[MelhorFornecedorResponse])
async def get_melhor_fornecedor_item(
    item_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna a recomendação do melhor fornecedor para um item."""
    svc = ComprasService(session, tenant.id)
    return await svc.obter_melhor_fornecedor(item_id)


@router.get("/precos/preco-ideal", response_model=Optional[PrecoIdealResponse])
async def get_preco_ideal_item(
    item_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna a sugestão de faixa de preço ideal para um item."""
    svc = ComprasService(session, tenant.id)
    return await svc.obter_preco_ideal(item_id)



# --- SOLICITAÇÕES DE COMPRA (Step 147-150) ---

@router.post("/solicitacoes", response_model=SolicitacaoCompraResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def create_solicitacao_compra(
    data: SolicitacaoCompraCreate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
    claims: dict = Depends(get_current_user_claims),
):
    svc = ComprasService(session, tenant.id)
    solicitacao = await svc.criar_solicitacao(data, solicitante_id=claims.get("sub"))
    await session.commit()
    await session.refresh(solicitacao)
    # refresh() expira a relação `itens` (lazy="noload"); repopular para a resposta.
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(solicitacao.id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_origem_solicitacoes([solicitacao])
    return solicitacao


@router.get("/solicitacoes", response_model=List[SolicitacaoCompraResponse])
async def list_solicitacoes_compra(
    status: Optional[str] = None,
    item_id: Optional[uuid.UUID] = None,
    deposito_id: Optional[uuid.UUID] = None,
    origem_tipo: Optional[str] = None,
    origem_id: Optional[uuid.UUID] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    return await svc.listar_solicitacoes(
        status=status,
        produto_id=item_id,
        deposito_id=deposito_id,
        origem_tipo=origem_tipo,
        origem_id=origem_id,
        skip=skip,
        limit=limit,
    )


@router.patch("/solicitacoes/{id}/status", response_model=SolicitacaoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def update_solicitacao_status(
    id: uuid.UUID,
    data: SolicitacaoCompraStatusUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    solicitacao = await svc.atualizar_status(id, data.status, motivo_recusa=data.motivo_recusa)
    if not solicitacao: raise HTTPException(status_code=404, detail="Solicitação não encontrada")
    await session.commit()
    await session.refresh(solicitacao)
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(solicitacao.id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_safra_solicitacoes([solicitacao])
    return solicitacao


@router.post("/solicitacoes/{id}/itens", response_model=SolicitacaoCompraResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def adicionar_item_solicitacao(
    id: uuid.UUID,
    data: SolicitacaoItemCreate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Adiciona um item a uma solicitação já existente."""
    svc = ComprasService(session, tenant.id)
    try:
        solicitacao = await svc.adicionar_item_solicitacao(id, data)
        await session.commit()
    except EntityNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))
    await session.refresh(solicitacao)
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(solicitacao.id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_safra_solicitacoes([solicitacao])
    return solicitacao


@router.patch("/solicitacoes/{id}/itens/{item_id}", response_model=SolicitacaoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def atualizar_item_solicitacao(
    id: uuid.UUID,
    item_id: uuid.UUID,
    data: SolicitacaoItemUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Atualiza a quantidade de um item de uma solicitação já existente."""
    svc = ComprasService(session, tenant.id)
    try:
        solicitacao = await svc.atualizar_item_solicitacao(id, item_id, data)
        await session.commit()
    except EntityNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))
    await session.refresh(solicitacao)
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(solicitacao.id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_safra_solicitacoes([solicitacao])
    return solicitacao


@router.delete("/solicitacoes/{id}/itens/{item_id}", response_model=SolicitacaoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def remover_item_solicitacao(
    id: uuid.UUID,
    item_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Remove um item de uma solicitação já existente."""
    svc = ComprasService(session, tenant.id)
    try:
        solicitacao = await svc.remover_item_solicitacao(id, item_id)
        await session.commit()
    except EntityNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))
    await session.refresh(solicitacao)
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(solicitacao.id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_safra_solicitacoes([solicitacao])
    return solicitacao


@router.post("/solicitacoes/{id}/cotacoes", response_model=CotacaoSolicitacaoResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def create_cotacao_solicitacao(
    id: uuid.UUID,
    data: CotacaoSolicitacaoCreate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    try:
        cotacao = await svc.criar_cotacao(id, data)
        if not cotacao: raise HTTPException(status_code=404, detail="Solicitação não encontrada")
        await session.commit()
        await session.refresh(cotacao)
        cotacao.itens = await svc._enriquecer_itens_cotacao(cotacao.id)
        return cotacao
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.post("/solicitacoes/{id}/alocar", response_model=SolicitacaoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def alocar_itens_solicitacao(
    id: uuid.UUID,
    data: AlocacaoRequest,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Aloca quantidades de itens da solicitação a cotações/fornecedores
    específicos — pode ser chamado várias vezes até completar os itens."""
    svc = ComprasService(session, tenant.id)
    try:
        await svc.alocar_itens(id, data.itens)
        await session.commit()
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))

    solicitacao = await session.get(SolicitacaoCompra, id)
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_safra_solicitacoes([solicitacao])
    return solicitacao


@router.post("/solicitacoes/{id}/gerar-pedidos", response_model=List[PedidoCompraResponse],
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def gerar_pedidos_solicitacao(
    id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Converte as alocações pendentes em pedidos de compra — 1 pedido por
    fornecedor com itens alocados; pode gerar vários pedidos de uma vez."""
    svc = ComprasService(session, tenant.id)
    try:
        pedidos = await svc.gerar_pedidos_de_alocacoes(id)
        await session.commit()
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))

    resultado = []
    for pedido in pedidos:
        await session.refresh(pedido)
        resultado.append(await svc._enriquecer_pedido(pedido))
    return resultado


@router.post("/solicitacoes/{id}/encerrar", response_model=SolicitacaoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def encerrar_solicitacao_compra(
    id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
    claims: dict = Depends(get_current_user_claims),
):
    """Encerra a solicitação — só quem a criou pode fazer isso, mesmo com
    itens ainda pendentes/parciais (ele decide se o parcial já atende)."""
    svc = ComprasService(session, tenant.id)
    try:
        solicitacao = await svc.encerrar_solicitacao(id, usuario_id=claims.get("sub"))
        await session.commit()
    except TenantViolationError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))
    await session.refresh(solicitacao)
    solicitacao.itens = await svc._enriquecer_itens_solicitacao(solicitacao.id)
    await svc._enriquecer_solicitante_nome(solicitacao)
    await svc._enriquecer_safra_solicitacoes([solicitacao])
    return solicitacao


@router.get("/solicitacoes/{id}/cotacoes", response_model=List[CotacaoSolicitacaoResponse])
async def list_cotacoes_solicitacao(
    id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    svc = ComprasService(session, tenant.id)
    return await svc.listar_cotacoes(id)


@router.patch("/solicitacoes/{id}/cotacoes/{cotacao_id}", response_model=CotacaoSolicitacaoResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def atualizar_cotacao(
    id: uuid.UUID,
    cotacao_id: uuid.UUID,
    data: CotacaoUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Corrige condições de pagamento / prazo de entrega de uma cotação —
    só permitido enquanto RECEBIDA."""
    svc = ComprasService(session, tenant.id)
    try:
        cotacao = await svc.atualizar_cotacao(id, cotacao_id, data.condicoes_pagamento, data.prazo_entrega_dias)
        await session.commit()
        return cotacao
    except EntityNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.patch("/solicitacoes/{id}/cotacoes/{cotacao_id}/itens/{item_id}", response_model=CotacaoSolicitacaoResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def atualizar_item_cotacao(
    id: uuid.UUID,
    cotacao_id: uuid.UUID,
    item_id: uuid.UUID,
    data: CotacaoItemUpdate,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session),
):
    """Corrige o valor unitário de um item de uma cotação (ex: erro de
    digitação) — só permitido enquanto a cotação está RECEBIDA."""
    svc = ComprasService(session, tenant.id)
    try:
        cotacao = await svc.atualizar_item_cotacao(id, cotacao_id, item_id, data.valor_unitario, data.quantidade_atendida)
        await session.commit()
        return cotacao
    except EntityNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/analytics/economia", response_model=EconomiaAnalyticsResponse)
async def get_economia_analytics(
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna dados analíticos sobre economia (savings) gerada pelo sistema (Step 163)."""
    svc = ComprasService(session, tenant.id)
    return await svc.obter_economia_analytics()


@router.get("/analytics/economia/serie-temporal", response_model=EconomiaSerieTemporalResponse)
async def get_serie_temporal_economia(
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna a evolução mensal da economia gerada (Step 164)."""
    svc = ComprasService(session, tenant.id)
    items = await svc.obter_serie_temporal_economia()
    return {"items": items}

@router.get("/analytics/economia/por-categoria", response_model=EconomiaCategoriaResponse)
async def get_economia_por_categoria(
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna o breakdown de economia por categoria (Step 165)."""
    svc = ComprasService(session, tenant.id)
    items = await svc.obter_economia_por_categoria()
    return {"items": items}


@router.get("/analytics/economia/por-fornecedor", response_model=EconomiaFornecedorResponse)
async def get_economia_por_fornecedor(
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna o ranking de economia gerada por fornecedor (Step 167)."""
    svc = ComprasService(session, tenant.id)
    items = await svc.obter_economia_por_fornecedor()
    return {"items": items}


@router.get("/analytics/economia/por-usuario", response_model=EconomiaUsuarioResponse)
async def get_economia_por_usuario(
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Retorna o ranking de economia gerada por comprador (Step 166)."""
    svc = ComprasService(session, tenant.id)
    items = await svc.obter_economia_por_usuario()
    return {"items": items}


@router.get("/solicitacoes/{id}/cotacoes/export.pdf")
async def get_comparativo_cotacoes_pdf(
    id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Gera e retorna o PDF comparativo de cotações para uma solicitação."""
    svc = ComprasService(session, tenant.id)
    pdf_content = await svc.gerar_pdf_comparativo(id)
    
    if not pdf_content:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada ou sem cotações.")
        
    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename=comparativo_solicitacao_{id}.pdf"
        }
    )


@router.patch("/solicitacoes/{solicitacao_id}/cotacoes/{cotacao_id}/aprovar", response_model=PedidoCompraResponse,
    dependencies=[Depends(require_tenant_permission("operacional:*"))]
)
async def aprovar_cotacao_solicitacao(
    solicitacao_id: uuid.UUID,
    cotacao_id: uuid.UUID,
    tenant: Tenant = Depends(get_current_tenant),
    session: AsyncSession = Depends(get_session)
):
    """Aprova uma cotação e gera o pedido de compra correspondente."""
    svc = ComprasService(session, tenant.id)
    try:
        pedido = await svc.aprovar_cotacao(solicitacao_id, cotacao_id)
        if not pedido:
            raise HTTPException(status_code=404, detail="Cotação ou solicitação não encontrada")
        
        await session.commit()
        await session.refresh(pedido)
        return await svc._enriquecer_pedido(pedido)
    except BusinessRuleError as e:
        raise HTTPException(status_code=422, detail=str(e))
