"""Gera a narração em pt-BR para o Vídeo 05.10 (Fase 3: Plantio)."""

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
            "Nesta aula da Fase 3, Plantio, continuamos na etapa Plantar e Comprar da Sequência Operacional "
            "para registrar o plantio nos talhões e consolidar o custo inicial da lavoura."
        ),
    },
    {
        "id": "cena-02-visao-plantio",
        "text": (
            "Na Linha do Tempo estamos na fase Plantio, com a aba dois, Plantar, ativa. "
            "Caso precise de sementes ou fertilizantes extras, você usa Solicitar compra para a safra; "
            "em seguida lança as operações de plantio e confere o estoque."
        ),
    },
    {
        "id": "cena-02b-os-campo-plantio",
        "text": (
            "Antes de registrar a baixa, lembre-se do controle diário: em Tarefas de Campo, a Ordem de Serviço de plantio "
            "fica atribuída ao operador responsável para que ele execute e aponte no talhão pelo Módulo Campo."
        ),
    },
    {
        "id": "cena-03-operacao-plantio",
        "text": (
            "Clicamos em Lançar operação. Em Execução por Fase vemos o acumulado de Preparo do Solo e a aba Plantio. "
            "Ao clicar em Nova Operação desta Safra, você aponta o plantio executado e confere os lotes FIFO e o custo total antes de baixar o estoque."
        ),
    },
    {
        "id": "cena-04-operacao-resultado",
        "text": (
            "Se o plantio veio de uma Ordem de Serviço do Planejamento Operacional, basta clicar em Concluir na tabela para efetivar a baixa. "
            "Operações realizadas protegem os dados econômicos contra edição direta, exigindo Estornar Execução com motivo caso precise corrigir."
        ),
    },
    {
        "id": "cena-05-estoque-plantio",
        "text": (
            "Em Ver estoque da safra, confirmamos as novas baixas aplicadas pelo plantio "
            "e o saldo atualizado de cada depósito e lote, garantindo controle completo do que foi comprado versus aplicado."
        ),
    },
    {
        "id": "cena-06-precisa-atencao",
        "text": (
            "No final do painel, o bloco Precisa de atenção exibe o checklist específico da fase de Plantio — "
            "com os itens obrigatórios para liberar o avanço para Desenvolvimento na Linha do Tempo."
        ),
    },
    {
        "id": "cena-07-encerramento",
        "text": (
            "Com o plantio registrado e conferido, sua lavoura entra em formação no campo. "
            "Nos vemos no próximo vídeo, sobre a Fase 4: Desenvolvimento. Até lá!"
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
                "title": "05.10 - Na Prática (Fase 3): Plantio",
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
