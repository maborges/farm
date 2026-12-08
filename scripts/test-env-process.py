#!/usr/bin/env python3
"""Launch and identify process groups owned by scripts/test-env.sh."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def process_info(pid: int) -> tuple[int, int, str, str, str] | None:
    """Return process group, session, start token, cwd and command line."""
    try:
        stat = Path(f"/proc/{pid}/stat").read_text()
        fields = stat[stat.rfind(")") + 2 :].split()
        group, session, start = int(fields[2]), int(fields[3]), fields[19]
        cwd = os.readlink(f"/proc/{pid}/cwd")
        command = Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace").strip()
        return group, session, start, cwd, command
    except (OSError, ValueError, IndexError):
        return None


def matching_command(name: str, root: Path, cwd: str, command: str) -> bool:
    """Match a known DeepFarms dev command and its project working directory."""
    if name == "api":
        return cwd == str(root / "services/api") and all(
            part in command for part in ("uvicorn", "main:app", "--port 8000")
        )
    if name in {"web", "campo", "agro"}:
        app_dir = root / "apps" / name
        mode = "start" if "start" in command else "dev"
        pnpm_command = str(app_dir) in command and "pnpm" in command and mode in command
        next_command = cwd == str(app_dir) and "next" in command and mode in command
        return pnpm_command or next_command
    if name == "worker":
        return "scripts/run_worker.py" in command
    return False


def group_matches(name: str, root: Path, group: int, session: int) -> bool:
    if group != session:
        return False
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        info = process_info(int(entry.name))
        if info and info[0] == group and info[1] == session:
            if matching_command(name, root, info[3], info[4]):
                return True
    return False


def write_pid_file(path: Path, pid: int, start: str) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(f"{pid}\n{start}\n", encoding="ascii")
    temporary.replace(path)


def check_pid_file(name: str, root: Path, path: Path) -> int | None:
    try:
        lines = path.read_text(encoding="ascii").splitlines()
        pid, start = int(lines[0]), lines[1]
    except (OSError, ValueError, IndexError):
        return None
    info = process_info(pid)
    if info and info[0] == pid and info[1] == pid and info[2] == start:
        if group_matches(name, root, pid, pid):
            return pid
    if info is None and group_matches(name, root, pid, pid):
        return pid
    return None


def adopt_listener(name: str, root: Path, path: Path, port: int) -> int | None:
    """Adopt a prior script launch only when its dedicated group matches exactly."""
    try:
        output = subprocess.check_output(
            ["lsof", "-t", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    for raw_pid in output.splitlines():
        try:
            listener = process_info(int(raw_pid))
        except ValueError:
            continue
        if not listener or listener[0] != listener[1]:
            continue
        group, session = listener[0], listener[1]
        if not group_matches(name, root, group, session):
            continue
        leader = process_info(group)
        start = leader[2] if leader else f"session-{session}"
        write_pid_file(path, group, start)
        return group
    return None


def adopt_owned_session(name: str, root: Path, path: Path) -> int | None:
    """Recover an older detached dev process even if Next moved to another port."""
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        pid = int(entry.name)
        info = process_info(pid)
        if not info or info[0] != pid or info[1] != pid:
            continue
        if group_matches(name, root, pid, pid):
            write_pid_file(path, pid, info[2])
            return pid
    return None


def clear_stale_next_lock(name: str, root: Path, port: int) -> bool:
    """Remove a Next dev lock only when its app has no live server or port owner."""
    app_dir = root / "apps" / name
    lock_path = app_dir / ".next/dev/lock"
    if not lock_path.exists():
        return True
    try:
        listeners = subprocess.check_output(
            ["lsof", "-t", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN"],
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.CalledProcessError):
        listeners = ""
    if listeners.strip():
        return False
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        info = process_info(int(entry.name))
        is_next_process = info and info[3] == str(app_dir) and "next" in info[4] and "dev" in info[4]
        is_pnpm_process = info and str(app_dir) in info[4] and "pnpm" in info[4] and "dev" in info[4]
        if is_next_process or is_pnpm_process:
            return False
    lock_path.unlink(missing_ok=True)
    return True


def launch(name: str, root: Path, workdir: Path, log_path: Path, pid_path: Path, command: list[str]) -> None:
    environment = os.environ.copy()
    environment["DEEPFARMS_TEST_ENV_SERVICE"] = name
    with log_path.open("ab", buffering=0) as log_file:
        process = subprocess.Popen(
            command,
            cwd=workdir,
            env=environment,
            stdin=subprocess.DEVNULL,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            start_new_session=True,
            close_fds=True,
        )
    info = process_info(process.pid)
    if info is None:
        raise RuntimeError(f"Não foi possível registrar o processo {name}.")
    write_pid_file(pid_path, process.pid, info[2])


def main() -> int:
    action, name, root_text, *args = sys.argv[1:]
    root = Path(root_text).resolve()
    if action == "launch":
        workdir, log_path, pid_path, *command = args
        launch(name, root, Path(workdir), Path(log_path), Path(pid_path), command)
        return 0
    if action == "check":
        return 0 if check_pid_file(name, root, Path(args[0])) else 1
    if action == "adopt":
        pid = adopt_listener(name, root, Path(args[0]), int(args[1]))
        if pid:
            print(pid)
            return 0
        return 1
    if action == "adopt-session":
        pid = adopt_owned_session(name, root, Path(args[0]))
        if pid:
            print(pid)
            return 0
        return 1
    if action == "clear-next-lock":
        return 0 if clear_stale_next_lock(name, root, int(args[0])) else 1
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
