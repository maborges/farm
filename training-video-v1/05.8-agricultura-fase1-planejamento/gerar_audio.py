"""Gera a narração em pt-BR para o Vídeo 05.8 (Fase 1: Planejar e Orçar)."""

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
            "Nesta aula da Fase 1, Planejar e Orçar, vamos percorrer a Sequência Operacional da safra "
            "e detalhar cada página, o que é obrigatório e o que é opcional."
        ),
    },
    {
        "id": "cena-02-visao-etapa1",
        "text": (
            "Na aba Planejar, o passo 1 ponto 1, Confirmar talhões e meta de colheita, é obrigatório. "
            "Já os passos 1 ponto 2, 1 ponto 3 e 1 ponto 4 são opcionais — você pode preencher ou clicar em Dispensar. "
            "Observe que as próximas etapas ficam bloqueadas com cadeado até você avançar a fase da safra."
        ),
    },
    {
        "id": "cena-03-revisar-cultivos",
        "text": (
            "Clicamos em Revisar cultivos e áreas. Veja que os dois talhões de Café que escolhemos na criação da safra "
            "já aparecem aqui com sua área e participação. Se precisar ajustar hectares ou adicionar outro talhão, é só editar nesta tela."
        ),
    },
    {
        "id": "cena-04-analise-solo",
        "text": (
            "Voltando ao Painel, clicamos em Ver análises de solo. Aqui ficam os laudos dos talhões da safra, "
            "com pH e saturação por bases, para você clicar em Nova Análise ou consultar o módulo completo antes de adubar."
        ),
    },
    {
        "id": "cena-05-orcamento",
        "text": (
            "Em seguida abrimos o Orçamento da Safra. No topo ficam os indicadores de custo previsto, realizado, "
            "desvio e receita esperada, seguidos pelo resumo por categoria e pela lista de itens."
        ),
    },
    {
        "id": "cena-06-orcamento-dialog",
        "text": (
            "Ao clicar em Adicionar item, você escolhe a categoria, o cultivo, a descrição e a origem do custo — "
            "que pode ser manual ou puxar direto de produto, máquina, pessoa ou serviço — além de unidade, "
            "quantidade e custo unitário para compor sua meta financeira."
        ),
    },
    {
        "id": "cena-07-planejamento-op",
        "text": (
            "Agora abrimos o Planejamento operacional, onde você agrupa tarefas aprovadas para prever insumos, "
            "mão de obra e compras em lote. Em Novo plano, você define nome, datas previstas e observações."
        ),
    },
    {
        "id": "cena-08-planejamento-detalhes",
        "text": (
            "Abrindo um plano existente, você clica em Adicionar tarefa para vincular as tarefas aprovadas da safra. "
            "O Planejamento Operacional é a fonte única para reservar saldo disponível em estoque, "
            "consolidar o que falta em Solicitações de Compra e gerar as Ordens de Serviço que vão para o campo."
        ),
    },
    {
        "id": "cena-09-precisa-atencao",
        "text": (
            "Por fim, no final da página fica o bloco Precisa de atenção, com o checklist da fase atual. "
            "Ele mostra os itens obrigatórios para liberar o avanço da safra, e o botão Assumir permite "
            "que você se torne o responsável pela pendência para resolvê-la e destravar a próxima etapa."
        ),
    },
    {
        "id": "cena-10-bloqueio-avanco",
        "text": (
            "Se você tentar clicar em Próxima Fase sem concluir os itens obrigatórios, "
            "o sistema exibe o aviso de Avanço Bloqueado. Você pode voltar e resolver o checklist "
            "ou marcar Forçar avanço, informando uma justificativa obrigatória para auditoria."
        ),
    },
    {
        "id": "cena-11-encerramento",
        "text": (
            "Com o planejamento revisado, avançamos para a Fase 2 na Linha do Tempo da Safra. "
            "Nos vemos no próximo vídeo, sobre a Fase 2: Preparo do Solo. Até lá!"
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
                "title": "05.8 - Na Prática (Fase 1): Planejar e Orçar",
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
