from __future__ import annotations

import uuid
from time import perf_counter

from loguru import logger
from sqlalchemy import select, text

from core.exceptions import EntityNotFoundError
from events.base import DomainEvent, EventSubscriber, EventSubscriberResult
from events.registry import register_event_subscriber

from operacional.services.compras_service import ComprasService
from operacional.models.compras import ItemPedidoCompra, PedidoCompra
from operacional.services.compras_recebimento_service import ComprasRecebimentoService
from integracoes.balanca.events import (
    BALANCA_COMPLETED_EVENT,
    BALANCA_ORDER_CANCELED_EVENT,
    BALANCA_ORDER_REOPENED_EVENT,
    BALANCA_STEP_REGISTERED_EVENT,
    completed_weighing_metadata,
    completed_weighing_weights,
)


@register_event_subscriber
class ComprasBalancaEventSubscriber(EventSubscriber):
    """Reage a 'balanca.pesagem.concluida' quando origem_tipo=COMPRA — grava o
    peso oficial medido na balança em PedidoCompra. Não confundir com
    `quantidade_recebida` (unidade do item) — peso é informativo/confirmatório,
    o recebimento em si (`receber_pedido`) continua manual."""

    subscriber_name = "compras-balanca"
    event_types = (
        "balanca.pesagem.concluida",
        BALANCA_COMPLETED_EVENT,
        BALANCA_ORDER_CANCELED_EVENT,
        BALANCA_ORDER_REOPENED_EVENT,
        "balanca.pesagem.etapa_registrada",
        BALANCA_STEP_REGISTERED_EVENT,
    )

    async def handle(self, event: DomainEvent) -> EventSubscriberResult:
        started = perf_counter()

        metadata = completed_weighing_metadata(event)
        origem_tipo = metadata.get("origem_tipo")
        if origem_tipo not in ("COMPRA", "COMPRA_ITEM"):
            return self._result(event, "ignored", started, ignored=1, reason="origem_tipo != COMPRA")

        origem_id = metadata.get("origem_id")
        if not origem_id:
            return self._result(event, "ignored", started, ignored=1, reason="sem origem_id")

        if self.session is None:
            raise ValueError("session must be provided for ComprasBalancaEventSubscriber")

        await self._set_rls_context(event)

        if event.event_type == BALANCA_ORDER_CANCELED_EVENT:
            order_id = metadata.get("ordem_pesagem_id") or (
                str(event.entity_id) if event.event_type == BALANCA_ORDER_CANCELED_EVENT and event.entity_id else None
            )
            if not order_id:
                return self._result(event, "failed", started, errors=1, reason="cancelamento sem ordem_pesagem_id")
            item_id = uuid.UUID(origem_id) if origem_tipo == "COMPRA_ITEM" else None
            if item_id:
                pedido_id = (
                    await self.session.execute(
                        select(ItemPedidoCompra.pedido_id).where(ItemPedidoCompra.id == item_id)
                    )
                ).scalar_one_or_none()
                if not pedido_id:
                    return self._result(event, "ignored", started, ignored=1, reason="item de compra não encontrado")
            else:
                pedido_id = uuid.UUID(origem_id)
            await ComprasRecebimentoService(self.session, event.tenant_id).registrar_evento(
                pedido_id=pedido_id,
                item_pedido_id=item_id,
                tipo_evento="PESAGEM_CANCELADA",
                motivo=f"ORDEM:{order_id}",
                observacao="Cancelamento recebido da balança.",
                metadata_json={"ordem_pesagem_id": str(order_id), "webhook_event_id": str(event.event_id)},
            )
            return self._result(event, "processed", started, updated=1)

        if event.event_type == BALANCA_ORDER_REOPENED_EVENT:
            order_id = metadata.get("ordem_pesagem_id") or str(event.entity_id or "")
            if not order_id:
                return self._result(event, "ignored", started, ignored=1, reason="sem ordem_pesagem_id")
            item_id = uuid.UUID(origem_id) if origem_tipo == "COMPRA_ITEM" else None
            pedido_id = (await self.session.execute(select(ItemPedidoCompra.pedido_id).join(
                PedidoCompra, ItemPedidoCompra.pedido_id == PedidoCompra.id,
            ).where(ItemPedidoCompra.id == item_id, PedidoCompra.tenant_id == event.tenant_id
            ))).scalar_one_or_none() if item_id else uuid.UUID(origem_id)
            if not pedido_id:
                return self._result(event, "ignored", started, ignored=1, reason="item de compra não encontrado")
            rec = ComprasRecebimentoService(self.session, event.tenant_id)
            eventos = await rec.listar_eventos_pedido(pedido_id)
            versao = int(metadata.get("reabertura_versao") or 0)
            if any((e.metadata_json or {}).get("webhook_event_id") == str(event.event_id) for e in eventos):
                return self._result(event, "ignored", started, ignored=1, reason="replay de reabertura")
            maior = max((int((e.metadata_json or {}).get("reabertura_versao") or 0) for e in eventos
                         if str((e.metadata_json or {}).get("ordem_pesagem_id") or "") == str(order_id)), default=0)
            if versao <= maior:
                return self._result(event, "ignored", started, ignored=1, reason="versão de reabertura já processada")
            await rec.registrar_evento(pedido_id=pedido_id, item_pedido_id=item_id, tipo_evento="PESAGEM_REABERTA",
                motivo=f"ORDEM:{order_id}", metadata_json={"ordem_pesagem_id": str(order_id),
                "webhook_event_id": str(event.event_id), "reabertura_versao": versao,
                "status": "PENDENTE"})
            return self._result(event, "processed", started, updated=1)

        dados_captura = metadata.get("dados_captura") or {}
        is_step_event = event.event_type in ("balanca.pesagem.etapa_registrada", BALANCA_STEP_REGISTERED_EVENT)
        svc = ComprasService(self.session, event.tenant_id)

        if is_step_event:
            if not isinstance(dados_captura, dict) or not dados_captura:
                return self._result(event, "ignored", started, ignored=1, reason="etapa sem dados_captura")
            etapa = metadata.get("etapa")
            ordem_id = metadata.get("ordem_pesagem_id")
            try:
                if origem_tipo == "COMPRA_ITEM":
                    await svc.registrar_captura_etapa_balanca_item(
                        uuid.UUID(origem_id), dados_captura, etapa=etapa, ordem_pesagem_id=ordem_id
                    )
                else:
                    await svc.registrar_captura_etapa_balanca(
                        uuid.UUID(origem_id), dados_captura, etapa=etapa, ordem_pesagem_id=ordem_id
                    )
            except EntityNotFoundError:
                return self._result(event, "ignored", started, ignored=1, reason="pedido não encontrado")
            return self._result(event, "processed", started, updated=1)

        try:
            peso_bruto, peso_tara, peso_liquido = completed_weighing_weights(metadata)
        except (KeyError, ValueError, ArithmeticError) as exc:
            return self._result(event, "failed", started, errors=1, reason=f"payload inválido: {exc}")

        try:
            if origem_tipo == "COMPRA_ITEM":
                if dados_captura:
                    await svc.atualizar_peso_balanca_item(
                        uuid.UUID(origem_id), float(peso_bruto), float(peso_tara) if peso_tara is not None else None,
                        dados_captura=dados_captura, ordem_pesagem_id=metadata.get("ordem_pesagem_id"), peso_liquido_kg=float(peso_liquido)
                    )
                else:
                    await svc.atualizar_peso_balanca_item(
                        uuid.UUID(origem_id), float(peso_bruto), float(peso_tara) if peso_tara is not None else None,
                        ordem_pesagem_id=metadata.get("ordem_pesagem_id"), peso_liquido_kg=float(peso_liquido)
                    )
            else:
                if dados_captura:
                    await svc.atualizar_peso_balanca(
                        uuid.UUID(origem_id), float(peso_bruto), float(peso_tara) if peso_tara is not None else None,
                        dados_captura=dados_captura, ordem_pesagem_id=metadata.get("ordem_pesagem_id"), peso_liquido_kg=float(peso_liquido)
                    )
                else:
                    await svc.atualizar_peso_balanca(
                        uuid.UUID(origem_id), float(peso_bruto), float(peso_tara) if peso_tara is not None else None,
                        ordem_pesagem_id=metadata.get("ordem_pesagem_id"), peso_liquido_kg=float(peso_liquido)
                    )
        except EntityNotFoundError:
            return self._result(event, "ignored", started, ignored=1, reason="pedido não encontrado")

        return self._result(event, "processed", started, updated=1)

    async def _set_rls_context(self, event: DomainEvent) -> None:
        if self.session is None:
            return
        await self.session.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(event.tenant_id)},
        )

    def _result(
        self,
        event: DomainEvent,
        status: str,
        started: float,
        *,
        updated: int = 0,
        ignored: int = 0,
        errors: int = 0,
        reason: str | None = None,
    ) -> EventSubscriberResult:
        duration_ms = int((perf_counter() - started) * 1000)
        metadata = {"outcome": status}
        if reason:
            metadata["reason"] = reason
        logger.bind(
            component="compras_balanca_event_subscriber",
            event_id=str(event.event_id),
            event_type=event.event_type,
            tenant_id=str(event.tenant_id),
            entity_id=str(event.entity_id) if event.entity_id else None,
            outcome=status,
            duration_ms=duration_ms,
        ).info("compras_balanca_event_subscriber_finished")
        return EventSubscriberResult(
            event_id=event.event_id,
            event_type=event.event_type,
            subscriber_name=self.subscriber_name,
            status=status,
            updated=updated,
            ignored=ignored,
            errors=errors,
            duration_ms=duration_ms,
            metadata=metadata,
        )
