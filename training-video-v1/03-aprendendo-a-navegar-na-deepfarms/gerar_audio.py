"""Gera a narração em pt-BR para o Vídeo 03 (Aprendendo a navegar na DeepFarms)."""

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
            "Neste terceiro vídeo, você vai conhecer a interface do usuário e os principais meios de acesso: "
            "a tela inicial, o menu lateral, a barra superior, o modo claro e escuro, "
            "a troca de assinante, os dados do clima e o Mega Menu."
        ),
    },
    {
        "id": "cena-02-dashboard-acessos",
        "text": (
            "Ao entrar, você vê a Visão do Dia, com atalhos para continuar de onde parou, "
            "seu painel personalizável, ações rápidas e o bloco Precisa de Atenção com alertas em tempo real."
        ),
    },
    {
        "id": "cena-03-sidebar",
        "text": (
            "Na esquerda fica o menu lateral, a sidebar. Os módulos abrem conforme você clica. "
            "Se não lembrar onde está uma tela, basta digitar na busca rápida no topo do menu "
            "para filtrar na hora. Você também pode recolher o menu lateral para ganhar mais espaço de tela."
        ),
    },
    {
        "id": "cena-04-topbar-assinante",
        "text": (
            "Na barra superior, a topbar, ficam os controles mais importantes. "
            "No canto esquerdo, você troca de assinante ou produtor quando gerencia mais de uma conta, "
            "e logo ao lado seleciona a fazenda ativa ou a Visão Consolidada."
        ),
    },
    {
        "id": "cena-05-topbar-clima-acoes",
        "text": (
            "Ainda na barra superior, você tem o botão Adicionar para criar registros rápidos de qualquer tela, "
            "os dados do clima em tempo real para as coordenadas da fazenda selecionada "
            "e o sino de notificações com prazos e alertas."
        ),
    },
    {
        "id": "cena-06-tema-dark-light",
        "text": (
            "Logo ao lado, com apenas um clique, você alterna entre o modo claro e o modo escuro — "
            "ideal para trabalhar à noite ou em ambientes com pouca luz sem cansar a vista."
        ),
    },
    {
        "id": "cena-07-perfil-megamenu",
        "text": (
            "No canto superior direito fica o menu de perfil do usuário, onde você altera sua senha, "
            "edita seus dados, sai com segurança e escolhe o formato de navegação. "
            "Clicando em Usar Mega Menu, o menu lateral é substituído por um painel amplo no topo, "
            "deixando toda a largura da tela livre para tabelas e mapas."
        ),
    },
    {
        "id": "cena-08-encerramento",
        "text": (
            "Agora você já domina toda a navegação da DeepFarms. "
            "No próximo vídeo, vamos começar os cadastros iniciais da sua propriedade. Até lá!"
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
                "title": "03 - Aprendendo a navegar na DeepFarms",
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
