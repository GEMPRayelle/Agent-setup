"""Add exact context tokens and remaining quota bars to Agent Statusline."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


SERVER = "agent-statusline-context"
RESOURCE = "ui://agent-statusline/footer"
STATE_KEY = "com.openai/codex-statusline-state"
CONTEXT_LABEL = re.compile(r"(?P<icon>.*?)Ctx:\s*\d+%")
CONTEXT_TOKENS = re.compile(r"\([\d,]+k? tok\)")
QUOTA_LABEL = re.compile(
    r"(?P<icon>⏳[ \t]+)(?P<label>(?:[^\r\n]*[ \t]+)?(?P<window>5h|7d))"
    r":[ \t]*(?P<used>\d+)%(?:[ \t]+\(rst (?P<reset>[^()\r\n]+)\))?"
)
TUI_SECTION = re.compile(rb"(?ms)^\[tui\][ \t]*\r?\n.*?(?=^[ \t]*\[|\Z)")
PROVIDER = re.compile(
    rb'(?m)^([ \t]*status_line_provider[ \t]*=[ \t]*\{[ \t]*server[ \t]*=[ \t]*")'
    rb'(agent-statusline(?:-context)?)("[ \t]*,[ \t]*tool[ \t]*=[ \t]*"statusline"[ \t]*\})'
)


def text_leaf(node):
    if isinstance(node, str):
        return node
    if isinstance(node, dict) and node.get("type") == "text":
        children = node.get("children", [])
        if len(children) == 1 and isinstance(children[0], str):
            return children[0]
    return ""


def replace_context(tree, context_text):
    if not isinstance(tree, dict):
        return False

    children = tree.get("children", [])
    for index, (label, gap, token_count) in enumerate(zip(children, children[1:], children[2:])):
        match = CONTEXT_LABEL.fullmatch(text_leaf(label))
        if match and text_leaf(gap).isspace() and CONTEXT_TOKENS.fullmatch(text_leaf(token_count)):
            text = match["icon"] + context_text
            replacement = {**label, "children": [text]} if isinstance(label, dict) else text
            # Preserve the label's style and the spacing after the whole context field.
            children[index : index + 3] = [replacement]
            return True

    return any(replace_context(child, context_text) for child in children)


def format_quota(node, resets):
    match = QUOTA_LABEL.fullmatch(text_leaf(node))
    if match:
        remaining = 100 - min(100, int(match["used"]))
        filled = remaining // 10
        bar = "█" * filled + "░" * (10 - filled)
        if match["reset"]:
            duration = re.sub(r"(?<=[dh])(?=\d)", " ", match["reset"])
            resets.append((match["window"], f'{match["label"]} rst - {duration}'))
        text = f'{match["icon"]}{match["label"]} {bar} {remaining}%'
        return {**node, "children": [text]} if isinstance(node, dict) else text

    if isinstance(node, dict) and "children" in node:
        node["children"] = [format_quota(child, resets) for child in node["children"]]
    return node


def replace_quotas(tree):
    if not isinstance(tree, dict) or "children" not in tree:
        return tree

    children = tree["children"]
    resets = []
    last_reset_index = None
    for index, child in enumerate(children):
        before = len(resets)
        children[index] = format_quota(child, resets)
        if len(resets) > before:
            last_reset_index = index

    if last_reset_index is not None:
        # Insert before the next line break, after every item on the quota line.
        row_end = next(
            (index for index in range(last_reset_index + 1, len(children))
             if "\n" in text_leaf(children[index])),
            len(children),
        )
        resets.sort(key=lambda reset: reset[0])
        summary = ", ".join(text for _, text in resets)
        children.insert(row_end, f"  ({summary})")
    return tree


def update_footer(request, reply):
    params = request.get("params") or {}
    if params.get("uri") != RESOURCE:
        return

    state = (params.get("_meta") or {}).get(STATE_KEY) or {}
    thread = state.get("thread") or {}
    context = (thread.get("usage") or {}).get("context") or {}
    used = context.get("used_tokens")
    maximum = context.get("context_window_size")
    context_text = None
    if used is not None:
        if maximum is not None and maximum > 0:
            context_text = f"{used:,}/{maximum:,} ({100 * used / maximum:.1f}%)"
        else:
            percentage = context.get("used_percentage")
            usage = f"{percentage:.1f}%" if percentage is not None else "—"
            context_text = f"{used:,}/— ({usage})"

    for resource in reply.get("result", {}).get("contents", []):
        if resource.get("uri") == RESOURCE and resource.get("mimeType") == "application/json":
            tree = json.loads(resource["text"])
            if context_text is not None:
                replace_context(tree, context_text)
            resource["text"] = json.dumps(replace_quotas(tree), ensure_ascii=False)


def serve(upstream):
    with subprocess.Popen(upstream, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        try:
            for line in sys.stdin.buffer:
                request = json.loads(line)
                child.stdin.write(line)
                child.stdin.flush()
                if "id" not in request:
                    continue

                response = child.stdout.readline()
                if not response:
                    raise RuntimeError("Agent Statusline closed its output unexpectedly.")
                if request.get("method") == "resources/read":
                    reply = json.loads(response)
                    update_footer(request, reply)
                    response = (json.dumps(reply) + "\n").encode("utf-8")
                sys.stdout.buffer.write(response)
                sys.stdout.buffer.flush()
        finally:
            child.stdin.close()
            child.stdout.close()


def selected_provider(config):
    section = TUI_SECTION.search(config)
    match = PROVIDER.search(section.group()) if section else None
    if not match:
        raise RuntimeError("Select Agent Statusline in Codex before installing the context display.")
    start, end = match.span(2)
    return slice(section.start() + start, section.start() + end)


def install():
    codex = shutil.which("codex")
    if not codex:
        raise RuntimeError("Codex CLI is unavailable in this PowerShell session.")

    config_root = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
    config_path = config_root / "config.toml"
    selected_provider(config_path.read_bytes())

    registration = json.loads(
        subprocess.check_output([codex, "mcp", "get", "agent-statusline", "--json"], encoding="utf-8")
    )
    upstream = registration["transport"]
    if upstream["type"] != "stdio":
        raise RuntimeError("The Agent Statusline registration must use stdio.")

    destination = Path(os.environ["LOCALAPPDATA"]) / "Programs" / SERVER / Path(__file__).name
    destination.parent.mkdir(parents=True, exist_ok=True)
    if Path(__file__).resolve() != destination.resolve():
        shutil.copyfile(__file__, destination)
    subprocess.run(
        [codex, "mcp", "add", SERVER, "--", sys.executable, "-u", str(destination),
         upstream["command"], *upstream["args"]],
        check=True,
    )

    current = config_path.read_bytes()
    span = selected_provider(current)
    updated = current[: span.start] + SERVER.encode("ascii") + current[span.stop :]
    if updated != current:
        with tempfile.NamedTemporaryFile(dir=config_root, delete=False) as handle:
            staged = Path(handle.name)
            handle.write(updated)
        try:
            if config_path.read_bytes() != current:
                raise RuntimeError("Codex settings changed during setup. Run this installer again.")
            staged.replace(config_path)
        finally:
            staged.unlink(missing_ok=True)
    print("Agent Statusline context display is selected. Reopen Codex CLI.")


if __name__ == "__main__":
    if sys.argv[1:] == ["--install"]:
        try:
            install()
        except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
            sys.exit(str(error))
    elif len(sys.argv) > 1:
        serve(sys.argv[1:])
    else:
        sys.exit("Pass --install or the Agent Statusline executable and its arguments.")
