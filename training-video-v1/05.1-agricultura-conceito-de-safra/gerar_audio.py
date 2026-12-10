"""Gera a narração em pt-BR para o Vídeo 05.1 (Agricultura: Conceito de Safra)."""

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
            "Neste vídeo, vamos iniciar o módulo de Agricultura explicando o conceito de Safra "
            "e mostrando por onde começar sem complicação."
        ),
    },
    {
        "id": "cena-02-base-cadastros",
        "text": (
            "Antes de abrir uma safra, vale lembrar que os cadastros vistos nos vídeos anteriores — "
            "Unidades Produtivas, talhões georreferenciados, insumos, máquinas e parceiros — "
            "são a base que garante que a safra comece com os dados corretos."
        ),
    },
    {
        "id": "cena-03-conceito-safra",
        "text": (
            "Na DeepFarms, a Safra é o ciclo produtivo que reúne cultura, talhões de uma ou mais propriedades, "
            "operações de campo, custos e colheita em um único lugar. "
            "No Painel Agrícola, você acompanha o resumo geral das áreas e das safras ativas."
        ),
    },
    {
        "id": "cena-04-safras-e-nova-safra",
        "text": (
            "Em Safras e Painel da Safra, você vê todas as safras da fazenda e pode clicar em Nova Safra "
            "para iniciar um novo ciclo — escolhendo nome, cultura, período e os talhões participantes."
        ),
    },
    {
        "id": "cena-05-jornada-5-etapas",
        "text": (
            "Ao abrir uma safra, o sistema guia você em cinco etapas claras: "
            "Planejar, Plantar, Manejar, Colher e Fechar. "
            "Basta seguir o próximo passo sugerido para saber exatamente o que fazer em cada fase."
        ),
    },
    {
        "id": "cena-06-obrigatorio-vs-opcional",
        "text": (
            "E um ponto essencial: você não é obrigado a usar todos os recursos avançados logo de início. "
            "Para gerenciar sua safra, o mínimo é criar a safra, vincular os talhões, apontar operações e colher. "
            "Ferramentas como Orçamento detalhado, Análise de Solo, NDVI, Fenologia e Receituário "
            "são opcionais — você utiliza conforme a necessidade do seu negócio."
        ),
    },
    {
        "id": "cena-07-encerramento",
        "text": (
            "Agora você já entende o conceito de safra e como usar a plataforma no seu ritmo. "
            "Nos vemos no próximo vídeo. Até lá!"
        ),
    },
]


def to_tts_phonetic(text: str) -> str:
    """Ajusta a grafia fonética para o TTS pronunciar corretamente sem alterar a legenda."""
    return (
        text.replace("DeepFarms", "Deep Fármes")
        .replace("Colher", "Colhêr")
        .replace("colher", "colhêr")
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
            communicate = edge_tts.Communicate(tts_text, VOICE)
            await communicate.save(str(mp3_path))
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
                "title": "05.1 - Agricultura: Conceito de Safra",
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
