"""Gera a narração em pt-BR para o Vídeo 05.9 (Fase 2: Plantar e Comprar)."""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
from pathlib import Path

import edge_tts

VOICE = "pt-BR-ThalitaMultilingualNeural"
BASE_DIR = Path(__file__).resolve().parent
AUDIO_DIR = BASE_DIR / "audio"

INTRO_SECONDS = 4.0
OUTRO_SECONDS = 4.0

SCENES: list[dict[str, str]] = [
    {
        "id": "cena-01-saudacao",
        "text": (
            "Bem-vindo de volta à plataforma DeepFarms! "
            "Nesta aula da Fase 2, Preparo do Solo, estamos na etapa Plantar e Comprar da Sequência Operacional, "
            "onde preparamos a área, compramos insumos e acompanhamos o custo real."
        ),
    },
    {
        "id": "cena-02-visao-etapa2",
        "text": (
            "Observe na Linha do Tempo que a etapa Plantar e Comprar atende duas fases: Preparo do Solo e Plantio. "
            "Aqui ficam três passos principais: solicitar compras para a safra, "
            "lançar operações de campo e conferir as saídas de estoque."
        ),
    },
    {
        "id": "cena-03-compras-safra",
        "text": (
            "Clicamos em Solicitar compra para a safra. Nesta tela acompanhamos todas as requisições vinculadas à safra, "
            "com situação Aberta, Atendida ou Cancelada, além do depósito de destino e histórico completo."
        ),
    },
    {
        "id": "cena-04-compras-dialog",
        "text": (
            "Ao clicar em Nova Solicitação, você escolhe o produto, o depósito de destino, a quantidade e a observação. "
            "Essa solicitação vai para o setor de compras e estoque, e quando atendida disponibiliza o insumo no almoxarifado da safra."
        ),
    },
    {
        "id": "cena-04b-os-campo",
        "text": (
            "Com os insumos prontos, você gera a Ordem de Serviço em Tarefas da Safra e envia para o Módulo Campo. "
            "Em Tarefas de Campo, o operador recebe o serviço do dia no celular ou tablet e aponta a execução direto no talhão."
        ),
    },
    {
        "id": "cena-05-operacao-plantio",
        "text": (
            "Voltando ao Painel, clicamos em Lançar operação. Em Execução por Fase vemos o custo total e as operações por fase. "
            "Em Nova Operação Executada desta Safra, você aponta o que já foi realizado em campo e clica em "
            "Conferir impacto e registrar para validar os lotes do estoque e o custo antes de confirmar."
        ),
    },
    {
        "id": "cena-06-operacao-resultado",
        "text": (
            "Já as Ordens de Serviço vindas do Planejamento Operacional ficam como Planejadas e são efetivadas pelo botão Concluir na tabela. "
            "Após realizada, a operação bloqueia edição de valores e estoque — qualquer correção é feita via Estornar Execução com motivo obrigatório."
        ),
    },
    {
        "id": "cena-07-estoque-safra",
        "text": (
            "Por fim, em Ver estoque da safra, conferimos o saldo atual por depósito e os lotes consumidos, "
            "com número da nota fiscal, custo unitário e quantidade restante — garantindo rastreabilidade total do insumo até o talhão."
        ),
    },
    {
        "id": "cena-08-precisa-atencao",
        "text": (
            "No final da página, o bloco Precisa de atenção traz o checklist de Preparo do Solo "
            "com os itens obrigatórios para liberar o avanço na Linha do Tempo."
        ),
    },
    {
        "id": "cena-09-encerramento",
        "text": (
            "Com as compras atendidas, o preparo do solo registrado e o estoque conferido, avançamos para o próximo passo. "
            "Nos vemos no próximo vídeo, sobre a Fase 3: Plantio. Até lá!"
        ),
    },
]


def to_tts_phonetic(text: str) -> str:
    """Ajusta a grafia fonética para o TTS pronunciar corretamente sem alterar a legenda."""
    return (
        text.replace("DeepFarms", "Deep Fármes")
        .replace("Colher", "Colhêr")
        .replace("colher", "colhêr")
        .replace("Templates", "Têmpleits")
        .replace("templates", "têmpleits")
        .replace("Template", "Têmpleit")
        .replace("template", "têmpleit")
    )


