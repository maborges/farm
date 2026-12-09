"""Gera a narração em pt-BR para o Vídeo 04.3 (Cadastros: Insumos & Ativos)."""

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
            "Neste vídeo, vamos conhecer o grupo Insumos e Ativos — "
            "formado por Catálogo de Produtos, Equipamentos e Frota e Tipos de Serviço."
        ),
    },
    {
        "id": "cena-02-produtos-lista",
        "text": (
            "Começando pelo Catálogo de Produtos, aqui você concentra todos os defensivos, "
            "fertilizantes, sementes, combustíveis e peças usados na fazenda."
        ),
    },
    {
        "id": "cena-03-produtos-form",
        "text": (
            "No cadastro do produto, campos como Categoria e Princípio Ativo garantem o uso correto no receituário. "
            "E atenção à conversão de embalagem — informando a unidade de estoque e o conteúdo por embalagem, "
            "você compra em galões ou sacos e o sistema baixa automaticamente na dose certa aplicada no campo."
        ),
    },
    {
        "id": "cena-04-equipamentos",
        "text": (
            "Em Equipamentos e Frota ficam seus tratores, colheitadeiras, pulverizadores e caminhões. "
            "Informar tipo, categoria patrimonial, combustível e capacidade do tanque permite controlar "
            "abastecimentos, manutenções preventivas e calcular o custo real por hora trabalhada em cada talhão."
        ),
    },
    {
        "id": "cena-05-tipos-servico",
        "text": (
            "Por fim, em Tipos de Serviço, você padroniza serviços terceirizados ou operacionais — "
            "como aplicação aérea, frete ou colheita — definindo unidade de cobrança e custo de referência "
            "para agilizar ordens de serviço e fechar o custo da safra."
        ),
    },
    {
        "id": "cena-06-encerramento",
        "text": (
            "Com insumos, máquinas e serviços cadastrados, o almoxarifado e a oficina já conversam com o campo. "
            "Nos vemos no próximo vídeo. Até lá!"
        ),
    },
]


def to_tts_phonetic(text: str) -> str:
    """Ajusta a grafia fonética de DeepFarms para o TTS pronunciar o 'r' claramente."""
    return text.replace("DeepFarms", "Deep Fármes")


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
                "title": "04.3 - Cadastros: Insumos & Ativos",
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
