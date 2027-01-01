"""Command line: python -m harness <command> ...  (run from evals/)

  register  EXP                 freeze an experiment before any run
  verify    EXP                 check nothing frozen has changed
  placebo   EXP                 each placebo's exact text and sha256, for its review
  plan      EXP --out DIR       create paired jobs and builder prompts
  build     EXP --out DIR       run builders (CLI or scripted runners)
  dispatch  EXP --out DIR --root PATH   write prompts for an external runner
  collect   EXP --out DIR --root PATH   pick up finished external builds
  play      EXP --out DIR       automated play: capture, metrics, sheets, videos
  judge-prepare EXP --out DIR   blind judge sessions (both orders)
  judge-api EXP --out DIR --backend B --model M   run the judge through an API
  judge-collect EXP --out DIR   map verdicts back to comparisons
  human     EXP --out DIR --comparisons a,b [--serve]   human A/B session
  verdict   EXP --out DIR [--skill ARM] [--look futility] [--text]   every skill's verdict, or one skill's,
                                each against the no-skill arm and its own placebo
  dispatch-sealed EXP --out DIR --repo PATH --round N [--wave NAME | --only IDS]   start branches,
                                rows and the dispatcher's instructions for one round of sealed
                                builders: the plan's named wave, those jobs, or every job still due
  agents    EXP --out DIR --map JSON   record which builder agent got which job
  arrivals  EXP --out DIR --fetch DIR [--repo PATH]   the first-message check on started builders
  collect-sealed EXP --out DIR --repo PATH   copy, verify and delete the hand-ins
  follow-up EXP --out DIR --job JOB   record that a builder was sent its quotes follow-up
  exclusions EXP --out DIR --fetch DIR [--record] [--final IDS]   the exclusion rule on collected
                                builds, with the agents they started (listings saved in DIR/listings)
  arm-labels EXP --out DIR --repo PATH [--map JSON | --follow-up MODEL | --replace MODEL --reason TEXT
                                | --collect --fetch DIR [--final MODELS]]   verdict-time labels on every
                                arm: the label set, its labellers, a follow-up, a replacement, or the
                                labels the verdict reads
  recompute EXP --out DIR       recompute every play's metrics from its stored capture
  analyze   EXP --out DIR       control verdicts (v3), effects, checks, results.md
  trigger   SKILL_DIR --runner R --model M --out DIR   firing test
  panel     --a BUILD --b BUILD --brief BRIEF --engine E --out DIR [--players ...] [--models ...] [--via api|dispatch]
                                agent players on both builds, then the panel's pick
  panel-score --set CALIBRATION_DIR --out DIR   score the panel on games people rated
  power                         sample sizes for paired yes/no and preference outcomes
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
    ap.add_argument("--a")
    ap.add_argument("--b")
    ap.add_argument("--brief")
    ap.add_argument("--engine")
    ap.add_argument("--players", help="comma list of model:skill")
    ap.add_argument("--via", default="auto")
    ap.add_argument("--set")
    ap.add_argument("--skill", help="skill arm id for `verdict`; without it, every skill's verdict")
    ap.add_argument("--text", action="store_true", help="`verdict` in words")
    ap.add_argument("--repo", help="the repository checkout sealed agents' branches are pushed from")
    ap.add_argument("--round", type=int, help="the dispatch round, for `dispatch-sealed`")
    ap.add_argument("--only", help="comma list of job ids for `dispatch-sealed`")
    ap.add_argument("--wave", help="a wave the plan names (dispatch: <NAME>_wave), for `dispatch-sealed`")
    ap.add_argument("--fetch", help="folder of fetched transcripts (<agent>/transcript.json), for `arrivals`")
    ap.add_argument("--map", help="JSON {job: agent id}, for `agents`")
    ap.add_argument("--record", action="store_true", help="`exclusions`: apply each decision")
    ap.add_argument("--job", help="`follow-up`: the job whose builder was sent its follow-up")
    ap.add_argument("--follow-up", help="`arm-labels`: the model of a labeller sent its follow-up")
    ap.add_argument("--final", help="`exclusions`: jobs (or `arm-labels`: models) judged without quotes, silent past their limit")
    ap.add_argument("--replace", help="`arm-labels`: the model of a labeller the exclusion rule excluded")
    ap.add_argument("--reason", help="`arm-labels --replace`: why")
    ap.add_argument("--collect", action="store_true", help="`arm-labels`: hold the labellers to the rule, then collect")
    ap.add_argument("--look", default="final", choices=["final", "futility"])
    ap.add_argument("--pilot", action="store_true", help="`analyze` a batch that can't give a verdict, labelled as a pilot")
    a = ap.parse_args(argv)
    cmd = a.command

    if cmd == "power":
        print("Main check: paired builds per comparison for 80% power (one-sided exact McNemar, 5%)")
        for p0 in (0.3, 0.5, 0.7, 0.9):
            row = []
            for p1 in (0.0, p0 / 4, p0 / 2):
                n = stats.pairs_needed_failure(p0, p1)
                row.append(f"skill {p1:.2f}: {n}")
            print(f"  failure rate without the skill {p0:.2f} -> " + "; ".join(row))
        print("Panel preference: pairs per comparison for 80% power (exact binomial, 5%)")
        for p in (0.70, 0.75, 0.80, 0.85, 0.90):
            print(f"  true preference {p:.2f}: {stats.picks_needed(p)} pairs")
        return
    if cmd == "register":
        print(registry.register(a.target))
        return
    if cmd == "verify":
        print(json.dumps(registry.verify(a.target), indent=2))
        return
    if cmd in ("panel", "panel-score"):
        from . import panel_cmd

        players = a.players.split(",") if a.players else None
        models = a.model.split(",") if a.model else None
        if cmd == "panel":
            res = panel_cmd.run(a.a, a.b, a.brief, a.engine, a.out, players, models, a.via)
        else:
            res = panel_cmd.score_set(a.set, a.out, players, models, a.via)
        print(json.dumps(res, indent=2, default=str))
        return
    if cmd == "trigger":
        from .trigger import run_trigger

        print(json.dumps(run_trigger(a.target, a.runner, a.model, a.out), indent=2))
        return
    if cmd == "placebo":
        from .arms import build_arms
        from .util import EVALS_ROOT, read_yaml, resolve

        for aid, arm in build_arms(read_yaml(resolve(a.target)), EVALS_ROOT).items():
            if arm.kind == "placebo" and "twin_of" not in arm.info:
                print(f"## {aid}: placebo of {arm.info['placebo_of']}\nsha256 {arm.info['text_sha256']}; "
                      f"review: {arm.info.get('review') or 'none recorded'}\n\n{arm.skills[0].render()}\n")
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
        blanked = exp.blank_unbuilt()
        if blanked:
            print(f"{len(blanked)} builds failed or never arrived; judges see a blank recording for each", file=sys.stderr)
        comps = []
        for comp in exp.spec.get("comparisons", []):
            comps += [{"id": i["id"], "x": i["x"], "y": i["y"]} for i in analysis.instances_for(exp, comp)]
        unplayed = sorted({j for c in comps for j in (c["x"], c["y"]) if not (exp.out / "plays" / j / "sheet.jpg").exists()})
        if unplayed:
            sys.exit(f"play these builds before judging: {', '.join(unplayed)}")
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
    elif cmd == "verdict":
        from . import verdict

        res = verdict.skill_verdict(exp, a.skill, look=a.look) if a.skill else verdict.skill_verdicts(exp, look=a.look)
        if a.text:
            print("\n".join(verdict.render_skill_verdict(v) for v in ([res] if a.skill else res.values())))
        else:
            print(json.dumps(res, indent=2, default=str))
    elif cmd == "dispatch-sealed":
        from . import dispatcher

        if a.wave and a.only:
            raise SystemExit("give --wave or --only, not both")
        only = exp.wave_jobs(a.wave) if a.wave else a.only.split(",") if a.only else None
        rows = exp.dispatch_sealed(a.repo, only=only)
        paths = dispatcher.write_round(exp, rows, a.round, a.target)
        print(json.dumps({"jobs": len(rows), **{f"{k}_file": str(v) for k, v in paths.items()}}, indent=2))
    elif cmd == "agents":
        exp.record_agents(json.loads(a.map))
        print("recorded")
    elif cmd == "arrivals":
        print(json.dumps(exp.check_arrivals(a.fetch, a.repo), indent=2))
    elif cmd == "collect-sealed":
        print(json.dumps({"collected": exp.collect_sealed(a.repo)}, indent=2))
    elif cmd == "follow-up":
        print(exp.record_follow_up(a.job))
    elif cmd == "exclusions":
        res = exp.check_exclusions(a.fetch, record=a.record, final=(a.final or "").split(","))
        print(json.dumps(res, indent=2))
    elif cmd == "arm-labels":
        from . import labelcheck
        from .util import EVALS_ROOT, read_yaml

        per_arm = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["target_check"]["arm_builds"][1]
        out = {}
        for check_dir, labels in labelcheck.verdict_checks(exp.spec).items():
            if a.map:
                out[check_dir] = labelcheck.arm_label_agents(exp, check_dir, json.loads(a.map))
            elif a.follow_up:
                out[check_dir] = labelcheck.record_labeller_follow_up(exp, check_dir, a.follow_up)
            elif a.replace:
                out[check_dir] = labelcheck.replace_labeller(exp, check_dir, a.replace, a.reason or "excluded")
            elif a.collect:
                out[check_dir] = labelcheck.collect_arm_labels(exp, check_dir, a.repo, a.fetch,
                                                               final=(a.final or "").split(","))
            else:
                out[check_dir] = labelcheck.arm_label_set(exp, check_dir, labels, a.repo, per_arm)
        print(json.dumps(out, indent=2))
    elif cmd == "recompute":
        from concurrent.futures import ProcessPoolExecutor

        jobs = [j for j in exp.jobs() if (exp.out / "plays" / j["id"] / "events.jsonl").exists()]
        with ProcessPoolExecutor(max_workers=a.workers) as pool:
            res = list(pool.map(_recompute_one, [(str(exp.spec_path), str(exp.out), j) for j in jobs]))
        changed = [r for r in res if r["diffs"]]
        for r in changed:
            print(r["job"], r["arm"], json.dumps(r["diffs"]))
        print(f"recomputed {len(res)} plays from their stored captures; {len(changed)} changed "
              f"(previous values kept in metrics.before-recompute.json)")
    elif cmd == "hookcheck":
        from . import hookcheck

        res = hookcheck.check_plays(exp)
        print(f"position hook agrees with the video on {res['agreeing']} of {res['judged']} builds judged "
              f"(agreement {res['agreement']}); details in {exp.out / 'analysis' / 'hook-validation.json'}")
    elif cmd == "analyze":
        from . import verdict

        res = analysis.analyze(exp, human_session=a.human)
        reg = registry.verify(exp.spec_path)
        md = report.render(exp, res, reg)
        if exp.spec.get("checks"):
            cv = verdict.control_verdicts(exp, pilot=a.pilot)
            (exp.out / "analysis").mkdir(parents=True, exist_ok=True)
            (exp.out / "analysis" / "controls.json").write_text(json.dumps(cv, indent=1, default=str))
            md = verdict.render_controls(cv) + "\n" + md
        elif any(arm in exp.arms for arm in ("helpful", "harmful", "none_twin")):
            players = a.players.split(",") if a.players else ["gemini-4-neon:average", "grok-4.7:novice"]
            models = a.model.split(",") if a.model else ["composer-2.5", "claude-sonnet-5-6"]
            cv = verdict.control_verdicts_v3(exp, exp.out / "panel", models, players)
            md = verdict.render_controls_v3(cv) + "\n" + md
        (exp.out / "analysis" / "results.md").write_text(md)
        print(md)
    else:
        sys.exit(f"unknown command {cmd}")


def _recompute_one(args):
    from . import metrics as metrics_mod
    from .util import read_json, write_json

    spec_path, out, job = args
    exp = Experiment(spec_path, out)
    pd = exp.out / "plays" / job["id"]
    old = read_json(pd / "metrics.json") if (pd / "metrics.json").exists() else {}
    keep = pd / "metrics.before-recompute.json"
    if old and not keep.exists():
        write_json(keep, old)
    before = read_json(keep) if keep.exists() else old
    new = metrics_mod.compute(pd, exp.cell(job)["brief_obj"], read_json(pd / "compiled_plan.json"))
    diffs = {k: [before.get(k), new.get(k)] for k in sorted(set(before) | set(new))
             if not k.startswith("_") and before.get(k) != new.get(k)}
    return {"job": job["id"], "arm": job["arm"], "diffs": diffs}


if __name__ == "__main__":
    main()
