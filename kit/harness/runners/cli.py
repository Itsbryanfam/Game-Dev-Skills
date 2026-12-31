"""Headless agent CLIs. Each needs its vendor's key in the environment:

  claude_code   Claude Code `claude -p`      ANTHROPIC_API_KEY (or CLAUDE_CODE_OAUTH_TOKEN)
  codex         OpenAI Codex `codex exec`    CODEX_API_KEY or OPENAI_API_KEY
  cursor_agent  Cursor CLI `cursor-agent -p` CURSOR_API_KEY
  gemini_cli    Gemini CLI `gemini -p`       GEMINI_API_KEY

These runners have not completed a run on this harness yet (no keys on the
machine that wrote them), so `verified` is False and run logs say so.
"""

import json
import os
import shutil
import subprocess
import time
from pathlib import Path

from .base import Runner, RunResult

BIN_DIRS = [Path.home() / ".local/agent-clis/bin", Path.home() / ".local/bin"]


def _which(name):
    found = shutil.which(name)
    if found:
        return found
    for d in BIN_DIRS:
        if (d / name).exists():
            return str(d / name)
    return None


def _jsonl(text):
    out = []
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("{"):
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return out


class _CliRunner(Runner):
    binary = ""
    key_env: tuple = ()

    def missing_key(self):
        return not any(os.environ.get(k) for k in self.key_env)

    def command(self, prompt, workspace):
        raise NotImplementedError

    def parse(self, stdout, result: RunResult):
        pass

    def run(self, prompt, workspace, timeout_s=1800):
        exe = _which(self.binary)
        if exe is None:
            return RunResult(status="error", note=f"{self.binary} not installed")
        if self.missing_key():
            return RunResult(status="error", note=f"missing key: set one of {', '.join(self.key_env)}")
        workspace = Path(workspace)
        t0 = time.time()
        try:
            p = subprocess.run([exe, *self.command(prompt, workspace)], cwd=workspace, capture_output=True, text=True, timeout=timeout_s)
            status = "ok" if p.returncode == 0 else "error"
            stdout, stderr = p.stdout, p.stderr
        except subprocess.TimeoutExpired as e:
            status, stdout, stderr = "timeout", (e.stdout or b"").decode(errors="ignore") if isinstance(e.stdout, bytes) else (e.stdout or ""), ""
        tdir = workspace.parent / f"{workspace.name}.transcript"
        tdir.mkdir(exist_ok=True)
        (tdir / "stdout.jsonl").write_text(stdout)
        (tdir / "stderr.txt").write_text(stderr)
        res = RunResult(status=status, duration_s=round(time.time() - t0, 1), transcript=str(tdir / "stdout.jsonl"),
                        note="" if self.verified else f"{self.name} runner not yet verified end to end")
        self.parse(stdout, res)
        return res


class ClaudeCodeRunner(_CliRunner):
    name = "claude_code"
    binary = "claude"
    key_env = ("ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN")
    skills_dir = ".claude/skills"

    def command(self, prompt, workspace):
        cmd = ["-p", prompt, "--output-format", "stream-json", "--verbose", "--dangerously-skip-permissions"]
        if self.model:
            cmd += ["--model", self.model]
        return cmd

    def parse(self, stdout, res):
        for ev in _jsonl(stdout):
            if ev.get("type") == "result":
                u = ev.get("usage", {})
                res.input_tokens = (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0)
                res.cache_read_tokens = u.get("cache_read_input_tokens")
                res.cache_write_tokens = u.get("cache_creation_input_tokens")
                res.output_tokens = u.get("output_tokens")
                res.cost_usd = ev.get("total_cost_usd")
                res.turns = ev.get("num_turns")
                if ev.get("is_error"):
                    res.status = "error"
                    res.note = str(ev.get("result"))[:300]
            if ev.get("type") == "assistant":
                for c in ev.get("message", {}).get("content", []):
                    if c.get("type") != "tool_use":
                        continue
                    inp = c.get("input", {})
                    if c.get("name") == "Skill":
                        res.skills_read.append(str(inp.get("skill") or inp.get("command") or ""))
                    path = str(inp.get("file_path") or inp.get("path") or "")
                    if "/.claude/skills/" in path:
                        res.skills_read.append(path.split("/.claude/skills/")[1].split("/")[0])


