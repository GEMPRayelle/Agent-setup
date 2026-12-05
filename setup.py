"""Install the Codex and Claude statusline settings for this checkout."""

import hashlib
from io import BytesIO
import json
import os
from pathlib import Path, PurePosixPath
from queue import Empty, Queue
import shlex
import shutil
import subprocess
import sys
import tempfile
from threading import Thread
from time import monotonic
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent
VERSION = "v0.7.0"
RELEASE = (
    f"https://github.com/scottlz0310/agent-statusline/releases/download/{VERSION}/"
    "agent-statusline-x86_64-pc-windows-msvc.zip"
)
ARCHIVE_SHA256 = "f4675ebd5135c5ae8b06813a9247d5cc214a54c1e21f0b9a9103900784addd78"
EXE_SHA256 = "7675d0f5d824da50c6c4eab749efb69d3004f883c678a96fe0a87a3c33d23860"
SERVER = "agent-statusline-context"


def write_atomic(path, data, original=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        pending = Path(file.name)
        file.write(data)
    try:
        if original is not None:
            current = path.read_bytes() if path.exists() else b""
            if current != original:
                raise RuntimeError(f"{path} changed during setup. Run setup again.")
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def git_bash(git):
    configured = os.environ.get("CLAUDE_CODE_GIT_BASH_PATH")
    if configured:
        candidates = [Path(configured)]
    else:
        candidates = [
            Path(git).parent.parent / "bin" / "bash.exe",
            Path(os.environ["ProgramFiles"]) / "Git" / "bin" / "bash.exe",
        ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate.resolve()
    raise RuntimeError("Git Bash was not found. Set CLAUDE_CODE_GIT_BASH_PATH to its bash.exe.")


def install_agent_statusline(programs):
    installed = programs / "agent-setup" / VERSION / "agent-statusline.exe"
    existing = programs / "agent-statusline" / installed.name
    for candidate in (installed, existing):
        if candidate.is_file() and hashlib.sha256(candidate.read_bytes()).hexdigest() == EXE_SHA256:
            return candidate

    print(f"Downloading Agent Statusline {VERSION}...")
    with urlopen(RELEASE, timeout=30) as response:
        archive_bytes = response.read()
    if hashlib.sha256(archive_bytes).hexdigest() != ARCHIVE_SHA256:
        raise RuntimeError("The Agent Statusline release archive checksum does not match.")

    with ZipFile(BytesIO(archive_bytes)) as archive:
        entries = [entry for entry in archive.namelist() if PurePosixPath(entry).name == installed.name]
        if len(entries) != 1:
            raise RuntimeError("Expected one agent-statusline.exe in the release archive.")
        executable = archive.read(entries[0])
    if hashlib.sha256(executable).hexdigest() != EXE_SHA256:
        raise RuntimeError("The Agent Statusline executable checksum does not match.")
    write_atomic(installed, executable)
    return installed


def read_responses(stdout, responses):
    for line in stdout:
        responses.put(line)
    responses.put(None)


def request(stdin, responses, message):
    stdin.write(json.dumps(message) + "\n")
    stdin.flush()
    if "id" not in message:
        return

    deadline = monotonic() + 30
    while monotonic() < deadline:
        try:
            line = responses.get(timeout=max(0, deadline - monotonic()))
        except Empty:
            break
        if line is None:
            raise RuntimeError(f"Codex app-server exited during {message['method']}.")
        reply = json.loads(line)
        if reply.get("id") == message["id"]:
            if "error" in reply:
                raise RuntimeError(f"Codex {message['method']}: {reply['error']['message']}")
            return
    raise RuntimeError(f"Codex did not respond to {message['method']} within 30 seconds.")


def configure_codex(codex, agent, wrapper):
    settings = {
        "features.tui_extensions_statusline": True,
        "mcp_servers.agent-statusline": {
            "command": str(agent), "args": ["mcp", "codex"], "enabled": True,
        },
        f"mcp_servers.{SERVER}": {
            "command": sys.executable,
            "args": ["-u", str(wrapper), str(agent), "mcp", "codex"],
            "enabled": True,
        },
        "tui.status_line_provider": {"server": SERVER, "tool": "statusline"},
    }
    edits = [
        {"keyPath": key, "value": value, "mergeStrategy": "replace"}
        for key, value in settings.items()
    ]
    messages = [
        {"id": 1, "method": "initialize", "params": {
            "clientInfo": {"name": "agent_setup", "version": "1.0"},
            "capabilities": {"experimentalApi": True},
        }},
        {"method": "initialized"},
        {"id": 2, "method": "config/batchWrite", "params": {"edits": edits}},
    ]

    with subprocess.Popen(
        [codex, "app-server", "--listen", "stdio://"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8",
    ) as process:
        responses = Queue()
        reader = Thread(target=read_responses, args=(process.stdout, responses), daemon=True)
        reader.start()
        try:
            for message in messages:
                request(process.stdin, responses, message)
        finally:
            try:
                process.stdin.close()
            except BrokenPipeError:
                pass
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)


def claude_settings(bash, statusline):
    config_dir = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
    path = config_dir / "settings.json"
    original = path.read_bytes() if path.exists() else b""
    settings = json.loads(original.decode("utf-8-sig")) if original.strip() else {}
    if not isinstance(settings, dict):
        raise RuntimeError(f"{path} must contain a JSON object.")
    current = settings.get("statusLine")
    new_statusline = dict(current) if isinstance(current, dict) else {}
    command = f"{shlex.quote(bash.as_posix())} {shlex.quote(statusline.as_posix())}"
    new_statusline.update(type="command", command=command)
    if current == new_statusline:
        return None

    settings["statusLine"] = new_statusline
    updated = (json.dumps(settings, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    return path, updated, original


def main():
    if os.name != "nt":
        raise RuntimeError("This setup targets Windows with Git for Windows.")
    commands = {name: shutil.which(name) for name in ("codex", "claude", "git", "jq")}
    missing = [name for name, path in commands.items() if path is None]
    if missing:
        raise RuntimeError(f"Install these commands and reopen PowerShell: {', '.join(missing)}.")

    wrapper = (ROOT / "codex" / "agent-statusline-context.py").resolve(strict=True)
    statusline = (ROOT / "claude" / "statusline.sh").resolve(strict=True)
    update = claude_settings(git_bash(commands["git"]), statusline)
    agent = install_agent_statusline(Path(os.environ["LOCALAPPDATA"]) / "Programs")

    configure_codex(commands["codex"], agent, wrapper)
    print("Codex statusline configured.")
    if update is not None:
        path, content, original = update
        write_atomic(path, content, original=original)
    print("Claude Code statusline configured. Reopen both CLIs to check their footers.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        sys.exit(f"Setup failed: {error}")
