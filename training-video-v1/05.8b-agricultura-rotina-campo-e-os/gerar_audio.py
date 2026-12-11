"""Gera a narração em pt-BR para o Vídeo 05.8b (Rotina Diária: OS e Módulo Campo)."""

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
            "Bem-vindo à plataforma DeepFarms! "
            "Antes de entrar no Preparo do Solo e no Plantio, vamos ver a rotina diária da fazenda: "
            "como transformar o planejamento em Ordem de Serviço, enviar para o pessoal no campo e acompanhar tudo."
        ),
    },
    {
        "id": "cena-02-tarefas-safra",
        "text": (
            "Dentro da safra, acessamos Tarefas da Safra. Aqui ficam as atividades criadas manualmente ou pelo Planejamento Operacional. "
            "Você pode criar uma Nova Tarefa para o dia, aprovar o que está pendente e clicar em Gerar Ordem de Serviço."
        ),
    },
    {
        "id": "cena-03-nova-tarefa-os",
        "text": (
            "Ao criar a tarefa e gerar a Ordem de Serviço, ela muda para Em Execução "
            "e fica vinculada ao talhão e à safra, pronta para ir para a equipe de campo."
        ),
    },
    {
        "id": "cena-04-campo-dispositivos",
        "text": (
            "No Módulo Campo, em Dispositivos de Campo, você cadastra o celular ou tablet de cada operador e gera um código de ativação. "
            "Assim, o operador trabalha no talhão mesmo sem internet e sincroniza os dados quando voltar a ter sinal."
        ),
    },
    {
        "id": "cena-05-campo-tarefas",
        "text": (
            "Já em Tarefas de Campo, o gerente ou encarregado acompanha todas as Ordens de Serviço da fazenda em um só painel, "
            "filtrando por safra, talhão, fase e status: Pendente, Em Execução ou Concluída."
        ),
    },
    {
        "id": "cena-06-programar-operador",
        "text": (
            "Clicando em Nova Tarefa de Campo, você programa o serviço do dia, escolhe o talhão, define a data "
            "e atribui diretamente ao Operador responsável — garantindo clareza do que fazer no campo."
        ),
    },
    {
        "id": "cena-07-retorno-safra",
        "text": (
            "Quando o operador conclui o trabalho no campo, o apontamento retorna para Operações da Safra. "
            "Aí basta clicar em Concluir para conferir os lotes do estoque e apropriar o custo automaticamente."
        ),
    },
    {
        "id": "cena-08-encerramento",
        "text": (
            "Com essa rotina diária clara, você controla sua produção do escritório ao talhão sem papel e sem retrabalho. "
            "Nos próximos vídeos, vamos usar esse fluxo em cada fase da safra. Até lá!"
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