class CodexRunner(_CliRunner):
    name = "codex"
    binary = "codex"
    key_env = ("CODEX_API_KEY", "OPENAI_API_KEY")
    skills_dir = ".codex/skills"

    def command(self, prompt, workspace):
        cmd = ["exec", "--json", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox", "-C", str(workspace)]
        if self.model:
            cmd += ["--model", self.model]
        return cmd + [prompt]

    def parse(self, stdout, res):
        tin = tout = cached = 0
        for ev in _jsonl(stdout):
            if ev.get("type") == "turn.completed":
                u = ev.get("usage", {})
                tin += u.get("input_tokens") or 0
                cached += u.get("cached_input_tokens") or 0
                tout += u.get("output_tokens") or 0
            item = ev.get("item", {})
            if item.get("type") == "command_execution" and "/.codex/skills/" in str(item.get("command", "")):
                res.skills_read.append(str(item["command"]).split("/.codex/skills/")[1].split("/")[0])
        res.input_tokens, res.output_tokens, res.cache_read_tokens = tin, tout, cached


class CursorAgentRunner(_CliRunner):
    name = "cursor_agent"
    binary = "cursor-agent"
    key_env = ("CURSOR_API_KEY",)
    skills_dir = ".cursor/skills"

    def command(self, prompt, workspace):
        cmd = ["-p", prompt, "--output-format", "stream-json", "--force", "--workspace", str(workspace)]
        if self.model:
            cmd += ["--model", self.model]
        return cmd

    def parse(self, stdout, res):
        for ev in _jsonl(stdout):
            if ev.get("type") == "result":
                u = ev.get("usage") or {}
                res.input_tokens = u.get("input_tokens") or u.get("inputTokens")
                res.output_tokens = u.get("output_tokens") or u.get("outputTokens")
                if ev.get("is_error"):
                    res.status = "error"
            if ev.get("type") == "tool_call":
                text = json.dumps(ev.get("tool_call", {}))
                if "/.cursor/skills/" in text:
                    res.skills_read.append(text.split("/.cursor/skills/")[1].split("/")[0])


class GeminiCliRunner(_CliRunner):
    name = "gemini_cli"
    binary = "gemini"
    key_env = ("GEMINI_API_KEY",)
    skills_dir = ".gemini/skills"

    def command(self, prompt, workspace):
        cmd = ["-p", prompt, "--yolo", "--output-format", "stream-json"]
        if self.model:
            cmd += ["-m", self.model]
        return cmd

    def parse(self, stdout, res):
        for ev in _jsonl(stdout):
            stats = ev.get("stats") or {}
            for m in (stats.get("models") or {}).values():
                t = m.get("tokens", {})
                res.input_tokens = (res.input_tokens or 0) + (t.get("prompt") or t.get("input") or 0)
                res.output_tokens = (res.output_tokens or 0) + (t.get("candidates") or t.get("output") or 0)
            text = json.dumps(ev)
            if "/.gemini/skills/" in text:
                res.skills_read.append(text.split("/.gemini/skills/")[1].split("/")[0])


RUNNERS = {r.name: r for r in (ClaudeCodeRunner, CodexRunner, CursorAgentRunner, GeminiCliRunner)}


def get_cli_runner(name, model=None):
    if name not in RUNNERS:
        raise SystemExit(f"unknown runner {name}. Known CLI runners: {', '.join(RUNNERS)}; also: external, scripted")
    return RUNNERS[name](model=model)
