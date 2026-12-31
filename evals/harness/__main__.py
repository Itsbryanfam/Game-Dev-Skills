"""Command line: python -m harness <command> ...  (run from evals/)

  register  EXP                 freeze an experiment before any run
  verify    EXP                 check nothing frozen has changed
  plan      EXP --out DIR       create paired jobs and builder prompts
  build     EXP --out DIR       run builders (CLI or scripted runners)
  dispatch  EXP --out DIR --root PATH   write prompts for an external runner
  collect   EXP --out DIR --root PATH   pick up finished external builds
  play      EXP --out DIR       automated play: capture, metrics, sheets, videos
  judge-prepare EXP --out DIR   blind judge sessions (both orders)
  judge-api EXP --out DIR --backend B --model M   run the judge through an API
  judge-collect EXP --out DIR   map verdicts back to comparisons
  human     EXP --out DIR --comparisons a,b [--serve]   human A/B session
  analyze   EXP --out DIR [--human SESSION]   effects, checks, results.md
  trigger   SKILL_DIR --runner R --model M --out DIR   firing test
  power                         picks needed per comparison
"""

import argparse
import json
import sys

from . import analysis, judge, registry, report, stats
from .experiment import Experiment


def main(argv=None):
    ap = argparse.ArgumentParser(prog="harness")
    ap.add_argument("command")
    ap.add_argument("target", nargs="?")
    ap.add_argument("--out")
    ap.add_argument("--root", help="dispatch folder for the external runner")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--backend")
    ap.add_argument("--model")
    ap.add_argument("--runner")
    ap.add_argument("--comparisons")
    ap.add_argument("--human")
    ap.add_argument("--serve", action="store_true")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--sessions", type=int)
    ap.add_argument("--sessions-root", help="where blind judge sessions go (the key stays in --out)")
    a = ap.parse_args(argv)
    cmd = a.command

    if cmd == "power":
        for p in (0.65, 0.70, 0.75, 0.80, 0.85):
            n = stats.picks_needed(p)
            print(f"preference {p:.2f}: {n} picks per comparison (win at least {stats.critical_wins(n)})")
        return
    if cmd == "register":
        print(registry.register(a.target))
        return
    if cmd == "verify":
        print(json.dumps(registry.verify(a.target), indent=2))
        return
    if cmd == "trigger":
        from .trigger import run_trigger

        print(json.dumps(run_trigger(a.target, a.runner, a.model, a.out), indent=2))
        return

    exp = Experiment(a.target, a.out)
    if cmd == "plan":
        print(f"{len(exp.plan())} jobs")
    elif cmd == "build":
        exp.plan()
        runner = exp.spec["builder"]["runner"]
        if runner == "scripted":
            exp.build_scripted()
        elif runner == "external":
            sys.exit("external runner: use dispatch and collect")
        else:
            exp.build_cli(workers=a.workers)
    elif cmd == "dispatch":
        exp.plan()
        for row in exp.dispatch_external(a.root):
            print(row["job"], row["prompt"])
    elif cmd == "collect":
        print(f"collected {exp.collect_external(a.root)}")
    elif cmd == "play":
        res = exp.play(workers=a.workers)
        print(f"played {len(res)}")
    elif cmd == "judge-prepare":
        spec_j = exp.spec.get("judge", {})
        builder_model = exp.spec["builder"].get("model")
        if builder_model:
            judge.check_families(builder_model, spec_j.get("model"))
        comps = []
        for comp in exp.spec.get("comparisons", []):
            comps += [{"id": i["id"], "x": i["x"], "y": i["y"]} for i in analysis.instances_for(exp, comp)]
        jobs = {j["id"]: j for j in exp.jobs()}
        sessions = judge.prepare(
            comps,
            sheet_of=lambda jid: exp.out / "plays" / jid / "sheet.jpg",
            brief_of=lambda jid: exp.cell(jobs[jid])["brief_obj"],
            out_dir=exp.out / "judge",
            n_sessions=a.sessions or spec_j.get("sessions", 4),
            seed=exp.spec["id"],
            sessions_root=a.sessions_root,
        )
        print("\n".join(sessions))
    elif cmd == "judge-api":
        judge.check_families(exp.spec["builder"].get("model"), a.model)
        judge.run_api(exp.out / "judge", a.backend, a.model)
        print("done")
    elif cmd == "judge-collect":
        js, missing = judge.collect(exp.out / "judge")
        print(f"{len(js)} judgments; sessions without verdicts: {missing}")
    elif cmd == "human":
        from . import human

        if a.serve and a.human:
            human.serve(exp, a.human, port=a.port)
            return
        wanted = set(a.comparisons.split(",")) if a.comparisons else None
        inst = []
        for comp in exp.spec.get("comparisons", []):
            if wanted and comp["id"] not in wanted:
                continue
            inst += [{"id": i["id"], "x": i["x"], "y": i["y"]} for i in analysis.instances_for(exp, comp) if i["x"] != i["y"]]
        sid, n, skipped = human.build_session(exp, inst)
        print(f"session {sid}: {n} pairs; skipped {len(skipped)}")
        if a.serve:
            human.serve(exp, sid, port=a.port)
    elif cmd == "analyze":
        res = analysis.analyze(exp, human_session=a.human)
        reg = registry.verify(exp.spec_path)
        md = report.render(exp, res, reg)
        (exp.out / "analysis" / "results.md").write_text(md)
        print(md)
    else:
        sys.exit(f"unknown command {cmd}")


if __name__ == "__main__":
    main()
