"""Serviço de eventos de recebimento, conferência de expedição, recusa, fechamento fiscal e devolução de compras."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.cadastros.produtos.models import Produto
from core.exceptions import BusinessRuleError
from financeiro.models.despesa import Despesa
from operacional.models.compras import (
    DevolucaoFornecedor,
    ItemDevolucao,
    ItemPedidoCompra,
    ItemRecebimento,
    PedidoCompra,
    RecebimentoEvento,
    RecebimentoParcial,
)
from operacional.models.estoque import Deposito
from operacional.schemas.compras import (
    DevolucaoCreate,
    EncerrarSaldoRequest,
    FechamentoFiscalRequest,
    RecusaEntregaRequest,
)


class ComprasRecebimentoService:
    """Orquestra eventos de recebimento, conferência física da expedição e fechamento fiscal."""

    def __init__(self, session: AsyncSession, tenant_id: uuid.UUID):
        self.session = session
        self.tenant_id = tenant_id

    async def registrar_evento(
        self,
        *,
        pedido_id: uuid.UUID,
        tipo_evento: str,
        usuario_id: uuid.UUID | None = None,
        recebimento_id: uuid.UUID | None = None,
        item_pedido_id: uuid.UUID | None = None,
        devolucao_id: uuid.UUID | None = None,
        quantidade: float | None = None,
        motivo: str | None = None,
        observacao: str | None = None,
        metadata_json: dict | None = None,
    ) -> RecebimentoEvento:
        """Registra um evento auditável na trilha de recebimento do pedido."""
        evento = RecebimentoEvento(
            tenant_id=self.tenant_id,
            pedido_id=pedido_id,
            recebimento_id=recebimento_id,
            item_pedido_id=item_pedido_id,
            devolucao_id=devolucao_id,
            tipo_evento=tipo_evento,
            quantidade=quantidade,
            motivo=motivo,
            observacao=observacao,
            metadata_json=metadata_json,
            usuario_id=usuario_id,
            created_at=datetime.now(timezone.utc),
        )
        self.session.add(evento)
        await self.session.flush()
        return evento

    async def listar_eventos_pedido(self, pedido_id: uuid.UUID) -> list[RecebimentoEvento]:
        """Lista os eventos de recebimento de um pedido em ordem cronológica."""
        stmt = (
            select(RecebimentoEvento)
            .where(
                RecebimentoEvento.tenant_id == self.tenant_id,
                RecebimentoEvento.pedido_id == pedido_id,
            )
            .order_by(RecebimentoEvento.created_at.asc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    def validar_pesagem_obrigatoria(self, pedido: PedidoCompra, item: ItemPedidoCompra) -> None:
        """Exige pesagem concluída quando o item requer pesagem na balança.

        Args:
            pedido: Pedido de compra pai.
            item: Item sendo conferido.

        Raises:
            BusinessRuleError: Se o item exige pesagem e não há peso líquido registrado.
        """
        if not getattr(item, "requer_pesagem", False):
            return
        if item.peso_liquido_kg is None and pedido.peso_liquido_kg is None:
            raise BusinessRuleError(
                "Pesagem obrigatória na balança ainda não concluída para o item. "
                "Realize a pesagem antes de confirmar a conferência."
            )

    def validar_divergencia_quantidade(
        self,
        item: ItemPedidoCompra,
        quantidade_recebida: float,
        tolerancia_percentual: float,
        justificativa: str | None,
    ) -> bool:
        """Valida recebimento a maior e indica se houve divergência justificável.

        Args:
            item: Item do pedido de compra.
            quantidade_recebida: Quantidade informada na conferência.
            tolerancia_percentual: Percentual máximo acima do saldo sem justificativa.
            justificativa: Justificativa informada pela expedição.

        Returns:
            True se houve divergência além do saldo pendente.

        Raises:
            BusinessRuleError: Se exceder a tolerância sem justificativa.
        """
        saldo = max(0.0, float(item.quantidade_solicitada or 0.0) - float(item.quantidade_recebida or 0.0))
        if quantidade_recebida <= saldo + 1e-6:
            return False
        limite = saldo * (1.0 + (tolerancia_percentual / 100.0))
        if quantidade_recebida > limite and not (justificativa and justificativa.strip()):
            raise BusinessRuleError(
                f"Quantidade recebida ({quantidade_recebida}) excede a tolerância de "
                f"{tolerancia_percentual}% sobre o saldo ({saldo}). Informe justificativa."
            )
        return True

    async def listar_fila_expedicao(self) -> list[dict]:
        """Retorna pedidos aguardando recebimento pela expedição (sem expor preços), ordenados por previsão."""
        statuses_fila = ("ABERTO", "ENVIADO", "CONFIRMADO", "RECEBIDO_PARCIAL")
        stmt = (
            select(PedidoCompra)
            .where(
                PedidoCompra.tenant_id == self.tenant_id,
                PedidoCompra.status.in_(statuses_fila),
            )
            .order_by(PedidoCompra.data_previsao_entrega.asc().nullslast(), PedidoCompra.created_at.desc())
        )
        pedidos = list((await self.session.execute(stmt)).scalars().all())
        resultado: list[dict] = []
        for pedido in pedidos:
            resultado.append(await self._montar_pedido_expedicao(pedido))
        return resultado

    async def atualizar_previsao_entrega(
        self,
        pedido_id: uuid.UUID,
        data_previsao_entrega: datetime | None,
        observacao: str | None = None,
        usuario_id: uuid.UUID | None = None,
    ) -> PedidoCompra:
        """Define ou reagenda a data/hora prevista de chegada da carga."""
        pedido = await self.session.get(PedidoCompra, pedido_id)
        if not pedido or pedido.tenant_id != self.tenant_id:
            raise BusinessRuleError("Pedido de compra não encontrado.")
        pedido.data_previsao_entrega = data_previsao_entrega
        self.session.add(pedido)
        await self.registrar_evento(
            pedido_id=pedido.id,
            tipo_evento="PREVISAO_ENTREGA",
            motivo=data_previsao_entrega.isoformat() if data_previsao_entrega else "PREVISAO_REMOVIDA",
            observacao=observacao,
            usuario_id=usuario_id,
        )
        await self.session.flush()
        return pedido

    async def cancelar_pesagens_abertas_pedido(
        self,
        pedido_id: uuid.UUID,
        motivo: str = "Pedido de compra cancelado",
        usuario_id: uuid.UUID | None = None,
    ) -> list[str]:
        """Cancela no Pondaxis todas as ordens de pesagem abertas vinculadas ao pedido."""
        from loguru import logger
        from integracoes.tara.client import TaraApiError
        from integracoes.tara.service import TaraNotConfigured, resolve_client

        eventos = await self.listar_eventos_pedido(pedido_id)
        canceladas_existentes = {
            str((ev.metadata_json or {}).get("ordem_pesagem_id"))
            for ev in eventos
            if ev.tipo_evento == "PESAGEM_CANCELADA" and (ev.metadata_json or {}).get("ordem_pesagem_id")
        }
        ordens_pendentes = [
            str((ev.metadata_json or {}).get("ordem_pesagem_id"))
            for ev in eventos
            if ev.tipo_evento == "PESAGEM_SOLICITADA"
            and (ev.metadata_json or {}).get("ordem_pesagem_id")
            and str((ev.metadata_json or {}).get("ordem_pesagem_id")) not in canceladas_existentes
        ]
        if not ordens_pendentes:
            return []

        canceladas_agora: list[str] = []
        try:
            client = await resolve_client(self.session, str(self.tenant_id))
        except (TaraNotConfigured, Exception) as exc:
            logger.warning("Pondaxis não configurado ao cancelar pesagens do pedido {}: {}", pedido_id, exc)
            return []

        for ordem_id in dict.fromkeys(ordens_pendentes):
            try:
                await client.cancel_order(ordem_id, {"motivo": motivo[:255], "abort_in_progress": False})
                await self.registrar_evento(
                    pedido_id=pedido_id,
                    tipo_evento="PESAGEM_CANCELADA",
                    motivo=f"ORDEM:{ordem_id}",
                    observacao=motivo[:500],
                    metadata_json={"ordem_pesagem_id": ordem_id},
                    usuario_id=usuario_id,
                )
                canceladas_agora.append(ordem_id)
            except (TaraApiError, Exception) as exc:
                logger.warning(
                    "Falha ao cancelar ordem de pesagem {} no Pondaxis para pedido {}: {}",
                    ordem_id,
                    pedido_id,
                    exc,
                )
        return canceladas_agora

    async def _montar_pedido_expedicao(self, pedido: PedidoCompra) -> dict:
        """Monta payload sanitizado de um pedido para a fila da expedição."""
        itens = list(
            (
                await self.session.execute(
                    select(ItemPedidoCompra).where(ItemPedidoCompra.pedido_id == pedido.id)
                )
            )
            .scalars()
            .all()
        )
        itens_fmt = []
        deposito_nome = None
        for item in itens:
            produto = await self.session.get(Produto, item.produto_id)
            dep = await self.session.get(Deposito, item.deposito_id) if item.deposito_id else None
            if deposito_nome is None and dep is not None:
                deposito_nome = dep.nome
            itens_fmt.append(
                {
                    "id": item.id,
                    "produto_id": item.produto_id,
                    "produto_nome": produto.nome if produto else None,
                    "deposito_id": item.deposito_id,
                    "deposito_nome": dep.nome if dep else None,
                    "quantidade_solicitada": item.quantidade_solicitada,
                    "unidade": item.unidade,
                    "quantidade_recebida": item.quantidade_recebida,
                    "quantidade_recusada": float(getattr(item, "quantidade_recusada", 0.0) or 0.0),
                    "status_item": item.status_item,
                    "requer_pesagem": bool(getattr(item, "requer_pesagem", False)),
                    "peso_bruto_kg": float(item.peso_bruto_kg) if item.peso_bruto_kg is not None else None,
                    "peso_tara_kg": float(item.peso_tara_kg) if item.peso_tara_kg is not None else None,
                    "peso_liquido_kg": float(item.peso_liquido_kg) if item.peso_liquido_kg is not None else None,
                }
            )
        recebimentos = list(
            (
                await self.session.execute(
                    select(RecebimentoParcial)
                    .where(RecebimentoParcial.pedido_id == pedido.id)
                    .order_by(RecebimentoParcial.data_recebimento.desc())
                )
            )
            .scalars()
            .all()
        )
        return {
            "id": pedido.id,
            "numero": pedido.numero,
            "fornecedor_nome": pedido.fornecedor_nome,
            "deposito_nome": deposito_nome,
            "status": pedido.status,
            "peso_bruto_kg": float(pedido.peso_bruto_kg) if pedido.peso_bruto_kg is not None else None,
            "peso_tara_kg": float(pedido.peso_tara_kg) if pedido.peso_tara_kg is not None else None,
            "peso_liquido_kg": float(pedido.peso_liquido_kg) if pedido.peso_liquido_kg is not None else None,
            "data_previsao_entrega": pedido.data_previsao_entrega,
            "itens": itens_fmt,
            "recebimentos": recebimentos,
            "created_at": pedido.created_at,
            "updated_at": pedido.updated_at,
        }

    async def recusar_entrega(
        self,
        pedido_id: uuid.UUID,
        data: RecusaEntregaRequest,
        usuario_id: uuid.UUID | None = None,
    ) -> PedidoCompra:
        """Registra recusa de entrega no ato sem gerar estoque nem despesa.

        Args:
            pedido_id: ID do pedido de compra.
            data: Itens recusados e motivos.
            usuario_id: ID do usuário da expedição.

        Returns:
            PedidoCompra atualizado (mantendo saldo pendente para reenvio ou cancelamento).

        Raises:
            BusinessRuleError: Se o pedido não existir ou estiver em status terminal.
        """
        pedido = await self.session.get(PedidoCompra, pedido_id)
        if not pedido or pedido.tenant_id != self.tenant_id:
            raise BusinessRuleError("Pedido de compra não encontrado.")
        if pedido.status in {"RECEBIDO", "CANCELADO"}:
            raise BusinessRuleError(f"Não é possível registrar recusa em pedido com status {pedido.status}.")

        for recusa_item in data.itens:
            item = await self.session.get(ItemPedidoCompra, recusa_item.item_pedido_id)
            if not item or item.pedido_id != pedido.id:
                raise BusinessRuleError("Item de pedido não encontrado para recusa.")
            item.quantidade_recusada = float(getattr(item, "quantidade_recusada", 0.0) or 0.0) + float(
                recusa_item.quantidade_recusada
            )
            self.session.add(item)
            await self.registrar_evento(
                pedido_id=pedido.id,
                item_pedido_id=item.id,
                tipo_evento="RECUSA_ENTREGA",
                quantidade=float(recusa_item.quantidade_recusada),
                motivo=recusa_item.motivo,
                observacao=recusa_item.observacao or data.observacao_geral,
                usuario_id=usuario_id,
            )

        await self.session.flush()
        return pedido

    async def encerrar_saldo_pedido(
        self,
        pedido_id: uuid.UUID,
        data: EncerrarSaldoRequest,
        usuario_id: uuid.UUID | None = None,
    ) -> PedidoCompra:
        """Encerra o saldo remanescente de entregas parciais quando não haverá nova entrega."""
        pedido = await self.session.get(PedidoCompra, pedido_id)
        if not pedido or pedido.tenant_id != self.tenant_id:
            raise BusinessRuleError("Pedido de compra não encontrado.")
        if pedido.status in {"RECEBIDO", "CANCELADO"}:
            raise BusinessRuleError(f"Pedido já está em status terminal ({pedido.status}).")

        itens = list(
            (await self.session.execute(select(ItemPedidoCompra).where(ItemPedidoCompra.pedido_id == pedido.id)))
            .scalars()
            .all()
        )
        alvos = [i for i in itens if data.item_pedido_id is None or i.id == data.item_pedido_id]
        if not alvos:
            raise BusinessRuleError("Item não encontrado para encerramento de saldo.")

        for item in alvos:
            if item.status_item in {"PENDENTE", "PARCIAL"}:
                saldo_encerrado = max(0.0, float(item.quantidade_solicitada) - float(item.quantidade_recebida or 0.0))
                item.status_item = "ENCERRADO"
                self.session.add(item)
                await self.registrar_evento(
                    pedido_id=pedido.id,
                    item_pedido_id=item.id,
                    tipo_evento="ENCERRAMENTO_SALDO",
                    quantidade=saldo_encerrado,
                    motivo="SALDO_ENCERRADO",
                    observacao=data.motivo,
                    usuario_id=usuario_id,
                )

        if all(i.status_item in {"COMPLETO", "ENCERRADO", "CANCELADO"} for i in itens):
            algum_recebido = any(float(i.quantidade_recebida or 0.0) > 0 for i in itens)
            pedido.status = "RECEBIDO" if algum_recebido else "CANCELADO"
            self.session.add(pedido)
        await self.session.flush()
        return pedido

    async def fechar_fiscal_recebimento(
        self,
        recebimento_id: uuid.UUID,
        data: FechamentoFiscalRequest,
        usuario_id: uuid.UUID | None = None,
    ) -> RecebimentoParcial:
        """Valida NF e preços reais de uma conferência da expedição e gera a Despesa financeira."""
        from operacional.services.compras_service import ComprasService

        recebimento = await self.session.get(RecebimentoParcial, recebimento_id)
        if not recebimento:
            raise BusinessRuleError("Recebimento não encontrado.")
        pedido = await self.session.get(PedidoCompra, recebimento.pedido_id)
        if not pedido or pedido.tenant_id != self.tenant_id:
            raise BusinessRuleError("Pedido do recebimento não encontrado.")
        if recebimento.status_conferencia == "FECHADO":
            return recebimento
        if recebimento.status_conferencia == "ESTORNADO":
            raise BusinessRuleError("Não é possível fechar fiscalmente um recebimento estornado.")

        if data.numero_nf is not None:
            recebimento.numero_nf = data.numero_nf
        if data.chave_nfe is not None:
            recebimento.chave_nfe = data.chave_nfe
        if data.itens:
            await self._aplicar_precos_fechamento(recebimento.id, data.itens)

        recebimento.status_conferencia = "FECHADO"
        recebimento.fechado_fiscal_por_id = usuario_id
        recebimento.fechado_fiscal_em = datetime.now(timezone.utc)
        self.session.add(recebimento)
        await self.session.flush()

        compras_svc = ComprasService(self.session, self.tenant_id)
        await compras_svc._garantir_despesa_financeira_compra(pedido, recebimento=recebimento)
        await self.registrar_evento(
            pedido_id=pedido.id,
            recebimento_id=recebimento.id,
            tipo_evento="FECHAMENTO_FISCAL",
            motivo=f"NF {recebimento.numero_nf}" if recebimento.numero_nf else "FECHAMENTO_FISCAL",
            observacao=data.observacoes,
            usuario_id=usuario_id,
        )
        return recebimento

    async def _aplicar_precos_fechamento(self, recebimento_id: uuid.UUID, itens_preco: list) -> None:
        """Atualiza preco_real_unitario nos itens do recebimento e do pedido."""
        mapa = {item.item_pedido_id: item.preco_real_unitario for item in itens_preco}
        rec_itens = list(
            (await self.session.execute(select(ItemRecebimento).where(ItemRecebimento.recebimento_id == recebimento_id)))
            .scalars()
            .all()
        )
        for rec_item in rec_itens:
            if rec_item.item_pedido_id in mapa:
                novo_preco = float(mapa[rec_item.item_pedido_id])
                rec_item.preco_real_unitario = novo_preco
                self.session.add(rec_item)
                item_pedido = await self.session.get(ItemPedidoCompra, rec_item.item_pedido_id)
                if item_pedido:
                    item_pedido.preco_real_unitario = novo_preco
                    self.session.add(item_pedido)

    async def criar_devolucao(
        self,
        data: DevolucaoCreate,
        usuario_id: uuid.UUID | None = None,
    ) -> DevolucaoFornecedor:
        """Cria uma solicitação de devolução ao fornecedor."""
        devolucao = DevolucaoFornecedor(
            tenant_id=self.tenant_id,
            fornecedor_id=data.fornecedor_id,
            pedido_id=data.pedido_id,
            motivo=data.motivo,
            observacoes=data.observacoes,
            status="ABERTA",
        )
        self.session.add(devolucao)
        await self.session.flush()

        for item_data in data.itens:
            item_dev = ItemDevolucao(
                devolucao_id=devolucao.id,
                produto_id=item_data.produto_id,
                deposito_origem_id=item_data.deposito_origem_id,
                lote_id=item_data.lote_id,
                quantidade=item_data.quantidade,
                custo_unitario=item_data.custo_unitario,
            )
            self.session.add(item_dev)

        if data.pedido_id is not None:
            await self.registrar_evento(
                pedido_id=data.pedido_id,
                devolucao_id=devolucao.id,
                tipo_evento="DEVOLUCAO",
                quantidade=sum(float(i.quantidade) for i in data.itens),
                motivo=data.motivo,
                observacao=data.observacoes,
                usuario_id=usuario_id,
            )
        await self.session.flush()
        return devolucao

    async def ajustar_financeiro_devolucao(
        self,
        devolucao: DevolucaoFornecedor,
        valor_devolvido: float,
        usuario_id: uuid.UUID | None = None,
    ) -> dict:
        """Abate proporcionalmente despesas em aberto do pedido ou registra crédito."""
        if devolucao.pedido_id is None or valor_devolvido <= 0:
            return {"tipo": "SEM_AJUSTE", "valor": 0.0}

        recebimento_ids = list(
            (
                await self.session.execute(
                    select(RecebimentoParcial.id).where(RecebimentoParcial.pedido_id == devolucao.pedido_id)
                )
            )
            .scalars()
            .all()
        )
        origens = [devolucao.pedido_id, *recebimento_ids]
        despesas = list(
            (
                await self.session.execute(
                    select(Despesa).where(
                        Despesa.tenant_id == self.tenant_id,
                        Despesa.origem_tipo == "COMPRA",
                        Despesa.origem_id.in_(origens),
                        Despesa.ativo == True,
                    )
                )
            )
            .scalars()
            .all()
        )
        restante = float(valor_devolvido)
        abatido = 0.0
        for despesa in despesas:
            if restante <= 0:
                break
            if despesa.status in {"A_PAGAR", "ABERTO", "PENDENTE", "VENCIDO", "ATRASADO"}:
                valor_atual = float(despesa.valor_total or 0.0)
                desconto = min(valor_atual, restante)
                despesa.valor_total = round(valor_atual - desconto, 2)
                if despesa.valor_total <= 0.01:
                    despesa.valor_total = 0.0
                    despesa.status = "CANCELADO"
                    despesa.ativo = False
                self.session.add(despesa)
                abatido += desconto
                restante -= desconto

        resultado = {
            "tipo": "ABATIMENTO_DESPESA" if abatido > 0 else "CREDITO_FORNECEDOR",
            "valor_devolvido": round(valor_devolvido, 2),
            "valor_abatido": round(abatido, 2),
            "credito_fornecedor": round(max(0.0, restante), 2),
        }
        await self.registrar_evento(
            pedido_id=devolucao.pedido_id,
            devolucao_id=devolucao.id,
            tipo_evento="DEVOLUCAO",
            quantidade=None,
            motivo="AJUSTE_FINANCEIRO_DEVOLUCAO",
            metadata_json=resultado,
            usuario_id=usuario_id,
        )
        return resultado
