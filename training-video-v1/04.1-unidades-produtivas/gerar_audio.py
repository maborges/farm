"""Gera a narração em pt-BR para o Vídeo 04.1 (Unidades Produtivas - completo)."""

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
            "Neste vídeo, vamos detalhar o cadastro de Unidades Produtivas — "
            "a base principal para todas as operações da fazenda terem informações corretas."
        ),
    },
    {
        "id": "cena-02-importancia-safra",
        "text": (
            "Tudo na plataforma parte da unidade produtiva. "
            "É ela que separa estoques, máquinas e custos. "
            "E vale lembrar: uma mesma safra pode envolver mais de uma unidade produtiva, "
            "permitindo acompanhar o resultado somado ou separado por fazenda."
        ),
    },
    {
        "id": "cena-03-tipos-e-fiscal",
        "text": (
            "Ao abrir Nova Unidade Produtiva, você escolhe o tipo de unidade: "
            "Fazenda, Sítio, Chácara, Arrendamento ou Parceria — essencial para distinguir áreas próprias "
            "de contratos de terceiros. Logo ao lado, CPF ou CNPJ e Inscrição Estadual "
            "garantem a identificação correta em notas fiscais e relatórios."
        ),
    },
    {
        "id": "cena-04-areas-diferenca",
        "text": (
            "Na seção de Indicadores Operacionais está um detalhe muito importante: "
            "a Área Informada é o total declarado por você como referência, junto com a APP e a Reserva Legal "
            "de referência — que calculam a Área Útil Estimada e a isenção nos Hectares Equivalentes. "
            "Já a Área Geométrica é calculada automaticamente pelo desenho do mapa, "
            "ajudando a conferir se o tamanho real bate com o declarado."
        ),
    },
    {
        "id": "cena-05-localizacao-operacional",
        "text": (
            "Em Localização Operacional, a latitude e a longitude da sede têm impacto direto no dia a dia: "
            "são essas coordenadas que alimentam os dados do clima na barra superior "
            "e centralizam os mapas da propriedade. "
            "Você também pode enviar a logomarca da fazenda e definir se a unidade está ativa."
        ),
    },
    {
        "id": "cena-06-estrutura-areas",
        "text": (
            "De volta à lista, pelo botão Estrutura de Áreas você organiza a fazenda por dentro. "
            "Na aba Estrutura de Áreas, você cadastra a hierarquia completa — por exemplo, "
            "dividindo a propriedade em glebas e, dentro delas, talhões, piquetes, curral, armazém ou áreas ambientais."
        ),
    },
    {
        "id": "cena-07-resumo-e-mapa",
        "text": (
            "Na aba Resumo Operacional, o sistema consolida as áreas da unidade e mostra o vínculo com os imóveis rurais, "
            "como matrícula e CAR — que ainda veremos como gerenciar no módulo específico. "
            "Já no botão Mapa Operacional, você abre o mapa interativo para visualizar e desenhar a geometria da unidade."
        ),
    },
    {
        "id": "cena-08-visao-territorial",
        "text": (
            "Por fim, pelo botão Visão Territorial na lista, você acessa o painel que cruza operação e situação fundiária. "
            "Na aba Visão Geral está o resumo da propriedade; em Áreas Operacionais, todas as divisões; "
            "em Explorações, as atividades produtivas; e em Imóveis e Vínculos, os dados de matrícula e CAR, "
            "que são mantidos pelo módulo Imóveis Rurais — um tema importante que ainda vamos ver em detalhes."
        ),
    },
    {
        "id": "cena-09-encerramento",
        "text": (
            "Com as unidades produtivas bem configuradas, toda a operação seguinte já nasce com os números certos. "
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
                "title": "04.1 - Unidades Produtivas",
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
