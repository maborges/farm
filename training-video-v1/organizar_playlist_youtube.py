#!/usr/bin/env python3
"""Organiza os vídeos da série training-video-v1 no YouTube e monta a playlist na ordem do README.md."""

from __future__ import annotations

import argparse
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import Resource, build

SCOPES = ["https://www.googleapis.com/auth/youtube"]
BASE_DIR = Path(__file__).resolve().parent
README_PATH = BASE_DIR / "README.md"
CLIENT_SECRETS_PATH = BASE_DIR / "client_secrets.json"
TOKEN_PATH = BASE_DIR / "token.json"

CODE_RE = re.compile(r"^(\d{2})(?:[.\s](\d+[a-z]?))?(?:[-_\s]|$)", re.IGNORECASE)


def extract_code(text: str) -> str | None:
    """Extrai o código da aula (ex: '01', '05.4', '05.8b') aceitando ponto ou espaço."""
    match = CODE_RE.match(text.strip())
    if not match:
        return None
    major = match.group(1)
    minor = match.group(2)
    return f"{major}.{minor}".lower() if minor else major.lower()


@dataclass(frozen=True)
class Lesson:
    """Representa uma aula extraída do README.md."""

    code: str
    folder: str
    title: str
    description: str


def clean_markdown(text: str) -> str:
    """Remove formatação markdown simples para uso em título/descrição do YouTube."""
    cleaned = re.sub(r"[`*]", "", text)
    return re.sub(r"\s+", " ", cleaned).strip()


def parse_lessons_from_readme(readme_path: Path) -> list[Lesson]:
    """Lê a seção 'Ordem das Aulas' do README.md e retorna as aulas em ordem."""
    lines = readme_path.read_text(encoding="utf-8").splitlines()
    lessons: list[Lesson] = []
    item_re = re.compile(r"^\d+\.\s+\*\*`([^`/]+)/`\*\*\s+—\s+(.+)$")

    i = 0
    while i < len(lines):
        match = item_re.match(lines[i].strip())
        if not match:
            i += 1
            continue

        folder = match.group(1)
        rest = match.group(2).strip()
        code = extract_code(folder) or folder.lower()

        bullets: list[str] = []
        j = i + 1
        while j < len(lines) and lines[j].startswith("   - "):
            bullet_text = clean_markdown(lines[j][5:])
            if not bullet_text.lower().startswith("regra de roteiro:"):
                bullets.append(f"• {bullet_text}")
            j += 1

        title, summary = _extract_title_and_summary(code, rest)
        desc_parts = [summary] if summary else []
        if bullets:
            desc_parts.append("\n".join(bullets))
        desc_parts.append("Série de Treinamento DeepFarms.")
        description = "\n\n".join(desc_parts)[:4900]

        lessons.append(Lesson(code=code, folder=folder, title=title[:100], description=description))
        i = j

    return lessons


def _extract_title_and_summary(code: str, rest: str) -> tuple[str, str]:
    """Separa título da aula e resumo complementar a partir da linha do README."""
    quoted = re.match(r"^`([^`]+)`\s*(?:\((.+)\)\.?)?$", rest)
    if quoted:
        title = clean_markdown(quoted.group(1))
        summary = clean_markdown(quoted.group(2) or "")
        return title, summary.capitalize() if summary else ""

    head = rest.split(":", 1)[0]
    return f"{code} - {clean_markdown(head)}", ""


def get_youtube_client(auth_paste: bool = False) -> Resource:
    """Autentica via OAuth 2.0 e retorna o cliente da YouTube Data API v3."""
    if not CLIENT_SECRETS_PATH.exists():
        raise FileNotFoundError(f"Arquivo não encontrado: {CLIENT_SECRETS_PATH}")

    creds: Credentials | None = None
    if TOKEN_PATH.exists():
        creds = Credentials.from_authorized_user_file(str(TOKEN_PATH), SCOPES)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            flow = InstalledAppFlow.from_client_secrets_file(str(CLIENT_SECRETS_PATH), SCOPES)
            if auth_paste:
                os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = "1"
                flow.redirect_uri = "http://localhost:8085/"
                auth_url, _ = flow.authorization_url(prompt="consent", access_type="offline")
                print("\nAbra esta URL no navegador:\n")
                print(auth_url)
                redirect_url = input("\nDepois de autorizar, cole aqui a URL completa da barra de endereço: ").strip()
                flow.fetch_token(authorization_response=redirect_url)
                creds = flow.credentials
            else:
                creds = flow.run_local_server(port=8085)
        TOKEN_PATH.write_text(creds.to_json(), encoding="utf-8")

    return build("youtube", "v3", credentials=creds)


def list_channel_uploads(youtube: Resource) -> dict[str, dict]:
    """Lista os vídeos enviados do canal mapeados pelo código da aula (ex: '01', '05.8b')."""
    ch_resp = youtube.channels().list(part="contentDetails", mine=True).execute()
    uploads_id = ch_resp["items"][0]["contentDetails"]["relatedPlaylists"]["uploads"]

    videos_by_code: dict[str, dict] = {}
    page_token: str | None = None

    while True:
        pl_resp = (
            youtube.playlistItems()
            .list(part="snippet,contentDetails", playlistId=uploads_id, maxResults=50, pageToken=page_token)
            .execute()
        )
        for item in pl_resp.get("items", []):
            title = item["snippet"]["title"].strip()
            code = extract_code(title)
            if not code:
                continue
            videos_by_code.setdefault(
                code,
                {
                    "video_id": item["contentDetails"]["videoId"],
                    "current_title": title,
                },
            )
        page_token = pl_resp.get("nextPageToken")
        if not page_token:
            break

    return videos_by_code


