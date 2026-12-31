"""Scripted runner: no model. Copies a reference fixture and applies the arm's
fixture settings. Two uses:
  - CI and self-tests: known-answer checks that the measurement and statistics
    detect differences we planted on purpose.
  - Dose controls: one build at several settings (for example juice none,
    medium and extreme) to check the model judge against published player data.
It must never be used to claim anything about a skill.
"""

import json
import shutil
import time
from pathlib import Path

from .base import RunResult


class ScriptedRunner:
    name = "scripted"
    verified = True

    def __init__(self, model=None, **opts):
        self.model = "none"

    def build(self, fixture: Path, dest: Path, settings: dict, seed: int) -> RunResult:
        t0 = time.time()
        dest = Path(dest)
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(fixture, dest, ignore=shutil.ignore_patterns(".godot"))
        if (dest / "config.js").exists():
            cfg = {"inputDelayMs": 0, "accelTime": 0, "juice": 0, "seed": seed}
            cfg.update(settings)
            (dest / "config.js").write_text(f"window.FIXTURE = {json.dumps(cfg)};\n")
        elif (dest / "config.json").exists():
            cfg = json.loads((dest / "config.json").read_text())
            cfg.update({"seed": seed, **settings})
            (dest / "config.json").write_text(json.dumps(cfg) + "\n")
        return RunResult(status="ok", duration_s=round(time.time() - t0, 2), input_tokens=0, output_tokens=0, cost_usd=0.0)
