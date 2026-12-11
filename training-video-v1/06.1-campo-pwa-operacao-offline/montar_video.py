"""Monta o Vídeo 06.1 (Aplicativo de Campo - PWA Offline) com entrada/saída de 4s, música de fundo e legendas suaves."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent.parent
TIMINGS = json.loads((BASE_DIR / "timings.json").read_text(encoding="utf-8"))

HERO_IMAGE = ROOT_DIR / "apps/web/public/images/deepfarms-hero.webp"
HEADER_BADGE_PNG = BASE_DIR / "assets" / "header-entrada-saida.png"
RAW_DIR = BASE_DIR / "raw"
RAW_SCREEN = RAW_DIR / "captura-tela.webm"
INTRO_CLIP = RAW_DIR / "abertura-hero.mp4"
OUTRO_CLIP = RAW_DIR / "encerramento-hero.mp4"
SCREEN_CLIP = RAW_DIR / "captura-tela-norm.mp4"
CONCAT_LIST = RAW_DIR / "concat.txt"

AUDIO_MIX = BASE_DIR / "audio" / "narracao-completa.m4a"
FINAL_AUDIO = BASE_DIR / "audio" / "trilha-final.m4a"
OUT_VIDEO = BASE_DIR / "06.1-Campo-PWA-Operacao-Offline.mp4"
OUT_SUBTITLED = BASE_DIR / "06.1-Campo-PWA-Operacao-Offline-legendado.mp4"

FPS = 30


def probe_duration(path: Path) -> float:
    """Retorna a duração em segundos usando ffprobe."""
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


def find_background_music() -> Path | None:
    """Procura música instrumental na pasta da aula ou na aula 01."""
    for folder in (BASE_DIR, BASE_DIR.parent / "01-apresentacao-landing-page"):
        for ext in ("mp3", "wav", "m4a", "ogg"):
            candidate = folder / f"musica-fundo.{ext}"
            if candidate.exists():
                return candidate
    return None


def build_hero_clip(output: Path, duration: float, reverse_zoom: bool = False) -> None:
    """Gera clipe de 4s (Ken Burns) com deepfarms-hero.webp e logo+título no canto superior esquerdo."""
    frames = int(round(duration * FPS))
    zoom_expr = (
        f"1.07-0.07*on/{frames}" if reverse_zoom else f"1.0+0.07*on/{frames}"
    )
    flip_prefix = "hflip," if reverse_zoom else ""
    fade_out_start = max(0.4, duration - 0.6)
    bg_fade = (
        f"fade=t=in:st=0:d=0.35,fade=t=out:st={fade_out_start:.2f}:d=0.6"
        if reverse_zoom
        else "fade=t=in:st=0:d=0.45"
    )
    badge_fade = (
        f"fade=t=in:st=0.25:d=0.45:alpha=1,fade=t=out:st={fade_out_start:.2f}:d=0.55:alpha=1"
        if reverse_zoom
        else "fade=t=in:st=0.25:d=0.45:alpha=1"
    )

    filter_complex = (
        f"[0:v]{flip_prefix}scale=2400:1350:force_original_aspect_ratio=increase,"
        f"crop=2400:1350,"
        f"zoompan=z='{zoom_expr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s=1920x1080:fps={FPS},"
        f"eq=brightness=-0.06:contrast=1.04,"
        f"{bg_fade}[bg];"
        f"[1:v]scale=420:-1,format=rgba,"
        f"{badge_fade}[badge];"
        f"[bg][badge]overlay=56:48[v]"
    )

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loop",
            "1",
            "-i",
            str(HERO_IMAGE),
            "-loop",
            "1",
            "-i",
            str(HEADER_BADGE_PNG),
            "-filter_complex",
            filter_complex,
            "-map",
            "[v]",
            "-t",
            f"{duration:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "19",
            "-pix_fmt",
            "yuv420p",
            "-r",
            str(FPS),
            str(output),
        ],
        check=True,
    )
    print(f"[OK] Clipe Hero gerado ({duration:.2f}s): {output.name}")


def compose_device_clip(
    raw_webm: Path,
    out_mp4: Path,
    target_h: int,
    bezel_pad: int = 16,
    ss_offset: float = 0.0,
) -> None:
    """Enquadra captura mobile ou tablet centralizada com moldura escura sobre fundo DeepFarms 1080p."""
    trim_filter = f"trim=start={ss_offset:.2f},setpts=PTS-STARTPTS," if ss_offset > 0 else ""
    cmd = [
        "ffmpeg",
        "-y",
        "-loop",
        "1",
        "-i",
        str(HERO_IMAGE),
        "-i",
        str(raw_webm),
        "-filter_complex",
        (
            "[0:v]scale=1920:1080:force_original_aspect_ratio=increase,"
            "crop=1920:1080,gblur=sigma=28,eq=brightness=-0.18:saturation=0.85[bg];"
            f"[1:v]{trim_filter}scale=-2:{target_h}:flags=lanczos,fps={FPS},"
            f"pad=iw+{bezel_pad*2}:ih+{bezel_pad*2}:{bezel_pad}:{bezel_pad}:color=#111827[dev];"
            "[bg][dev]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[v]"
        ),
        "-map",
        "[v]",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "19",
        "-an",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True)


def normalize_screen_clip() -> None:
    """Compõe captura-mobile.webm e captura-tablet.webm em 1080p 30fps e concatena."""
    mobile_webm = RAW_DIR / "captura-mobile.webm"
    tablet_webm = RAW_DIR / "captura-tablet.webm"
    mobile_mp4 = RAW_DIR / "captura-mobile-norm.mp4"
    tablet_mp4 = RAW_DIR / "captura-tablet-norm.mp4"

    offset_file = RAW_DIR / "tablet-offset.json"
    tablet_ss = 0.0
    if offset_file.exists():
        tablet_ss = float(json.loads(offset_file.read_text(encoding="utf-8")).get("offset_sec", 0.0))

    compose_device_clip(mobile_webm, mobile_mp4, target_h=960, bezel_pad=16, ss_offset=0.0)
    compose_device_clip(tablet_webm, tablet_mp4, target_h=900, bezel_pad=18, ss_offset=tablet_ss)

    screen_list = RAW_DIR / "screen-concat.txt"
    screen_list.write_text(
        f"file '{mobile_mp4.name}'\nfile '{tablet_mp4.name}'\n",
        encoding="utf-8",
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(screen_list),
            "-c",
            "copy",
            str(SCREEN_CLIP),
        ],
        check=True,
    )
    print(f"[OK] Capturas mobile + tablet compostas em 1080p: {SCREEN_CLIP.name}")


def build_audio_track(total_dur: float) -> None:
    """Posiciona cada cena após os 4s de entrada e mixa música de fundo até o fim da saída."""
    scenes = TIMINGS["scenes"]
    inputs: list[str] = []
    filter_parts: list[str] = []
    mix_labels: list[str] = []

    for idx, scene in enumerate(scenes):
        audio_path = BASE_DIR / str(scene["audio"])
        delay_ms = int(round(float(scene["start"]) * 1000))
        inputs.extend(["-i", str(audio_path)])
        label = f"a{idx}"
        filter_parts.append(f"[{idx}:a]adelay={delay_ms}|{delay_ms}[{label}]")
        mix_labels.append(f"[{label}]")

    filter_complex = (
        ";".join(filter_parts)
        + f";{''.join(mix_labels)}amix=inputs={len(scenes)}:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]"
    )

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            *inputs,
            "-filter_complex",
            filter_complex,
            "-map",
            "[aout]",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(AUDIO_MIX),
        ],
        check=True,
    )

    music_path = find_background_music()
    if music_path is None:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(AUDIO_MIX),
                "-af",
                f"apad=whole_dur={total_dur:.3f}",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                str(FINAL_AUDIO),
            ],
            check=True,
        )
        print(f"[OK] Áudio final (sem música de fundo): {FINAL_AUDIO.name}")
        return

    fade_start = max(1.0, total_dur - 2.0)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(AUDIO_MIX),
            "-stream_loop",
            "-1",
            "-i",
            str(music_path),
            "-filter_complex",
            (
                f"[0:a]apad=whole_dur={total_dur:.3f}[vpad];"
                f"[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.28,"
                f"atrim=0:{total_dur:.3f},asetpts=PTS-STARTPTS,"
                f"afade=t=in:st=0:d=1.0,afade=t=out:st={fade_start:.2f}:d=2.0[bg];"
                f"[vpad]asplit=2[voice][sc];"
                f"[bg][sc]sidechaincompress=threshold=0.025:ratio=3.2:attack=80:release=400[bgduck];"
                f"[voice][bgduck]amix=inputs=2:duration=first:normalize=0[out]"
            ),
            "-map",
            "[out]",
            "-t",
            f"{total_dur:.3f}",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(FINAL_AUDIO),
        ],
        check=True,
    )
    print(f"[OK] Áudio final com música audível ({music_path.name}): {FINAL_AUDIO.name}")


def build_final_video() -> None:
    """Normaliza a captura, calcula a duração real com entrada/saída de 4s, mixa áudio e renderiza."""
    intro_dur = float(TIMINGS.get("intro_seconds", 4.0))
    outro_dur = float(TIMINGS.get("outro_seconds", 4.0))

    build_hero_clip(INTRO_CLIP, intro_dur, reverse_zoom=False)
    normalize_screen_clip()
    build_hero_clip(OUTRO_CLIP, outro_dur, reverse_zoom=True)

    screen_dur = probe_duration(SCREEN_CLIP)
    actual_total_dur = round(intro_dur + screen_dur + outro_dur, 3)
    build_audio_track(actual_total_dur)

    CONCAT_LIST.write_text(
        "\n".join(
            [
                f"file '{INTRO_CLIP.name}'",
                f"file '{SCREEN_CLIP.name}'",
                f"file '{OUTRO_CLIP.name}'",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(CONCAT_LIST),
            "-i",
            str(FINAL_AUDIO),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "copy",
            "-shortest",
            "-movflags",
            "+faststart",
            str(OUT_VIDEO),
        ],
        check=True,
    )
    print(f"[OK] Vídeo final (sem legenda queimada): {OUT_VIDEO.name}")

    srt_path = BASE_DIR / "legendas.srt"
    if srt_path.exists():
        style = (
            "FontName=Ubuntu,FontSize=10.5,Bold=0,"
            "PrimaryColour=&H0088E8FF,OutlineColour=&H40000000,"
            "BorderStyle=1,Outline=1.0,Shadow=0.5,MarginV=24,Alignment=2"
        )
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(OUT_VIDEO),
                "-vf",
                f"subtitles={srt_path.name}:force_style='{style}'",
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "20",
                "-c:a",
                "copy",
                "-movflags",
                "+faststart",
                str(OUT_SUBTITLED),
            ],
            cwd=str(BASE_DIR),
            check=True,
        )
        print(f"[OK] Vídeo final legendado: {OUT_SUBTITLED.name}")


if __name__ == "__main__":
    build_final_video()
