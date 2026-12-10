"""Gera a narração em pt-BR para o Vídeo 05.2 (Agricultura: Planejamento, Receitas e Custeio)."""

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
            "Neste vídeo, vamos conhecer a etapa de Planejamento da Agricultura — "
            "entendendo o conceito de cada ferramenta e como elas evitam surpresas no custo da safra."
        ),
    },
    {
        "id": "cena-02-culturas-variedades",
        "text": (
            "Começamos em Culturas e Variedades. Aqui você cadastra os cultivares que planta — "
            "como ciclo em dias, espaçamento e população alvo. "
            "Definir isso uma vez evita redigitação e padroniza todas as suas safras futuras."
        ),
    },
    {
        "id": "cena-03-templates-operacao",
        "text": (
            "Em Templates de Operação ficam seus modelos reutilizáveis de fases e tarefas — "
            "como preparo de solo, plantio e colheita. "
            "Em vez de montar o cronograma do zero, você aplica um template pronto em segundos."
        ),
    },
    {
        "id": "cena-04-receitas-aplicacao",
        "text": (
            "Já em Receitas de Aplicação, o agrônomo cria fórmulas padrão de pulverização com produtos, "
            "doses por hectare e volume de calda — garantindo que o campo aplique a receita exata "
            "e dê baixa correta no estoque."
        ),
    },
    {
        "id": "cena-05-planejamento-orcamento",
        "text": (
            "Com isso pronto, o Planejamento Operacional organiza o cronograma de atividades por talhão, "
            "enquanto o Orçamento de Safra projeta quanto você pretende investir em insumos e operações "
            "antes mesmo de entrar com a plantadeira."
        ),
    },
    {
        "id": "cena-06-custeio-agricola",
        "text": (
            "Por fim, o Custeio Agrícola mostra o custo real da safra em tempo real: "
            "ele soma automaticamente saídas de estoque, horas de máquina e serviços, "
            "permitindo comparar Orçado versus Realizado e saber o custo exato por hectare e por saca."
        ),
    },
    {
        "id": "cena-07-encerramento",
        "text": (
            "Lembrando que você pode começar simples e ir usando o planejamento completo conforme a safra evolui. "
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
                "title": "05.2 - Agricultura: Planejamento e Custeio",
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
