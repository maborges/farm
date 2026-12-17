"""Serviço de eventos de recebimento, conferência de expedição, recusa, fechamento fiscal e devolução de compras."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select, text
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
    DevolucaoRegistrarNfRequest,
    EncerrarSaldoRequest,
    FechamentoFiscalRequest,
    RecusaEntregaRequest,
)

_PONDAXIS_STATUS_CANCELADO = {"CANCELADA", "CANCELADO", "CANCELED", "CANCELLED", "ABORTADA", "ABORTADO"}
_PONDAXIS_STATUS_ABERTO = {"ABERTA", "ABERTO", "PENDENTE", "AGENDADA", "EM_PESAGEM", "EM_ANDAMENTO", "EM_EXECUCAO"}
_PONDAXIS_STATUS_CONCLUIDO = {"CONCLUIDA", "CONCLUIDO", "COMPLETED", "FINALIZADA", "FINALIZADO", "ENCERRADA", "ENCERRADO"}


def _pondaxis_order_status(order: object) -> str:
    if not isinstance(order, dict):
        return ""
    value = order.get("status")
    if not value:
        for key in ("order", "data", "item"):
            nested = order.get(key)
            if isinstance(nested, dict) and nested.get("status"):
                value = nested["status"]
                break
    return str(value or "").strip().upper()


def converter_quantidade_para_kg(
    quantidade: float,
    unidade: str | None,
    qtd_conteudo: float | None = None,
) -> float | None:
    """Converte quantidade na unidade do item para quilogramas quando aplicável.

    Args:
        quantidade: Quantidade na unidade de origem.
        unidade: Unidade de medida (KG, TON, T, TONELADA, SC, SACA, SACAS).
        qtd_conteudo: Peso em kg por unidade (ex.: 60.0 para saca).
    Return:
        Valor em kg ou None se a unidade não for conversível em peso.
    """
    u = (unidade or "KG").strip().upper()
    if u in {"KG", "QUILO", "QUILOGRAMA", "QUILOGRAMAS"}:
        return float(quantidade)
    if u in {"TON", "T", "TONELADA", "TONELADAS"}:
        return float(quantidade) * 1000.0
    if u in {"SC", "SACA", "SACAS", "SACA_60KG"}:
        fator = float(qtd_conteudo) if qtd_conteudo and float(qtd_conteudo) > 0 else 60.0
        return float(quantidade) * fator
    return None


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
            ordem_pesagem_id=(metadata_json or {}).get("ordem_pesagem_id") if tipo_evento == "PESAGEM_VINCULADA" and item_pedido_id else None,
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

    async def listar_ordens_pesagem_abertas(
        self,
        pedido_id: uuid.UUID,
        item_pedido_id: uuid.UUID | None = None,
    ) -> list[dict]:
        """Retorna metadados das solicitações de pesagem ainda aguardando retorno ou cancelamento."""
        eventos = await self.listar_eventos_pedido(pedido_id)
        solicitacoes: dict[str, dict] = {}
        encerradas_ids: set[str] = set()
        for ev in eventos:
            if item_pedido_id is not None and ev.item_pedido_id is not None and ev.item_pedido_id != item_pedido_id:
                continue
            if ev.tipo_evento == "PESAGEM_SOLICITADA":
                ordem_id = str((ev.metadata_json or {}).get("ordem_pesagem_id") or "")
                # Compatibilidade com eventos legados que não tinham ID externo.
                if not ordem_id:
                    ordem_id = "__LEGACY__"
                solicitacoes[ordem_id] = {
                    "ordem_pesagem_id": ordem_id,
                    "placa": (ev.metadata_json or {}).get("placa"),
                    "fracionado": bool((ev.metadata_json or {}).get("fracionado")),
                    "peso_previsto_kg": (ev.metadata_json or {}).get("peso_previsto_kg"),
                }
                encerradas_ids.discard(ordem_id)
            elif ev.tipo_evento == "PESAGEM_REABERTA":
                ordem_id = str((ev.metadata_json or {}).get("ordem_pesagem_id") or "")
                if ordem_id:
                    encerradas_ids.discard(ordem_id)
            elif ev.tipo_evento == "PESAGEM_VINCULADA":
                ordem_id = str((ev.metadata_json or {}).get("ordem_pesagem_id") or "")
                if ordem_id:
                    encerradas_ids.add(ordem_id)
                else:
                    # Evento legado sem ID só pode fechar a única ordem em aberto.
                    ids_abertos = set(solicitacoes) - encerradas_ids
                    if len(ids_abertos) == 1:
                        encerradas_ids.update(ids_abertos)
            elif ev.tipo_evento == "PESAGEM_CANCELADA":
                ordem_id = str((ev.metadata_json or {}).get("ordem_pesagem_id") or "")
                if ordem_id:
                    encerradas_ids.add(ordem_id)
                else:
                    encerradas_ids.update(solicitacoes)
        return [solicitacao for ordem_id, solicitacao in solicitacoes.items() if ordem_id not in encerradas_ids]

    async def tem_pesagem_aberta(
        self,
        pedido_id: uuid.UUID,
        item_pedido_id: uuid.UUID | None = None,
    ) -> bool:
        """Retorna True se houver solicitação de pesagem aguardando retorno ou cancelamento."""
        return len(await self.listar_ordens_pesagem_abertas(pedido_id, item_pedido_id=item_pedido_id)) > 0

    async def validar_nova_solicitacao_pesagem(
        self,
        pedido: PedidoCompra,
        *,
        item_pedido_id: uuid.UUID | None = None,
        placa: str | None = None,
        fracionado: bool = False,
        peso_previsto_kg: float | None = None,
        reconciliar_pondaxis: bool = True,
    ) -> None:
        """Valida se uma nova solicitação de pesagem pode ser criada para o pedido/item."""
        if reconciliar_pondaxis:
            await self._reconciliar_ordens_canceladas_pondaxis(pedido)
        abertas = await self.listar_ordens_pesagem_abertas(pedido.id, item_pedido_id=item_pedido_id)
        placa_norm = placa.strip().upper() if placa and placa.strip() else None

        itens = list(
            (await self.session.execute(select(ItemPedidoCompra).where(ItemPedidoCompra.pedido_id == pedido.id)))
            .scalars()
            .all()
        )
        from core.cadastros.produtos.models import Produto

        itens_alvo = [i for i in itens if item_pedido_id is None or i.id == item_pedido_id]
        prod_ids = [i.produto_id for i in itens_alvo if getattr(i, "produto_id", None)]
        qtd_conteudo_map: dict[uuid.UUID, float | None] = {}
        if prod_ids:
            prod_rows = (
                await self.session.execute(
                    select(Produto.id, Produto.qtd_conteudo).where(Produto.id.in_(prod_ids))
                )
            ).all()
            qtd_conteudo_map = {pid: qc for pid, qc in prod_rows}

        saldos_kg = [
            converter_quantidade_para_kg(
                max(0.0, float(i.quantidade_solicitada or 0.0) - float(i.quantidade_recebida or 0.0)),
                getattr(i, "unidade", "KG"),
                qtd_conteudo_map.get(getattr(i, "produto_id", None)),
            )
            for i in itens_alvo
        ]
        saldo_pendente = sum(s for s in saldos_kg if s is not None) if all(s is not None for s in saldos_kg) else 0.0
        peso_retornado = (
            float(itens_alvo[0].peso_liquido_kg)
            if item_pedido_id is not None and itens_alvo and itens_alvo[0].peso_liquido_kg is not None
            else float(pedido.peso_liquido_kg)
            if item_pedido_id is None and pedido.peso_liquido_kg is not None
            else 0.0
        )

        if not abertas and not fracionado and saldo_pendente > 0 and peso_retornado >= saldo_pendente:
            raise BusinessRuleError(
                "A pesagem já atingiu 100% do saldo pendente. Conclua o recebimento antes de nova solicitação."
            )

        if not placa_norm and not fracionado:
            if abertas:
                raise BusinessRuleError(
                    "Já existe uma solicitação de pesagem em aberto aguardando retorno da balança. "
                    "Informe a placa ou marque carga fracionada para programar outro veículo."
                )
            return

        if placa_norm and any((a.get("placa") or "").upper() == placa_norm for a in abertas):
            raise BusinessRuleError(f"Já existe uma solicitação de pesagem em aberto para a placa {placa_norm}.")

        if peso_previsto_kg is not None and saldo_pendente > 0:
            soma_prevista = sum(float(a.get("peso_previsto_kg") or 0.0) for a in abertas) + float(peso_previsto_kg)
            if soma_prevista > saldo_pendente + 1e-6:
                raise BusinessRuleError(
                    f"A soma dos pesos previstos ({soma_prevista:.2f}) excede o saldo pendente ({saldo_pendente:.2f})."
                )

    async def _reconciliar_ordens_canceladas_pondaxis(self, pedido: PedidoCompra) -> None:
        """Marca como encerradas localmente ordens canceladas diretamente no Pondaxis."""
        pedido_id = pedido.id
        eventos = await self.listar_eventos_pedido(pedido_id)
        estado_local: dict[str, str] = {}
        for ev in eventos:
            ordem_id = str((ev.metadata_json or {}).get("ordem_pesagem_id") or "")
            if not ordem_id:
                continue
            if ev.tipo_evento == "PESAGEM_SOLICITADA":
                estado_local[ordem_id] = "ABERTA"
            elif ev.tipo_evento == "PESAGEM_CANCELADA":
                estado_local[ordem_id] = "CANCELADA"
            elif ev.tipo_evento == "PESAGEM_REABERTA":
                estado_local[ordem_id] = "ABERTA"
            elif ev.tipo_evento == "PESAGEM_VINCULADA":
                estado_local[ordem_id] = "VINCULADA"
        pendentes = list(dict.fromkeys(
            str((ev.metadata_json or {}).get("ordem_pesagem_id"))
            for ev in eventos
            if ev.tipo_evento == "PESAGEM_SOLICITADA"
            and (ev.metadata_json or {}).get("ordem_pesagem_id")
        ))
        if not pendentes:
            return

        from integracoes.tara.service import resolve_client

        try:
            client = await resolve_client(self.session, str(self.tenant_id))
        except Exception as exc:
            raise BusinessRuleError(
                "Não foi possível consultar a balança para confirmar as solicitações existentes. Tente novamente."
            ) from exc

        # resolve_client faz rollback antes das chamadas HTTP, então restaura o
        # escopo RLS e recarrega o pedido expirado pela sessão assíncrona.
        await self.session.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(self.tenant_id)},
        )
        await self.session.refresh(pedido)

        for ordem_id in pendentes:
            try:
                ordem = await client.get_order(ordem_id)
            except Exception as exc:
                raise BusinessRuleError(
                    "Não foi possível confirmar o status da pesagem na balança. Tente novamente antes de criar outra solicitação."
                ) from exc
            status = _pondaxis_order_status(ordem)
            if status in _PONDAXIS_STATUS_CANCELADO:
                if estado_local.get(ordem_id) != "CANCELADA":
                    await self.registrar_evento(
                        pedido_id=pedido_id,
                        tipo_evento="PESAGEM_CANCELADA",
                        motivo=f"ORDEM:{ordem_id}",
                        observacao="Cancelamento sincronizado do Pondaxis",
                        metadata_json={"ordem_pesagem_id": ordem_id},
                    )
            elif status in _PONDAXIS_STATUS_ABERTO:
                if estado_local.get(ordem_id) == "CANCELADA":
                    await self.registrar_evento(
                        pedido_id=pedido_id,
                        tipo_evento="PESAGEM_REABERTA",
                        motivo=f"ORDEM:{ordem_id}",
                        observacao="A ordem permanece aberta na balança; cancelamento local não confirmado.",
                        metadata_json={"ordem_pesagem_id": ordem_id, "status_pondaxis": status or None},
                    )
            elif status in _PONDAXIS_STATUS_CONCLUIDO:
                if estado_local.get(ordem_id) != "VINCULADA":
                    await self.registrar_evento(
                        pedido_id=pedido_id,
                        tipo_evento="PESAGEM_VINCULADA",
                        motivo=f"ORDEM:{ordem_id}",
                        observacao="Conclusão sincronizada do Pondaxis",
                        metadata_json={"ordem_pesagem_id": ordem_id},
                    )
            else:
                raise BusinessRuleError(
                    "A balança retornou um status que o DeepFarms não reconheceu. Verifique a ordem antes de reenviar."
                )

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
            montado = await self._montar_pedido_expedicao(pedido)
            if montado is not None:
                resultado.append(montado)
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
        falhas: list[dict[str, str]] | None = None,
    ) -> list[str]:
        """Cancela no Pondaxis todas as ordens de pesagem abertas vinculadas ao pedido."""
        from loguru import logger
        from integracoes.tara.client import TaraApiError
        from integracoes.tara.service import TaraNotConfigured, resolve_client

        eventos = await self.listar_eventos_pedido(pedido_id)
        estado_local: dict[str, str] = {}
        for ev in eventos:
            ordem_id = str((ev.metadata_json or {}).get("ordem_pesagem_id") or "")
            if not ordem_id:
                continue
            if ev.tipo_evento == "PESAGEM_SOLICITADA":
                estado_local[ordem_id] = "ABERTA"
            elif ev.tipo_evento == "PESAGEM_CANCELADA":
                estado_local[ordem_id] = "CANCELADA"
            elif ev.tipo_evento == "PESAGEM_REABERTA":
                estado_local[ordem_id] = "ABERTA"
            elif ev.tipo_evento == "PESAGEM_VINCULADA":
                estado_local[ordem_id] = "VINCULADA"
        ordens_pendentes = [
            str((ev.metadata_json or {}).get("ordem_pesagem_id"))
            for ev in eventos
            if ev.tipo_evento == "PESAGEM_SOLICITADA"
            and (ev.metadata_json or {}).get("ordem_pesagem_id")
            and estado_local.get(str((ev.metadata_json or {}).get("ordem_pesagem_id"))) == "ABERTA"
        ]
        if not ordens_pendentes:
            return []

        canceladas_agora: list[str] = []
        try:
            client = await resolve_client(self.session, str(self.tenant_id))
        except (TaraNotConfigured, Exception) as exc:
            logger.warning("Pondaxis não configurado ao cancelar pesagens do pedido {}: {}", pedido_id, exc)
            if falhas is not None:
                falhas.append({"ordem_pesagem_id": "", "erro": str(exc)})
            return []

        # resolve_client encerra a transação antes da chamada HTTP; restaure o
        # tenant no novo contexto antes de persistir os eventos de cancelamento.
        await self.session.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(self.tenant_id)},
        )

        for ordem_id in dict.fromkeys(ordens_pendentes):
            try:
                ordem = await client.get_order(ordem_id)
                status_atual = _pondaxis_order_status(ordem)
                if status_atual not in _PONDAXIS_STATUS_CANCELADO:
                    if status_atual in _PONDAXIS_STATUS_CONCLUIDO:
                        raise RuntimeError("Esta pesagem já foi concluída e não pode ser cancelada.")
                    resultado_cancelamento = await client.cancel_order(
                        ordem_id,
                        {"motivo": motivo[:255], "abort_in_progress": True},
                    )
                    status_atual = _pondaxis_order_status(resultado_cancelamento)
                    if status_atual not in _PONDAXIS_STATUS_CANCELADO:
                        ordem = await client.get_order(ordem_id)
                        status_atual = _pondaxis_order_status(ordem)
                    if status_atual not in _PONDAXIS_STATUS_CANCELADO:
                        raise RuntimeError("A balança não confirmou o cancelamento da pesagem.")
                if estado_local.get(ordem_id) != "CANCELADA":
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
                if falhas is not None:
                    falhas.append({"ordem_pesagem_id": ordem_id, "erro": str(exc)})
        return canceladas_agora

    async def _montar_pedido_expedicao(self, pedido: PedidoCompra) -> dict | None:
        """Monta payload sanitizado de um pedido para a fila da expedição (omite pedidos 100% de serviço)."""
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
        tem_item_fisico = False
        for item in itens:
            produto = await self.session.get(Produto, item.produto_id)
            if produto is None or produto.tipo != "SERVICO":
                tem_item_fisico = True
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
        if itens and not tem_item_fisico:
            return None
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

        devolucao_pendente_id: uuid.UUID | None = None
        precisa_nf = bool(
            data.exige_nf_devolucao or data.numero_nf_origem or data.chave_nfe_origem
        )
        itens_recusados_objs: list[tuple[ItemPedidoCompra, object]] = []

        for recusa_item in data.itens:
            item = await self.session.get(ItemPedidoCompra, recusa_item.item_pedido_id)
            if not item or item.pedido_id != pedido.id:
                raise BusinessRuleError("Item de pedido não encontrado para recusa.")
            item.quantidade_recusada = float(getattr(item, "quantidade_recusada", 0.0) or 0.0) + float(
                recusa_item.quantidade_recusada
            )
            self.session.add(item)
            itens_recusados_objs.append((item, recusa_item))

        if precisa_nf and pedido.fornecedor_id is not None:
            motivo_principal = str(data.itens[0].motivo)
            obs_nf = f"Recusa em NF {data.numero_nf_origem or 's/n'}"
            if data.observacao_geral:
                obs_nf = f"{obs_nf} — {data.observacao_geral}"
            devolucao_fiscal = DevolucaoFornecedor(
                tenant_id=self.tenant_id,
                fornecedor_id=pedido.fornecedor_id,
                pedido_id=pedido.id,
                motivo=motivo_principal,
                status="PENDENTE_NF",
                tipo_origem="RECUSA_PARCIAL_NF",
                chave_nfe_origem=data.chave_nfe_origem,
                observacoes=obs_nf[:500],
            )
            self.session.add(devolucao_fiscal)
            await self.session.flush()
            devolucao_pendente_id = devolucao_fiscal.id
            for item_obj, recusa_item in itens_recusados_objs:
                if item_obj.deposito_id is not None:
                    self.session.add(
                        ItemDevolucao(
                            devolucao_id=devolucao_fiscal.id,
                            produto_id=item_obj.produto_id,
                            deposito_origem_id=item_obj.deposito_id,
                            quantidade=float(recusa_item.quantidade_recusada),
                            custo_unitario=float(item_obj.preco_estimado_unitario or 0.0),
                        )
                    )

        for item, recusa_item in itens_recusados_objs:
            await self.registrar_evento(
                pedido_id=pedido.id,
                item_pedido_id=item.id,
                devolucao_id=devolucao_pendente_id,
                tipo_evento="RECUSA_ENTREGA",
                quantidade=float(recusa_item.quantidade_recusada),
                motivo=recusa_item.motivo,
                observacao=recusa_item.observacao or data.observacao_geral,
                metadata_json=(
                    {
                        "exige_nf_devolucao": True,
                        "numero_nf_origem": data.numero_nf_origem,
                        "chave_nfe_origem": data.chave_nfe_origem,
                    }
                    if precisa_nf
                    else None
                ),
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

    async def listar_devolucoes(self, pendente_nf: bool = False) -> list[dict]:
        """Lista devoluções ao fornecedor, podendo filtrar as pendentes de NF-e de devolução."""
        stmt = (
            select(DevolucaoFornecedor)
            .where(DevolucaoFornecedor.tenant_id == self.tenant_id)
            .order_by(DevolucaoFornecedor.data_devolucao.desc())
        )
        if pendente_nf:
            stmt = stmt.where(
                DevolucaoFornecedor.numero_nf_devolucao.is_(None),
                DevolucaoFornecedor.status != "RECUSADA",
            )
        devs = list((await self.session.execute(stmt)).scalars().all())
        resultado: list[dict] = []
        for dev in devs:
            pedido = await self.session.get(PedidoCompra, dev.pedido_id) if dev.pedido_id else None
            itens_dev = list(
                (
                    await self.session.execute(
                        select(ItemDevolucao).where(ItemDevolucao.devolucao_id == dev.id)
                    )
                )
                .scalars()
                .all()
            )
            itens_fmt = []
            for item_d in itens_dev:
                prod = await self.session.get(Produto, item_d.produto_id)
                itens_fmt.append(
                    {
                        "id": item_d.id,
                        "produto_id": item_d.produto_id,
                        "produto_nome": prod.nome if prod else None,
                        "deposito_origem_id": item_d.deposito_origem_id,
                        "quantidade": item_d.quantidade,
                        "custo_unitario": item_d.custo_unitario,
                        "lote_id": item_d.lote_id,
                    }
                )
            resultado.append(
                {
                    "id": dev.id,
                    "tenant_id": dev.tenant_id,
                    "fornecedor_id": dev.fornecedor_id,
                    "fornecedor_nome": pedido.fornecedor_nome if pedido else None,
                    "pedido_id": dev.pedido_id,
                    "pedido_numero": pedido.numero if pedido else None,
                    "data_devolucao": dev.data_devolucao,
                    "motivo": dev.motivo,
                    "status": dev.status,
                    "tipo_origem": getattr(dev, "tipo_origem", "POS_ENTRADA"),
                    "chave_nfe_origem": getattr(dev, "chave_nfe_origem", None),
                    "numero_nf_devolucao": dev.numero_nf_devolucao,
                    "chave_nfe_devolucao": getattr(dev, "chave_nfe_devolucao", None),
                    "data_emissao_nf_devolucao": getattr(dev, "data_emissao_nf_devolucao", None),
                    "observacoes": dev.observacoes,
                    "itens": itens_fmt,
                }
            )
        return resultado

    async def registrar_nf_devolucao(
        self,
        devolucao_id: uuid.UUID,
        data: DevolucaoRegistrarNfRequest,
        usuario_id: uuid.UUID | None = None,
    ) -> DevolucaoFornecedor:
        """Registra os dados da NF-e de devolução emitida em emissor fiscal externo."""
        devolucao = await self.session.get(DevolucaoFornecedor, devolucao_id)
        if not devolucao or devolucao.tenant_id != self.tenant_id:
            raise BusinessRuleError("Devolução não encontrada.")

        devolucao.numero_nf_devolucao = data.numero_nf_devolucao.strip()
        devolucao.chave_nfe_devolucao = data.chave_nfe_devolucao.strip() if data.chave_nfe_devolucao else None
        devolucao.data_emissao_nf_devolucao = data.data_emissao_nf_devolucao or datetime.now(timezone.utc)
        if data.observacoes:
            devolucao.observacoes = data.observacoes.strip()
        if devolucao.status == "PENDENTE_NF" and getattr(devolucao, "tipo_origem", "POS_ENTRADA") == "RECUSA_PARCIAL_NF":
            devolucao.status = "CONCLUIDA"

        self.session.add(devolucao)
        if devolucao.pedido_id is not None:
            await self.registrar_evento(
                pedido_id=devolucao.pedido_id,
                devolucao_id=devolucao.id,
                tipo_evento="DEVOLUCAO",
                motivo="NF_DEVOLUCAO_REGISTRADA",
                observacao=f"NF-e Devolução {devolucao.numero_nf_devolucao}",
                metadata_json={
                    "numero_nf_devolucao": devolucao.numero_nf_devolucao,
                    "chave_nfe_devolucao": devolucao.chave_nfe_devolucao,
                },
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
