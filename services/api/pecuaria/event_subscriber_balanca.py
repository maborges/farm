from __future__ import annotations

import uuid
import hashlib
from datetime import date
from time import perf_counter

from loguru import logger
from sqlalchemy import select, text

from events.base import DomainEvent, EventSubscriber, EventSubscriberResult
from events.registry import register_event_subscriber

from pecuaria.animal.models import Animal, EventoAnimal, LoteAnimal
from pecuaria.models.manejo import ManejoLote
from integracoes.balanca.events import (
    BALANCA_COMPLETED_EVENT,
    BALANCA_ORDER_CANCELED_EVENT,
    BALANCA_ORDER_REOPENED_EVENT,
    completed_weighing_metadata,
    completed_weighing_weights,
)


@register_event_subscriber
class PecuariaBalancaEventSubscriber(EventSubscriber):
    """Reage a 'balanca.pesagem.concluida' quando origem_tipo=PECUARIA — registra
    um EventoAnimal(tipo=PESAGEM) e atualiza Animal.peso_atual_kg. Escreve os
    mesmos campos que pecuaria.services.pesagem_service.PesagemService.
    registrar_pesagem() gravaria, mas sem chamar aquele método diretamente: ele
    comita a própria transação, o que corrompe a transação do outbox relay
    quando chamado no meio do processamento de um evento."""

    subscriber_name = "pecuaria-balanca"
    event_types = ("balanca.pesagem.concluida", BALANCA_COMPLETED_EVENT, BALANCA_ORDER_CANCELED_EVENT, BALANCA_ORDER_REOPENED_EVENT)

    async def handle(self, event: DomainEvent) -> EventSubscriberResult:
        started = perf_counter()

        metadata = completed_weighing_metadata(event)
        origem_tipo = metadata.get("origem_tipo")
        if origem_tipo not in ("PECUARIA", "PECUARIA_LOTE"):
            return self._result(event, "ignored", started, ignored=1, reason="origem_tipo != PECUARIA")

        origem_id = metadata.get("origem_id")
        if not origem_id:
            return self._result(event, "ignored", started, ignored=1, reason="sem origem_id")

        if self.session is None:
            raise ValueError("session must be provided for PecuariaBalancaEventSubscriber")

        await self._set_rls_context(event)

        if event.event_type == BALANCA_ORDER_REOPENED_EVENT:
            order_id = metadata.get("ordem_pesagem_id") or str(event.entity_id or "")
            versao = int(metadata.get("reabertura_versao") or 0)
            if not order_id:
                return self._result(event, "ignored", started, ignored=1, reason="sem ordem_pesagem_id")
            return await self._registrar_reabertura(event, metadata, str(origem_id), order_id, versao, started)

        ordem_id = metadata.get("ordem_pesagem_id") or (
            str(event.entity_id) if event.event_type == BALANCA_ORDER_CANCELED_EVENT and event.entity_id else None
        )
        if event.event_type == BALANCA_ORDER_CANCELED_EVENT:
            if not ordem_id:
                return self._result(event, "failed", started, errors=1, reason="cancelamento sem ordem_pesagem_id")
            return await self._registrar_cancelamento(event, metadata, str(origem_id), str(ordem_id), started)

        try:
            weights_metadata = metadata
            # Eventos antigos da pecuária publicavam somente o líquido.
            if metadata.get("peso_bruto_kg") is None and metadata.get("peso_liquido_kg") is not None:
                weights_metadata = {**metadata, "peso_bruto_kg": metadata["peso_liquido_kg"]}
            _, _, peso_liquido = completed_weighing_weights(weights_metadata)
        except (KeyError, ValueError, ArithmeticError) as exc:
            return self._result(event, "failed", started, errors=1, reason=f"payload inválido: {exc}")

        hoje = date.today()
        if origem_tipo == "PECUARIA_LOTE":
            lote_id = uuid.UUID(origem_id)
            lote = (
                await self.session.execute(
                    select(LoteAnimal).where(LoteAnimal.id == lote_id, LoteAnimal.tenant_id == event.tenant_id).with_for_update()
                )
            ).scalars().first()
            if not lote:
                return self._result(event, "ignored", started, ignored=1, reason="lote não encontrado")

            ctx = metadata.get("contexto") or {}
            qtd = int(ctx.get("quantidade_cabecas") or lote.quantidade_cabecas or 0) or 1
            peso_total = round(float(peso_liquido), 2)
            peso_medio = round(peso_total / qtd, 2)
            if ordem_id:
                anterior = (
                    await self.session.execute(
                        select(ManejoLote.id).where(
                            ManejoLote.tenant_id == event.tenant_id,
                            ManejoLote.lote_id == lote_id,
                            ManejoLote.codigo_referencia == str(ordem_id),
                        )
                    )
                ).scalar_one_or_none()
                if anterior:
                    return self._result(event, "processed", started)
            manejo = ManejoLote(
                tenant_id=event.tenant_id,
                lote_id=lote.id,
                codigo_referencia=str(ordem_id) if ordem_id else None,
                tipo_evento="PESAGEM",
                data_evento=hoje,
                quantidade_cabecas=qtd,
                peso_total_kg=peso_total,
                observacoes=f"Pesagem coletiva via balança ({lote.identificacao})",
            )
            self.session.add(manejo)
            lote.peso_medio_kg = peso_medio
            if lote.peso_inicial_medio_kg is None:
                lote.peso_inicial_medio_kg = peso_medio
            self.session.add(lote)
            await self.session.flush()
            return self._result(event, "processed", started, updated=1)

        animal_id = uuid.UUID(origem_id)
        animal = (
            await self.session.execute(
                select(Animal).where(Animal.id == animal_id, Animal.tenant_id == event.tenant_id).with_for_update()
            )
        ).scalars().first()
        if not animal:
            return self._result(event, "ignored", started, ignored=1, reason="animal não encontrado")

        observacao_ordem = f"Pesagem oficial via balança (ordem {ordem_id})" if ordem_id else None
        if ordem_id:
            anterior = (
                await self.session.execute(
                    select(EventoAnimal.id).where(
                        EventoAnimal.tenant_id == event.tenant_id,
                        EventoAnimal.animal_id == animal_id,
                        EventoAnimal.tipo == "PESAGEM",
                        EventoAnimal.observacoes == observacao_ordem,
                    )
                )
            ).scalar_one_or_none()
            if anterior:
                return self._result(event, "processed", started)
            cancelada = (
                await self.session.execute(
                    select(EventoAnimal.id).where(
                        EventoAnimal.tenant_id == event.tenant_id,
                        EventoAnimal.animal_id == animal_id,
                        EventoAnimal.tipo == "PESAGEM_CANCELADA_BALANCA",
                        EventoAnimal.observacoes == f"Ordem de pesagem {ordem_id} cancelada na balança.",
                    )
                )
            ).scalar_one_or_none()
            if cancelada:
                return self._result(event, "ignored", started, ignored=1, reason="ordem cancelada")
        evento = EventoAnimal(
            tenant_id=event.tenant_id,
            animal_id=animal_id,
            tipo="PESAGEM",
            data_evento=hoje,
            peso_kg=float(peso_liquido),
            observacoes=observacao_ordem or f"Pesagem oficial via balança (evento {event.event_id})",
        )
        self.session.add(evento)

        if animal.data_ultima_pesagem is None or hoje >= animal.data_ultima_pesagem:
            animal.peso_atual_kg = float(peso_liquido)
            animal.data_ultima_pesagem = hoje

        await self.session.flush()
        return self._result(event, "processed", started, updated=1)

    async def _registrar_cancelamento(self, event, metadata, origem_id: str, ordem_id: str, started):
        """Records cancellation without removing an already measured physical result."""
        motivo = (metadata.get("payload") or {}).get("motivo")
        if metadata.get("origem_tipo") == "PECUARIA_LOTE":
            lote_id = uuid.UUID(origem_id)
            lote = (
                await self.session.execute(
                    select(LoteAnimal).where(
                        LoteAnimal.id == lote_id,
                        LoteAnimal.tenant_id == event.tenant_id,
                    ).with_for_update()
                )
            ).scalar_one_or_none()
            if not lote:
                return self._result(event, "ignored", started, ignored=1, reason="lote não encontrado")
            existing = (
                await self.session.execute(
                    select(ManejoLote).where(
                        ManejoLote.tenant_id == event.tenant_id,
                        ManejoLote.lote_id == lote_id,
                        ManejoLote.codigo_referencia == ordem_id,
                    )
                )
            ).scalar_one_or_none()
            if existing is None:
                self.session.add(ManejoLote(
                    tenant_id=event.tenant_id,
                    lote_id=lote_id,
                    codigo_referencia=ordem_id,
                    tipo_evento="PESAGEM_CANCELADA_BALANCA",
                    data_evento=date.today(),
                    observacoes=motivo,
                ))
            await self.session.flush()
            return self._result(event, "processed", started, updated=1)

        animal_id = uuid.UUID(origem_id)
        animal = (
            await self.session.execute(
                select(Animal).where(
                    Animal.id == animal_id,
                    Animal.tenant_id == event.tenant_id,
                ).with_for_update()
            )
        ).scalar_one_or_none()
        if not animal:
            return self._result(event, "ignored", started, ignored=1, reason="animal não encontrado")
        observation = f"Ordem de pesagem {ordem_id} cancelada na balança."
        exists = (
            await self.session.execute(
                select(EventoAnimal.id).where(
                    EventoAnimal.tenant_id == event.tenant_id,
                    EventoAnimal.animal_id == animal_id,
                    EventoAnimal.tipo == "PESAGEM_CANCELADA_BALANCA",
                    EventoAnimal.observacoes == observation,
                )
            )
        ).scalar_one_or_none()
        if not exists:
            self.session.add(EventoAnimal(
                tenant_id=event.tenant_id,
                animal_id=animal_id,
                tipo="PESAGEM_CANCELADA_BALANCA",
                data_evento=date.today(),
                observacoes=observation,
                dados_extras={"ordem_pesagem_id": ordem_id, "motivo": motivo},
            ))
            await self.session.flush()
        return self._result(event, "processed", started, updated=1)

    async def _registrar_reabertura(self, event, metadata, origem_id: str, ordem_id: str, versao: int, started):
        import json

        extras = {"event_id": str(event.event_id), "ordem_pesagem_id": ordem_id,
                  "reabertura_versao": versao, "status": "PENDENTE"}
        if metadata.get("origem_tipo") == "PECUARIA_LOTE":
            lote_id = uuid.UUID(origem_id)
            lote = (await self.session.execute(select(LoteAnimal).where(
                LoteAnimal.id == lote_id, LoteAnimal.tenant_id == event.tenant_id
            ).with_for_update())).scalar_one_or_none()
            if not lote:
                return self._result(event, "ignored", started, ignored=1, reason="lote não encontrado")
            prior = (await self.session.execute(select(ManejoLote).where(
                ManejoLote.tenant_id == event.tenant_id, ManejoLote.lote_id == lote_id,
                ManejoLote.tipo_evento == "PESAGEM_REABERTA_BALANCA",
            ))).scalars().all()
            prior_meta = []
            for row in prior:
                try:
                    prior_meta.append(json.loads(row.observacoes or "{}"))
                except (ValueError, TypeError):
                    continue
            if any(m.get("event_id") == str(event.event_id) for m in prior_meta) or versao <= max(
                (int(m.get("reabertura_versao") or 0) for m in prior_meta
                 if m.get("ordem_pesagem_id") == ordem_id), default=0
            ):
                return self._result(event, "ignored", started, ignored=1, reason="versão de reabertura repetida/antiga")
            suffix = hashlib.sha256(f"{ordem_id}:{versao}".encode()).hexdigest()[:14]
            self.session.add(ManejoLote(tenant_id=event.tenant_id, lote_id=lote_id,
                codigo_referencia=f"R{versao}-{suffix}"[:20], tipo_evento="PESAGEM_REABERTA_BALANCA",
                data_evento=date.today(), observacoes=json.dumps(extras)))
            await self.session.flush()
            return self._result(event, "processed", started, updated=1)

        animal_id = uuid.UUID(origem_id)
        animal = (await self.session.execute(select(Animal).where(
            Animal.id == animal_id, Animal.tenant_id == event.tenant_id
        ).with_for_update())).scalar_one_or_none()
        if not animal:
            return self._result(event, "ignored", started, ignored=1, reason="animal não encontrado")
        prior = (await self.session.execute(select(EventoAnimal).where(
            EventoAnimal.tenant_id == event.tenant_id, EventoAnimal.animal_id == animal_id,
            EventoAnimal.tipo == "PESAGEM_REABERTA_BALANCA",
            EventoAnimal.dados_extras["ordem_pesagem_id"].as_string() == ordem_id,
        ))).scalars().all()
        max_version = max((int((row.dados_extras or {}).get("reabertura_versao") or 0) for row in prior), default=0)
        if versao <= max_version or any((row.dados_extras or {}).get("event_id") == str(event.event_id) for row in prior):
            return self._result(event, "ignored", started, ignored=1, reason="versão de reabertura repetida/antiga")
        self.session.add(EventoAnimal(tenant_id=event.tenant_id, animal_id=animal_id,
            tipo="PESAGEM_REABERTA_BALANCA", data_evento=date.today(),
            observacoes=f"Ordem de pesagem {ordem_id} reaberta na balança.", dados_extras=extras))
        await self.session.flush()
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
            component="pecuaria_balanca_event_subscriber",
            event_id=str(event.event_id),
            event_type=event.event_type,
            tenant_id=str(event.tenant_id),
            entity_id=str(event.entity_id) if event.entity_id else None,
            outcome=status,
            duration_ms=duration_ms,
        ).info("pecuaria_balanca_event_subscriber_finished")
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
