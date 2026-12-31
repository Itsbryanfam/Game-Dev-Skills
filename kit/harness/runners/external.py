"""External runner: the harness writes each job to a dispatch folder and some
other agent fills it in. This is how a coordinating agent (for example a Cursor
cloud agent launching workers) or a person runs builds the harness cannot launch
itself.

dispatch_root/<job_id>/PROMPT.md    the exact text to give the builder
dispatch_root/<job_id>/build/       where the builder writes the game
dispatch_root/<job_id>/DONE         written last; may hold JSON with usage
"""

import json
import shutil
import time
from pathlib import Path

from ..util import now_iso, write_json
from .base import RunResult

WRAPPER = """{prompt}
## Where to put it

Write the finished game into this folder: `{build_dir}`
Work only inside that folder (use /tmp for scratch). Do not read or change other folders.
This task produces files only: do not create git branches, commits or pull requests.
When the game is finished, create the file `{done}` and reply with one line: done.
"""


class ExternalRunner:
    name = "external"
    verified = True

    def __init__(self, dispatch_root, model=None, **opts):
        self.root = Path(dispatch_root)
        self.model = model

    def job_dir(self, job_id):
        return self.root / job_id

    def dispatch(self, job_id, prompt):
        d = self.job_dir(job_id)
        (d / "build").mkdir(parents=True, exist_ok=True)
        text = WRAPPER.format(prompt=prompt.rstrip() + "\n", build_dir=d / "build", done=d / "DONE")
        (d / "PROMPT.md").write_text(text)
        write_json(d / "dispatched.json", {"at": now_iso(), "t": time.time()})
        return d / "PROMPT.md"

    def poll(self, job_id, dest: Path) -> RunResult:
        d = self.job_dir(job_id)
        done = d / "DONE"
        if not done.exists():
            return RunResult(status="pending")
        usage = {}
        try:
            usage = json.loads(done.read_text() or "{}")
        except json.JSONDecodeError:
            pass
        dest = Path(dest)
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(d / "build", dest, ignore=shutil.ignore_patterns("node_modules", ".godot", ".git"))
        t0 = None
        try:
            t0 = json.loads((d / "dispatched.json").read_text())["t"]
        except Exception:
            pass
        finished = usage.get("finished_t") or done.stat().st_mtime
        return RunResult(
            status="ok",
            duration_s=round(finished - t0, 1) if t0 else None,
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            note=usage.get("note", "external runner: tokens unknown unless the dispatcher records them"),
        )
