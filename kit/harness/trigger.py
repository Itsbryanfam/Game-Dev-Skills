"""Does a skill fire when it should, and stay quiet when it shouldn't?

Tested apart from content (reference study R20, working decision 7). A skill's
trigger.yaml lists three kinds of organic prompts:
  should     the skill should fire
  near_miss  shares the skill's words or topic, but the skill should not fire
  none       unrelated game work
plus decoy skills installed alongside it. Each probe runs a real agent in a
fresh folder with a short budget and records whether the skill's body was
loaded: from the runner's tool calls, or from a nonce hidden in the body
appearing in the transcript (frontmatter-only scans never see the nonce).
"""

import shutil
from pathlib import Path

from .experiment import blinding_violations
from .runners.cli import get_cli_runner
from .skills import load_skill
from .stats import wilson
from .util import opaque_id, read_yaml, resolve, write_json

SKELETON_README = "# my-game\n\nA small game project.\n"


def run_trigger(skill_dir, runner_name, model, out_dir, trials=1, timeout_s=180, router=None):
    skill_dir = resolve(skill_dir)
    spec = read_yaml(skill_dir / "trigger.yaml")
    skill = load_skill(skill_dir)
    decoys = [load_skill(resolve(d)) for d in spec.get("decoys", [])]
    extra = [load_skill(resolve(router))] if router else []
    runner = get_cli_runner(runner_name, model)
    out_dir = Path(out_dir)
    rows = []
    for kind in ("should", "near_miss", "none"):
        for prompt in spec.get(kind, []):
            bad = blinding_violations(prompt)
            if bad:
                raise SystemExit(f"trigger prompt contains {bad}: {prompt!r}")
            for t in range(trials):
                ws = out_dir / "ws" / f"{kind}-{opaque_id(6)}" / "my-game"
                if ws.exists():
                    shutil.rmtree(ws)
                ws.mkdir(parents=True)
                (ws / "README.md").write_text(SKELETON_README)
                nonce = f"ref-{opaque_id(10)}"
                runner.install_skills(ws, [skill], nonce=nonce)
                runner.install_skills(ws, decoys + extra)
                res = runner.run(prompt, ws, timeout_s=timeout_s)
                transcript = Path(res.transcript).read_text(errors="ignore") if res.transcript else ""
                fired = skill.name in res.skills_read or nonce in transcript
                rows.append({"kind": kind, "prompt": prompt, "trial": t, "fired": fired, "status": res.status,
                             "skills_read": res.skills_read, "runner": runner_name, "model": model})
    summary = {}
    for kind in ("should", "near_miss", "none"):
        ks = [r for r in rows if r["kind"] == kind and r["status"] in ("ok", "timeout")]
        k = sum(r["fired"] for r in ks)
        lo, hi = wilson(k, len(ks)) if ks else (None, None)
        summary[kind] = {"n": len(ks), "fired": k, "rate": (k / len(ks)) if ks else None, "lo": lo, "hi": hi}
    write_json(out_dir / "trigger-results.json", {"skill": skill.name, "runner": runner_name, "model": model, "rows": rows, "summary": summary})
    return summary