def probe_duration(path: Path) -> float:
    """Retorna a duração do áudio em segundos usando ffprobe."""
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    )
    return round(float(out.strip()), 3)


def format_srt_time(seconds: float) -> str:
    """Formata segundos no padrão HH:MM:SS,mmm para arquivos SRT."""
    millis = int(round(seconds * 1000))
    hours, millis = divmod(millis, 3_600_000)
    minutes, millis = divmod(millis, 60_000)
    secs, millis = divmod(millis, 1_000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


def split_into_short_cues(text: str, max_chars: int = 58) -> list[str]:
    """Quebra um texto em blocos curtos (1 a 2 linhas no máximo)."""
    words = text.split()
    cues: list[str] = []
    current: list[str] = []

    for word in words:
        candidate = " ".join([*current, word])
        if current and len(candidate) > max_chars:
            cues.append(" ".join(current))
            current = [word]
        else:
            current.append(word)
            if word.endswith((".", "!", "?", ":", ";")) and len(" ".join(current)) >= 22:
                cues.append(" ".join(current))
                current = []

    if current:
        if cues and len(" ".join(current)) < 14:
            cues[-1] = f"{cues[-1]} {' '.join(current)}"
        else:
            cues.append(" ".join(current))

    return cues


async def generate_all(srt_only: bool = False) -> None:
    """Sintetiza os áudios de cada cena e grava timings.json e legendas.srt."""
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    timings: list[dict[str, object]] = []
    srt_lines: list[str] = []
    cursor = INTRO_SECONDS
    pause_after = 0.6
    srt_index = 1

    for idx_scene, scene in enumerate(SCENES):
        mp3_path = AUDIO_DIR / f"{scene['id']}.mp3"
        if not srt_only or not mp3_path.exists():
            tts_text = to_tts_phonetic(scene["text"])
            for attempt in range(4):
                try:
                    communicate = edge_tts.Communicate(tts_text, VOICE)
                    await communicate.save(str(mp3_path))
                    break
                except Exception:
                    if attempt == 3:
                        raise
                    await asyncio.sleep(2 * (attempt + 1))
        duration = probe_duration(mp3_path)

        scene_pause = 0.4 if idx_scene == len(SCENES) - 1 else pause_after
        start = round(cursor, 3)
        end = round(cursor + duration, 3)
        timings.append(
            {
                "id": scene["id"],
                "audio": str(mp3_path.relative_to(BASE_DIR)),
                "duration": duration,
                "pause_after": scene_pause,
                "start": start,
                "end": end,
                "text": scene["text"],
            }
        )

        cues = split_into_short_cues(scene["text"])
        total_chars = sum(len(c) for c in cues) or 1
        cue_cursor = start
        for idx, cue in enumerate(cues):
            if idx == len(cues) - 1:
                cue_end = end
            else:
                cue_dur = duration * (len(cue) / total_chars)
                cue_end = round(cue_cursor + cue_dur, 3)
            srt_lines.append(
                f"{srt_index}\n{format_srt_time(cue_cursor)} --> {format_srt_time(cue_end)}\n{cue}\n"
            )
            srt_index += 1
            cue_cursor = cue_end

        cursor = end + scene_pause
        print(f"[OK] {scene['id']}: {duration:.2f}s ({len(cues)} legendas curtas)")

    total_duration = round(cursor + OUTRO_SECONDS, 3)
    (BASE_DIR / "timings.json").write_text(
        json.dumps(
            {
                "title": "05.9 - Na Prática (Fase 2): Plantar e Comprar",
                "voice": VOICE,
                "intro_seconds": INTRO_SECONDS,
                "outro_seconds": OUTRO_SECONDS,
                "total_duration": total_duration,
                "scenes": timings,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    (BASE_DIR / "legendas.srt").write_text("\n".join(srt_lines), encoding="utf-8")
    print(
        f"\nTotal vídeo (com {INTRO_SECONDS}s entrada + {OUTRO_SECONDS}s saída): "
        f"{total_duration:.2f}s | {srt_index - 1} blocos em legendas.srt"
    )


if __name__ == "__main__":
    asyncio.run(generate_all(srt_only="--srt-only" in sys.argv))
