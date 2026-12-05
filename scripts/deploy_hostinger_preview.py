#!/usr/bin/env python3
"""Experimental local orchestrator for the existing Farm Hostinger release flow."""
from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import subprocess
import sys
import time
from pathlib import Path

COMPONENTS = ("backend", "web", "campo", "agro")
HEALTH_URLS = {
    "backend": "http://127.0.0.1:8000/health/ready",
    "web": "http://127.0.0.1:3000/login",
    "campo": "http://127.0.0.1:3002/home",
    "agro": "http://127.0.0.1:3004/",
}
SHA = re.compile(r"[0-9a-f]{40}\Z")
HOST = re.compile(r"[A-Za-z0-9_.-]+\Z")
USER = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]*\Z")
REPO = Path(__file__).resolve().parents[1]


def fail(message: str) -> None:
    raise SystemExit(f"Erro: {message}")


def run(args: list[str], *, capture: bool = False, cwd: Path | None = None) -> str:
    result = subprocess.run(args, cwd=cwd, text=True, capture_output=capture, check=False)
    if result.returncode:
        fail(f"comando falhou ({result.returncode}): {shlex.join(args[:4])}")
    return result.stdout.strip() if capture else ""


def git(*args: str) -> str:
    return run(["git", *args], capture=True, cwd=REPO)


def runs_for_sha(sha: str) -> set[int]:
    raw = run([
        "gh", "run", "list", "--workflow", "publish-images.yml", "--branch", "main",
        "--event", "workflow_dispatch", "--limit", "50",
        "--json", "databaseId,headSha,createdAt,status",
    ], capture=True, cwd=REPO)
    return {int(item["databaseId"]) for item in json.loads(raw) if item.get("headSha") == sha}


def new_run_id(sha: str, previous: set[int]) -> int:
    for _ in range(30):
        fresh = runs_for_sha(sha) - previous
        if fresh:
            return max(fresh)
        time.sleep(2)
    fail("workflow não apareceu no GitHub após 60 segundos; confira o Actions antes de tentar novamente")


def ssh_command(args: argparse.Namespace) -> list[str]:
    command = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-p", str(args.port)]
    if args.key:
        command += ["-i", str(Path(args.key).expanduser())]
    return command + [f"{args.user}@{args.host}"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sha", help="commit completo publicado em main; padrão: HEAD local")
    parser.add_argument("--publish", action="store_true", help="aciona e aguarda publish-images.yml")
    parser.add_argument("--base-sha", help="último SHA publicado; obrigatório com --publish")
    parser.add_argument("--host", default=os.getenv("DEEPFARMS_DEPLOY_HOST"))
    parser.add_argument("--user", default=os.getenv("DEEPFARMS_DEPLOY_USER", "deepfarms"))
    parser.add_argument("--port", type=int, default=int(os.getenv("DEEPFARMS_DEPLOY_PORT", "22")))
    parser.add_argument("--key", default=os.getenv("DEEPFARMS_DEPLOY_SSH_KEY"))
    parser.add_argument("--migrate", action="store_true", help="passa --migrate à CLI da VPS")
    parser.add_argument("--dry-run", action="store_true", help="mostra o plano, sem rede ou alterações")
    parser.add_argument("components", nargs="*", choices=COMPONENTS, metavar="COMPONENTE")
    args = parser.parse_args()

    sha = (args.sha or git("rev-parse", "HEAD")).lower()
    if not SHA.fullmatch(sha):
        fail("--sha deve conter 40 caracteres hexadecimais")
    if args.publish:
        if not args.base_sha or not SHA.fullmatch(args.base_sha.lower()):
            fail("--publish exige --base-sha com SHA completo")
        args.base_sha = args.base_sha.lower()
        if args.base_sha == sha:
            fail("--base-sha igual ao commit alvo não gera imagens")
    if not args.host or not HOST.fullmatch(args.host):
        fail("informe --host ou DEEPFARMS_DEPLOY_HOST (hostname ou IP)")
    if not USER.fullmatch(args.user) or not 1 <= args.port <= 65535:
        fail("usuário ou porta SSH inválidos")
    if args.key and not Path(args.key).expanduser().is_file():
        fail("chave SSH não encontrada")
    if len(args.components) != len(set(args.components)):
        fail("componentes repetidos")

    selected = list(args.components)
    remote = ["deploy_hostinger", sha, *selected]
    if args.migrate:
        remote.append("--migrate")
    print(f"Commit: {sha}")
    print(f"Destino: {args.user}@{args.host}:{args.port}")
    print(f"Componentes: {', '.join(selected) if selected else 'detecção pela CLI da VPS'}")
    print(f"Publicação: {'sim' if args.publish else 'imagens já publicadas'}; migrations: {'sim' if args.migrate else 'não'}")
    if args.dry_run:
        print("Simulação concluída: nenhum workflow, SSH, deploy ou migration executado.")
        return

    local_head = git("rev-parse", "HEAD").lower()
    if sha != local_head:
        fail("o SHA alvo precisa ser o HEAD local para evitar publicar o commit errado")
    remote_refs = git("ls-remote", "origin", "refs/heads/main").split()
    if not remote_refs:
        fail("não foi possível resolver origin/main")
    remote_main = remote_refs[0].lower()
    if remote_main != sha:
        fail("HEAD local difere de origin/main; envie o commit antes do deploy")
    if args.publish:
        if args.base_sha != "0" * 40:
            run(["git", "merge-base", "--is-ancestor", args.base_sha, sha], cwd=REPO)
        previous = runs_for_sha(sha)
        print("Acionando publish-images.yml; a validação do CI e aprovação do ambiente podem levar tempo.", flush=True)
        run(["gh", "workflow", "run", "publish-images.yml", "--ref", "main", "-f", "approve_publish=true", "-f", f"base_sha={args.base_sha}"], cwd=REPO)
        run_id = new_run_id(sha, previous)
        print(f"Aguardando workflow {run_id}...", flush=True)
        run(["gh", "run", "watch", str(run_id), "--exit-status"], cwd=REPO)
    else:
        print("Usando imagens já publicadas no GHCR.", flush=True)

    ssh = ssh_command(args)
    print("Executando CLI existente na VPS...", flush=True)
    run([*ssh, shlex.join(remote)])
    checks = selected or list(COMPONENTS)
    for component in checks:
        url = HEALTH_URLS[component]
        check = f"for i in $(seq 1 15); do curl -fsS -o /dev/null {shlex.quote(url)} && exit 0; sleep 2; done; exit 1"
        print(f"Verificando {component}: {url}", flush=True)
        run([*ssh, check])
    print("Deploy e verificações HTTP concluídos.")


if __name__ == "__main__":
    main()