def find_or_create_playlist(
    youtube: Resource, playlist_title: str, privacy: str, playlist_id: str | None
) -> tuple[str, bool]:
    """Retorna (playlist_id, is_new) da playlist existente ou recém-criada."""
    if playlist_id:
        return playlist_id, False

    page_token: str | None = None
    while True:
        resp = youtube.playlists().list(part="snippet", mine=True, maxResults=50, pageToken=page_token).execute()
        for item in resp.get("items", []):
            if item["snippet"]["title"].strip().lower() == playlist_title.strip().lower():
                return item["id"], False
        page_token = resp.get("nextPageToken")
        if not page_token:
            break

    created = (
        youtube.playlists()
        .insert(
            part="snippet,status",
            body={
                "snippet": {
                    "title": playlist_title,
                    "description": "Série completa de videoaulas de treinamento do DeepFarms.",
                },
                "status": {"privacyStatus": privacy},
            },
        )
        .execute()
    )
    time.sleep(2)
    return created["id"], True


def list_playlist_video_ids(youtube: Resource, playlist_id: str) -> set[str]:
    """Retorna os IDs de vídeo já presentes na playlist."""
    existing: set[str] = set()
    page_token: str | None = None
    while True:
        resp = (
            youtube.playlistItems()
            .list(part="contentDetails", playlistId=playlist_id, maxResults=50, pageToken=page_token)
            .execute()
        )
        for item in resp.get("items", []):
            existing.add(item["contentDetails"]["videoId"])
        page_token = resp.get("nextPageToken")
        if not page_token:
            break
    return existing


def update_video_metadata(youtube: Resource, video_id: str, lesson: Lesson, privacy: str | None) -> None:
    """Atualiza título, descrição e opcionalmente privacidade de um vídeo."""
    current = youtube.videos().list(part="snippet,status", id=video_id).execute()["items"][0]
    snippet = current["snippet"]
    snippet["title"] = lesson.title
    snippet["description"] = lesson.description
    snippet.setdefault("categoryId", "27")

    body: dict = {"id": video_id, "snippet": snippet}
    parts = ["snippet"]
    if privacy:
        body["status"] = {
            "privacyStatus": privacy,
            "selfDeclaredMadeForKids": False,
        }
        parts.append("status")

    youtube.videos().update(part=",".join(parts), body=body).execute()


def main() -> None:
    parser = argparse.ArgumentParser(description="Organiza vídeos do DeepFarms no YouTube.")
    parser.add_argument("--playlist-title", default="DeepFarms — Treinamento Completo", help="Nome da playlist.")
    parser.add_argument("--playlist-id", default=None, help="ID de uma playlist já existente (opcional).")
    parser.add_argument(
        "--privacy",
        choices=["private", "unlisted", "public"],
        default=None,
        help="Define privacidade dos vídeos e da playlist (padrão: mantém a dos vídeos e cria playlist unlisted).",
    )
    parser.add_argument("--apply", action="store_true", help="Aplica as alterações no YouTube (sem isso, apenas simula).")
    parser.add_argument(
        "--auth-paste",
        action="store_true",
        help="Autenticação manual colando a URL de retorno no terminal.",
    )
    args = parser.parse_args()

    lessons = parse_lessons_from_readme(README_PATH)
    print(f"Aulas lidas do README.md: {len(lessons)}")

    youtube = get_youtube_client(auth_paste=args.auth_paste)
    uploaded = list_channel_uploads(youtube)

    matched: list[tuple[Lesson, dict]] = []
    missing: list[Lesson] = []
    for lesson in lessons:
        if lesson.code in uploaded:
            matched.append((lesson, uploaded[lesson.code]))
        else:
            missing.append(lesson)

    print(f"Vídeos encontrados no canal: {len(matched)}/{len(lessons)}")
    if missing:
        print("Ainda não encontrados no canal:")
        for lesson in missing:
            print(f"  - [{lesson.code}] {lesson.title}")

    print("\nPlano de atualização:")
    for lesson, info in matched:
        print(f"  [{lesson.code}] '{info['current_title']}' -> '{lesson.title}'")

    if not args.apply:
        print("\nModo simulação (--dry-run). Rode novamente com --apply para aplicar no YouTube.")
        return

    playlist_privacy = args.privacy or "unlisted"
    playlist_id, is_new_playlist = find_or_create_playlist(
        youtube, args.playlist_title, playlist_privacy, args.playlist_id
    )
    if not is_new_playlist and args.privacy:
        youtube.playlists().update(
            part="snippet,status",
            body={
                "id": playlist_id,
                "snippet": {
                    "title": args.playlist_title,
                    "description": "Série completa de videoaulas de treinamento do DeepFarms.",
                },
                "status": {"privacyStatus": args.privacy},
            },
        ).execute()
    existing_in_playlist = set() if is_new_playlist else list_playlist_video_ids(youtube, playlist_id)
    print(f"\nPlaylist ID: {playlist_id} (https://www.youtube.com/playlist?list={playlist_id})")

    for idx, (lesson, info) in enumerate(matched):
        video_id = info["video_id"]
        update_video_metadata(youtube, video_id, lesson, args.privacy)
        if video_id not in existing_in_playlist:
            youtube.playlistItems().insert(
                part="snippet",
                body={
                    "snippet": {
                        "playlistId": playlist_id,
                        "position": idx,
                        "resourceId": {"kind": "youtube#video", "videoId": video_id},
                    }
                },
            ).execute()
            status_msg = "adicionado à playlist"
        else:
            status_msg = "já estava na playlist"
        print(f"  OK [{lesson.code}] {lesson.title} ({status_msg})")


if __name__ == "__main__":
    main()
