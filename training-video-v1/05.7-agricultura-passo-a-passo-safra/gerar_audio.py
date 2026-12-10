"""Gera a narração em pt-BR para o Vídeo 05.7 (Na Prática: Criando a Safra de Café e Linha do Tempo)."""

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
            "A partir deste vídeo, vamos fazer um passo a passo detalhado, campo a campo, "
            "criando uma safra real de Café e aprendendo a usar a Linha do Tempo."
        ),
    },
    {
        "id": "cena-02-ano-e-cultura",
        "text": (
            "Em Safras e Painel da Safra, clicamos em Nova Safra. "
            "No Passo 1, preenchemos o Ano Agrícola, que é obrigatório, no formato quatro dígitos ou ano barra ano. "
            "Em Cultura, obrigatória, escolhemos Café Arábica. O campo Cultivar é opcional — aqui informamos Bourbon Amarelo."
        ),
    },
    {
        "id": "cena-03-talhoes-e-area",
        "text": (
            "Agora vamos aos Talhões, campo obrigatório. Clicamos em Talhão e selecionamos o Talhão F1-A1. "
            "Veja que o campo Plantar em hectares já puxa automaticamente a área georreferenciada, "
            "mas você pode reduzir esse valor se for plantar apenas parte do talhão. Adicionamos também o Talhão F1-A2."
        ),
    },
    {
        "id": "cena-04-meta-consorcio-datas",
        "text": (
            "Abaixo, a Meta de Produtividade em sacas por hectare é opcional — vamos colocar quarenta e cinco sacas. "
            "Marque Consorciado só se houver duas culturas no mesmo talhão. "
            "Por fim, preencha o Início da ocupação, obrigatório, e o Fim da ocupação, que é opcional."
        ),
    },
    {
        "id": "cena-05-passo2-estimativa",
        "text": (
            "Clicamos em Avançar Estimativa para o Passo 2. Aqui você escolhe entre informar dois números rápidos, "
            "usar a referência média de Café ou pular e preencher depois. "
            "Ao clicar em Usar referência média, a plataforma sugere o custo por hectare e o preço esperado da saca."
        ),
    },
    {
        "id": "cena-06-passo3-confirmar",
        "text": (
            "Em Revisar e confirmar, no Passo 3, conferimos todo o resumo: Ano Agrícola, Cultivo, Talhões, Área Total "
            "e Estimativa inicial. Tudo certo, clicamos em Criar e abrir safra."
        ),
    },
    {
        "id": "cena-07-linha-do-tempo",
        "text": (
            "No Painel da Safra, logo abaixo dos indicadores, temos a Linha do Tempo da Safra. "
            "Ela mostra as sete fases técnicas — de Planejamento até Encerrada — e traz o botão para avançar de fase "
            "conforme você conclui as etapas obrigatórias."
        ),
    },
    {
        "id": "cena-08-encerramento",
        "text": (
            "Logo abaixo fica a Sequência Operacional da Safra, que vamos abrir página por página, "
            "uma fase por vídeo, a partir da próxima aula. Até lá!"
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
                "title": "05.7 - Na Prática: Criando a Safra e Linha do Tempo",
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
