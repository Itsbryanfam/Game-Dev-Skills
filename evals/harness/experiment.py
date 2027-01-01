"""Experiment orchestration: plan -> build -> play -> judge -> analyze.

Layout of an experiment's output directory (kept private until builds are in,
because it maps opaque job ids to arms):

  state/experiment.json   resolved spec, arm descriptions, registration check
  state/jobs.json         one row per (cell, replicate, arm) with an opaque id
  prompts/<job>.md        the exact builder prompt
  builds/<job>/           the build
  runs/<job>.json         runner result: status, time, tokens
  plays/<job>/            capture, metrics.json, sheet.jpg, video.mp4
  judge/                  blind packets, sessions, key, verdicts
  human/                  human A/B session and picks
  analysis/               results.json, results.md
"""

import concurrent.futures as cf
import hashlib
import json
import re
import shutil
import subprocess
import time
from pathlib import Path

from . import metrics as metrics_mod
from . import media
from .adapters import get_adapter
from .arms import build_arms
from .briefs import load_brief
from .inputplan import compile_plan
from .prompt import build_prompt
from .util import EVALS_ROOT, now_iso, opaque_id, read_json, read_yaml, resolve, write_json

BANNED = re.compile(
    r"\b(eval\w*|tests?|testing|tested|judg\w*|experiment\w*|rubric\w*|scor\w*|compar\w*|benchmark\w*|candidate\w*|arena)\b",
    re.I,
)


def blinding_violations(text: str) -> list[str]:
    """Words a builder must never see (pstack Eval playbook)."""
    return sorted({m.group(0).lower() for m in BANNED.finditer(text)})


class Experiment:
    def __init__(self, spec_path, out_dir):
        self.spec_path = resolve(spec_path)
        self.spec = read_yaml(self.spec_path)
        self.out = Path(out_dir).resolve()
        self.base = EVALS_ROOT
        self.arms = build_arms(self.spec, self.base)
        self.cells = []
        for c in self.spec["cells"]:
            brief = load_brief(c["brief"], self.base)
            self.cells.append({**c, "brief_obj": brief, "brief_id": brief.id})

    # ---------- state ----------
    @property
    def jobs_path(self):
        return self.out / "state" / "jobs.json"

    def jobs(self):
        return read_json(self.jobs_path) if self.jobs_path.exists() else []

    def save_jobs(self, jobs):
        write_json(self.jobs_path, jobs)

    def cell(self, job):
        return self.cells[job["cell"]]

    def seed_for(self, cell, replicate):
        key = f"{self.spec['id']}|{cell['brief_id']}|{cell['engine']}|{replicate}"
        return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)

    # ---------- plan ----------
    def _cell_jobs(self, ci, cell):
        jobs = []
        delivery = self.spec.get("delivery", "inject")
        adapter = get_adapter(cell["engine"])
        cell_reps = int(cell.get("replicates", self.spec["replicates"]))
        arm_reps = {a["id"]: int(a.get("replicates", cell_reps)) for a in self.spec["arms"]}
        # An arm may be built only on cells of some roles (a placebo on the signal pairs only).
        arm_roles = {a["id"]: a.get("roles") for a in self.spec["arms"]}
        for r in range(cell_reps):
            for arm_id, arm in self.arms.items():
                if r >= arm_reps[arm_id] or (arm_roles[arm_id] and cell.get("role") not in arm_roles[arm_id]):
                    continue
                job = {
                    "id": opaque_id(8),
                    "cell": ci,
                    "brief": cell["brief_id"],
                    "engine": cell["engine"],
                    "arm": arm_id,
                    "replicate": r,
                    "seed": self.seed_for(cell, r),
                    "status": "planned",
                }
                if self.spec["builder"]["runner"] != "scripted":
                    prompt = build_prompt(cell["brief_obj"], adapter, arm, delivery)
                    bad = blinding_violations(prompt)
                    if bad:
                        raise SystemExit(f"blinding: builder prompt for arm {arm_id} contains {bad}")
                    p = self.out / "prompts" / f"{job['id']}.md"
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_text(prompt)
                jobs.append(job)
        return jobs

    @staticmethod
    def _order(jobs):
        # Interleave arms within each replicate so drift and load hit all arms alike.
        jobs.sort(key=lambda j: (j["replicate"], j["cell"], hashlib.md5(j["id"].encode()).hexdigest()))
        return jobs

    def plan(self):
        if self.jobs_path.exists():
            return self.jobs()
        jobs = self._order([j for ci, cell in enumerate(self.cells) if not cell.get("retired")
                            for j in self._cell_jobs(ci, cell)])
        self.save_jobs(jobs)
        write_json(
            self.out / "state" / "experiment.json",
            {
                "spec": self.spec,
                "spec_path": str(self.spec_path),
                "arms": {k: v.describe() for k, v in self.arms.items()},
                "planned_at": now_iso(),
            },
        )
        return jobs

    def revise(self):
        """A pilot's requests can change between waves. A changed request's
        cells stay where they are, marked `retired`, with the builds they
        already have; their jobs that were never dispatched are dropped. New
        cells go at the end of the list, so every job keeps its cell, and each
        cell without jobs is planned. A registered experiment never changes."""
        if not self.spec.get("pilot"):
            raise SystemExit("only a pilot can be revised; a registered experiment never changes")
        jobs = self.jobs()
        for j in jobs:
            cell = self.cells[j["cell"]] if j["cell"] < len(self.cells) else None
            if cell is None or cell["engine"] != j["engine"] or (not cell.get("retired") and cell["brief_id"] != j["brief"]):
                raise SystemExit(f"job {j['id']} no longer matches cell {j['cell']}: cells were moved or changed in place")
        dropped = [j for j in jobs if self.cells[j["cell"]].get("retired") and j["status"] == "planned"]
        for j in dropped:
            (self.out / "prompts" / f"{j['id']}.md").unlink(missing_ok=True)
        kept = [j for j in jobs if j not in dropped]
        for j in kept:
            j["brief"] = self.cells[j["cell"]]["brief_id"]
        have = {j["cell"] for j in kept}
        added = [j for ci, cell in enumerate(self.cells) if ci not in have and not cell.get("retired")
                 for j in self._cell_jobs(ci, cell)]
        self.save_jobs(self._order(kept + added))
        exp = read_json(self.out / "state" / "experiment.json")
        exp.setdefault("revisions", []).append({"spec": self.spec, "at": now_iso(), "dropped": [j["id"] for j in dropped],
                                                "added": [j["id"] for j in added]})
        write_json(self.out / "state" / "experiment.json", exp)
        return dropped, added

    # ---------- build ----------
    def dispatch_external(self, dispatch_root):
        from .runners.external import ExternalRunner

        runner = ExternalRunner(dispatch_root, model=self.spec["builder"].get("model"))
        jobs = self.jobs()
        index = []
        for j in jobs:
            if j["status"] != "planned":
                continue
            prompt = (self.out / "prompts" / f"{j['id']}.md").read_text()
            path = runner.dispatch(j["id"], prompt)
            bad = blinding_violations(path.read_text().replace(str(Path(dispatch_root)), ""))
            if bad:
                raise SystemExit(f"blinding: dispatch text for {j['id']} contains {bad}")
            j["status"] = "dispatched"
            j["dispatched_at"] = now_iso()
            index.append({"job": j["id"], "prompt": str(path)})
        self.save_jobs(jobs)
        return index

    SEALED_WRAPPER = """{rule}

{no_questions}

{prompt}
## Where to put it

Your working folder is the repository checkout. Put the finished game in a folder named `game/` there; use /tmp for scratch.
{hand_in}

If you start another agent to help, start it on this machine (`same_vm`), never on a new one, and begin its prompt with this paragraph, word for word:

{started_rule}
"""

    def registered_arm_files(self, arm_id):
        """{path in the checkout: sha256} of the files an arm's builders get,
        from the registration: the workspace README, and the SKILL.md and
        reference files the batch pins for the arm's skill (`skills:`) or its
        placebo (the arm's own `sha256:`). None if the arm carries a skill
        whose delivered files have no registered hashes."""
        from . import sealed

        a = next(x for x in self.spec["arms"] if x["id"] == arm_id)
        if a.get("same_as"):
            return self.registered_arm_files(a["same_as"])
        out = {"README.md": sealed.sha256_bytes(sealed.WORKSPACE_README)}
        for s in self.arms[arm_id].skills:
            pins = (((self.spec.get("skills") or {}).get(s.name) or {}).get("sha256") if a.get("skill")
                    else a.get("sha256")) or {}
            delivered = {r: h for r, h in pins.items() if r == "SKILL.md" or r.startswith(("references/", "scripts/"))}
            if "SKILL.md" not in delivered:
                return None
            out.update({f"{sealed.SKILLS_DIR}/{s.name}/{r}": h for r, h in delivered.items()})
        return out

    def _start_branches(self, todo, repo):
        """delivery: branch. A start branch for each attempt about to be
        dispatched, read back from the remote and checked against the
        registered hashes. Any difference deletes every branch made here and
        stops the dispatch. A pilot's arm with no registered hashes is checked
        against the files it was given."""
        from . import sealed

        made, out = [], {}
        try:
            for j in todo:
                files = sealed.start_files(self.arms[j["arm"]].skills)
                expected = self.registered_arm_files(j["arm"])
                if expected is None:
                    if not self.spec.get("pilot"):
                        raise SystemExit(f"arm {j['arm']}: its files have no registered hashes")
                    expected = {p: sealed.sha256_bytes(b) for p, b in files.items()}
                branch = sealed.new_branch()
                made.append(branch)
                commit = sealed.push_start_branch(files, branch, repo)
                found, remote = sealed.branch_files(branch, repo)
                bad = sealed.file_problems(found, expected) + ([] if remote == commit else ["the remote holds another commit"])
                if bad:
                    raise SystemExit(f"start branch for {j['id']} (arm {j['arm']}): {'; '.join(bad)}")
                out[j["id"]] = {"start_branch": branch, "start_commit": commit, "files": found}
        except BaseException:
            sealed.delete_branches(made, repo)
            raise
        return out

    def wave_jobs(self, name):
        """The job ids of a wave the plan names (dispatch: <name>_wave): every
        arm's job of each of its cells, matched by brief, engine and model, at
        its replicate."""
        w = (self.spec.get("dispatch") or {}).get(f"{name}_wave")
        if not w:
            raise SystemExit(f"the plan names no {name} wave (dispatch: {name}_wave)")
        cells = []
        for c in w["cells"]:
            hits = [i for i, cell in enumerate(self.cells)
                    if all(cell.get(k) == c.get(k) for k in ("brief", "engine", "model"))]
            if len(hits) != 1:
                raise SystemExit(f"the {name} wave's cell {c} matches {len(hits)} cells of the plan")
            cells += hits
        return [j["id"] for j in self.jobs() if j["cell"] in cells and j["replicate"] == w["replicate"]]

    def dispatch_sealed(self, repo=None, only=None, store_root=None):
        """Sealed builders (harness/sealed.py): the prompt is given inline and
        kept only in this run folder; the game comes back on a branch named
        for the job. Records the first dispatch in the registry; a pilot
        (`pilot: true`), which gives no verdict, has no registration. `only`
        limits a dispatch to those job ids, as for a pilot's first wave.

        Refuses while the stores builders' machines mount hold a path a
        builder's lookup would match (sealed.store_lookup_matches): one for a
        program, or for a skill the batch delivers, which only the arms that
        carry its files would search for. With `delivery: branch`, each
        attempt starts on a branch holding its
        arm's files, checked against the registered hashes before anything is
        dispatched (_start_branches); each row names it as `base_branch`.

        Order (ship rule v6, isolation.branches.order): first attempts go out
        in waves, each holding whole cells, every arm's job of each cell and
        replicate in it, so a pair is never built at different times; a wave
        that leaves part of one out is refused (wave_jobs gives the plan's
        named waves). Every hand-in of a wave is collected, verified and its
        branch deleted before the next wave or any replacement starts, so no
        builder can fetch an earlier hand-in: a dispatch refuses to start
        while any earlier hand-in branch of this batch still exists."""
        from . import registry, sealed

        names = sealed.LOOKED_FOR + tuple(sorted({s.name.lower() for a in self.arms.values() for s in a.skills}))
        found = sealed.store_lookup_matches(store_root or sealed.store_root(), names)
        if found:
            raise SystemExit(f"the stores hold {len(found)} paths a builder's lookup would match, such as {found[0]}; "
                             "pack them into archives under neutral names first")
        branch_delivery = self.spec.get("delivery") == "branch"
        if branch_delivery and repo is None:
            raise SystemExit("delivery: branch needs repo= to make the start branches")
        if not branch_delivery and not self.spec.get("pilot"):
            if repo is None:
                raise SystemExit(f"a registered batch needs repo= to check {sealed.WORKSPACE_BRANCH}, where its builders start")
            files, _ = sealed.branch_files(sealed.WORKSPACE_BRANCH, repo)
            if files != {"README.md": sealed.sha256_bytes(sealed.WORKSPACE_README)}:
                raise SystemExit(f"{sealed.WORKSPACE_BRANCH} holds {sorted(files)}, not the workspace README alone")
        jobs = self.jobs()
        earlier = {a["branch"] for j in jobs for a in j.get("attempts", [])}
        if earlier:
            if repo is None:
                raise SystemExit("a replacement round needs repo= to check that earlier hand-ins are deleted")
            left = earlier & sealed.remote_branches(repo)
            if left:
                raise SystemExit(f"earlier hand-in branches still exist: {sorted(left)}; collect and delete them first")
        todo = [j for j in jobs if j["status"] in ("planned", "replace") and (only is None or j["id"] in only)
                and not self.cell(j).get("retired")]
        firsts = {(j["cell"], j["replicate"]) for j in todo if not j.get("attempts")}
        ids = {j["id"] for j in todo}
        partial = sorted(j["id"] for j in jobs if (j["cell"], j["replicate"]) in firsts and j["id"] not in ids
                         and not j.get("attempts") and not self.cell(j).get("retired"))
        if partial:
            raise SystemExit("a wave holds whole cells, every arm's build of each cell and replicate in it; "
                             f"this one leaves out {partial}")
        texts = {}
        for j in todo:
            branch = sealed.new_branch()
            texts[j["id"]] = (branch, self.SEALED_WRAPPER.format(
                rule=sealed.RULE, no_questions=sealed.NO_QUESTIONS,
                prompt=(self.out / "prompts" / f"{j['id']}.md").read_text().rstrip() + "\n",
                hand_in=sealed.hand_in(branch, "the `game/` folder"), started_rule=sealed.STARTED_RULE))
            bad = blinding_violations(texts[j["id"]][1])
            if bad:
                raise SystemExit(f"blinding: sealed prompt for {j['id']} contains {bad}")
        starts = self._start_branches(todo, repo) if branch_delivery else {}
        if todo and not self.spec.get("pilot"):
            registry.mark_dispatched(self.spec_path)
        out = []
        for j in todo:
            branch, text = texts[j["id"]]
            j.setdefault("attempts", []).append({"branch": branch, "at": now_iso(), **starts.get(j["id"], {})})
            j["status"] = "dispatched"
            (self.out / "sealed").mkdir(parents=True, exist_ok=True)
            (self.out / "sealed" / f"{j['id']}-{len(j['attempts'])}.md").write_text(text)
            cell = self.cell(j)
            model = cell.get("model") or self.spec["builder"].get("model")
            out.append({"job": j["id"], "branch": branch, "prompt": text,
                        "base_branch": starts[j["id"]]["start_branch"] if j["id"] in starts else sealed.WORKSPACE_BRANCH,
                        "model": model, "reasoning": cell.get("reasoning") or self.spec["builder"].get("reasoning"),
                        "options": (self.spec.get("builder_options") or {}).get(model) or {},
                        "silence_minutes": self.silence_minutes(j["arm"])})
        self.save_jobs(jobs)
        return out

    def silence_minutes(self, arm):
        """How long a builder may say nothing after it starts before its
        dispatcher reports it (dispatch.silence_minutes, by arm where a skill
        makes builds longer)."""
        d = self.spec.get("dispatch") or {}
        return (d.get("silence_minutes_by_arm") or {}).get(arm, d.get("silence_minutes", 60))

    def record_agents(self, mapping):
        """The dispatcher's record of which builder agent got each job's latest attempt."""
        jobs = self.jobs()
        for j in jobs:
            if j["id"] in mapping and j.get("attempts"):
                j["attempts"][-1]["agent"] = mapping[j["id"]]
        self.save_jobs(jobs)

    def check_arrivals(self, fetch_dir, repo=None):
        """The first-message check, run on every builder as soon as it starts:
        its first message must be the sealed prompt it was sent, word for word
        (sealed.prompt_arrived). One whose prompt didn't arrive is replaced
        before it builds (record_replacement), and its dispatcher stops it.
        fetch_dir holds <agent>/transcript.json for the started builders; one
        fetched before its first message shows counts as not fetched.
        Returns {"arrived": [job], "stop": [{"job", "agent"}], "not_fetched": [job]}."""
        from . import sealed

        out = {"arrived": [], "stop": [], "not_fetched": []}
        for j in self.jobs():
            if j["status"] != "dispatched" or not j.get("attempts"):
                continue
            a = j["attempts"][-1]
            t = Path(fetch_dir) / str(a.get("agent")) / "transcript.json"
            got = read_json(t) if a.get("agent") and t.exists() else {}
            if not sealed.first_message(got):
                out["not_fetched"].append(j["id"])
                continue
            sent = (self.out / "sealed" / f"{j['id']}-{len(j['attempts'])}.md").read_text()
            if sealed.prompt_arrived(got, sent):
                out["arrived"].append(j["id"])
            else:
                out["stop"].append({"job": j["id"], "agent": a["agent"]})
        jobs = self.jobs()
        for j in jobs:
            if j["id"] in out["arrived"]:
                j["attempts"][-1]["arrived"] = True
        self.save_jobs(jobs)
        for s in out["stop"]:
            self.record_replacement(s["job"], "prompt not delivered exactly", repo)
        return out

    def record_follow_up(self, job_id):
        """When the dispatcher sent a builder its quotes follow-up, for --final."""
        jobs = self.jobs()
        j = next(x for x in jobs if x["id"] == job_id)
        j["attempts"][-1]["follow_up_at"] = now_iso()
        self.save_jobs(jobs)
        return j["attempts"][-1]["follow_up_at"]

    def check_exclusions(self, fetch_dir, record=False, final=()):
        """The exclusion rule on every collected or played build without a
        decision: its transcript and its quotes (sealed.quote_text), and those
        of the agents it started and theirs, found among the agents fetched
        under fetch_dir (sealed.fetched_agents). A build waits while its
        transcript or its quotes haven't been fetched, or an agent it started
        hasn't: one a start call's result names, or, for a start whose result
        names none, every agent a listing saved for its window names
        (sealed.unlisted). A build is judged without its quotes only when its
        job is in `final` and sealed.follow_up_problems finds nothing: its
        follow-up recorded (record_follow_up), older than its arm's silence
        limit, shown in its transcript and unanswered; any other job in `final`
        refuses the whole call. With `record`, each decision is applied
        (record_exclusion), with the starts exclusion.start_reports reports
        kept beside it.
        Returns {job: {"arm", "violations", "reported"[, "status"]} or {"waiting": ...}}."""
        from . import exclusion, sealed

        final = {x for x in final if x}
        agents = sealed.fetched_agents(fetch_dir)
        jobs = {j["id"]: j for j in self.jobs()}
        refused = {x: ["no such job"] for x in final if x not in jobs}
        for x in final & set(jobs):
            a = (jobs[x].get("attempts") or [{}])[-1]
            why = sealed.follow_up_problems(a.get("follow_up_at"), self.silence_minutes(jobs[x]["arm"]),
                                            agents.get(a.get("agent"), {}).get("transcript"))
            if why:
                refused[x] = why
        if refused:
            raise SystemExit(f"--final refuses {json.dumps(refused)}")
        builders = {a.get("agent") for j in jobs.values() for a in j.get("attempts") or []}
        candidates = {k: v for k, v in agents.items() if k not in builders}
        out = {}
        for j in jobs.values():
            a = (j.get("attempts") or [{}])[-1]
            if j["status"] not in ("built", "played") or "excluded" in a:
                continue
            if a.get("agent") not in agents:
                out[j["id"]] = {"waiting": {"transcript": False}}
                continue
            t = agents[a["agent"]]["transcript"]
            quotes = sealed.quote_text(t)
            need, windows = sealed.unfetched(t, candidates)
            windows = sealed.unlisted(windows, fetch_dir, agents)
            if (quotes is None and j["id"] not in final) or need or windows:
                out[j["id"]] = {"waiting": {"transcript": True, "quotes": quotes is not None, "fetch": need,
                                            "list_created_between": windows}}
                continue
            kids = sealed.children_of(t, candidates, fetch_dir=fetch_dir, fetched=agents)
            found = exclusion.violations(t, quotes=quotes, own_branch=a["branch"],
                                         start_branch=a.get("start_branch") or sealed.WORKSPACE_BRANCH, children=kids)
            out[j["id"]] = {"arm": j["arm"], "violations": found,
                            "reported": exclusion.start_reports(t, kids) + exclusion.call_reports(t, quotes, kids)}
            if record:
                out[j["id"]]["status"] = self.record_exclusion(j["id"], found, reported=out[j["id"]]["reported"])
        return out

    def collect_sealed(self, repo):
        """Copy each hand-in, verify it, and delete its branch at once."""
        from . import sealed

        jobs = self.jobs()
        got = []
        for j in jobs:
            if j["status"] != "dispatched":
                continue
            attempt = j["attempts"][-1]
            dest = self.out / "builds" / j["id"]
            landing = self.out / "handed-in" / j["id"] / str(len(j["attempts"]))
            try:
                files, verified = sealed.collect_and_delete(attempt["branch"], ["game/"], landing, repo)
            except subprocess.CalledProcessError:
                continue
            if (landing / "hand-in.json").exists():
                attempt.update(read_json(landing / "hand-in.json"))
            if not files or not verified:
                attempt["collect_problem"] = "no game/ folder" if not files else "copy did not match the branch"
                continue
            if attempt.get("start_commit"):
                # The build counts with the files its start branch held only if it was made on top of them.
                attempt["built_on_start"] = sealed.built_on(attempt["sha"], attempt["start_commit"], repo)
                sealed.delete_branches([attempt["start_branch"]], repo)
                if not attempt["built_on_start"]:
                    attempt["collect_problem"] = "not built on its start branch"
                    self._replace(j, attempt, "not built on its start branch")
                    continue
            attempt["collected_at"] = now_iso()
            attempt["branch_deleted"] = True
            if dest.exists():
                shutil.rmtree(dest)
            shutil.copytree(landing / "game", dest)
            j["status"] = "built"
            got.append(j["id"])
        self.save_jobs(jobs)
        return got

    MAX_ATTEMPTS = 3

    @classmethod
    def _replace(cls, j, attempt, cause):
        attempt["replaced_for"] = cause
        j["status"] = "replace" if len(j["attempts"]) < cls.MAX_ATTEMPTS else "build_failed"

    def record_replacement(self, job_id, cause, repo=None):
        """A job's latest attempt gave no build the batch can count, for a
        cause outside the exclusion rule (a prompt that didn't arrive exactly,
        a start branch the builder didn't build on): the job goes back for a
        fresh builder, as an excluded run does, and its start branch is
        deleted. Replacements are counted per arm and by cause beside the
        verdict, under the same bound as exclusions (verdict.exclusion_bound)."""
        from . import sealed

        jobs = self.jobs()
        j = next(x for x in jobs if x["id"] == job_id)
        attempt = j["attempts"][-1]
        if repo is not None and attempt.get("start_branch"):
            sealed.delete_branches([attempt["start_branch"]], repo)
        self._replace(j, attempt, cause)
        self.save_jobs(jobs)
        return j["status"]

    def record_exclusion(self, job_id, found, max_attempts=MAX_ATTEMPTS, reported=()):
        """Apply the exclusion rule's verdict on a job's latest attempt: an
        excluded build is set aside (kept for audit) and the job goes back
        for a fresh builder, at most twice; then it counts as a failed build.
        `reported` (exclusion.start_reports) is kept on the attempt and shown
        per arm and by cause beside the verdict, whether or not it's excluded."""
        jobs = self.jobs()
        j = next(x for x in jobs if x["id"] == job_id)
        attempt = j["attempts"][-1]
        attempt["excluded"] = bool(found)
        attempt["exclusion_reasons"] = found
        attempt["reported"] = list(reported)
        if found:
            dest = self.out / "builds" / j["id"]
            if dest.exists():
                (self.out / "excluded").mkdir(parents=True, exist_ok=True)
                shutil.move(str(dest), str(self.out / "excluded" / f"{j['id']}-{len(j['attempts'])}"))
            j["status"] = "replace" if len(j["attempts"]) < max_attempts else "build_failed"
        self.save_jobs(jobs)
        return j["status"]

    def rejudge(self, job_id, found):
        """The exclusion rule's verdict on a job's latest attempt once more,
        after the rule changed. A build that now stands comes back from
        excluded/ as played or built, with the reasons it was excluded for
        kept on the attempt; one that no longer stands is set aside as
        record_exclusion does."""
        jobs = self.jobs()
        j = next(x for x in jobs if x["id"] == job_id)
        attempt = j["attempts"][-1]
        if found and not attempt.get("excluded"):
            return self.record_exclusion(job_id, found)
        if attempt.get("excluded") and not found:
            src = self.out / "excluded" / f"{j['id']}-{len(j['attempts'])}"
            if src.exists() and not (self.out / "builds" / j["id"]).exists():
                shutil.move(str(src), str(self.out / "builds" / j["id"]))
            attempt.setdefault("rejudged", []).append({"at": now_iso(), "was": attempt.get("exclusion_reasons", [])})
            attempt["excluded"] = False
            j["status"] = "played" if self._finished(j["id"]) else "built"
        attempt["exclusion_reasons"] = found
        self.save_jobs(jobs)
        return j["status"]

    def exclusions_by_arm(self):
        rows = {}
        for j in self.jobs():
            for a in j.get("attempts", []):
                r = rows.setdefault(j["arm"], {"runs": 0, "excluded": 0, "decided": 0})
                r["runs"] += 1
                r["excluded"] += int(bool(a.get("excluded")))
                r["decided"] += int("excluded" in a)
        return rows

    def collect_external(self, dispatch_root):
        from .runners.external import ExternalRunner

        runner = ExternalRunner(dispatch_root)
        jobs = self.jobs()
        got = 0
        for j in jobs:
            if j["status"] != "dispatched":
                continue
            res = runner.poll(j["id"], self.out / "builds" / j["id"])
            if res.status == "ok":
                j["status"] = "built"
                write_json(self.out / "runs" / f"{j['id']}.json", res.to_dict())
                got += 1
        self.save_jobs(jobs)
        return got

    def build_scripted(self):
        from .runners.scripted import ScriptedRunner

        runner = ScriptedRunner()
        jobs = self.jobs()
        arm_specs = {a["id"]: a for a in self.spec["arms"]}
        for j in jobs:
            if j["status"] != "planned":
                continue
            cell = self.cell(j)
            spec = arm_specs[j["arm"]]
            src = arm_specs.get(spec.get("same_as")) if spec.get("same_as") else spec
            settings = dict(src.get("fixture_config", {}))
            res = runner.build(resolve(cell["fixture"], self.base), self.out / "builds" / j["id"], settings, j["seed"] % 100000)
            write_json(self.out / "runs" / f"{j['id']}.json", res.to_dict())
            j["status"] = "built"
        self.save_jobs(jobs)

    def build_cli(self, workers=2, timeout_s=2400):
        from .runners.cli import get_cli_runner

        bspec = self.spec["builder"]
        runner = get_cli_runner(bspec["runner"], bspec.get("model"))
        delivery = self.spec.get("delivery", "inject")
        jobs = self.jobs()

        def one(j):
            ws = self.out / "workspaces" / j["id"]
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True)
            if delivery == "installed":
                runner.install_skills(ws, self.arms[j["arm"]].skills)
            prompt = (self.out / "prompts" / f"{j['id']}.md").read_text()
            prompt += "\nPut the finished game in the current folder.\n"
            res = runner.run(prompt, ws, timeout_s=timeout_s)
            dest = self.out / "builds" / j["id"]
            if dest.exists():
                shutil.rmtree(dest)
            shutil.copytree(ws, dest, ignore=shutil.ignore_patterns(".claude", ".cursor", ".codex", ".gemini", "node_modules", ".git"))
            write_json(self.out / "runs" / f"{j['id']}.json", res.to_dict())
            return j["id"], res.status

        todo = [j for j in jobs if j["status"] == "planned"]
        with cf.ThreadPoolExecutor(max_workers=workers) as ex:
            for jid, status in ex.map(one, todo):
                for j in jobs:
                    if j["id"] == jid:
                        j["status"] = "built" if status == "ok" else f"build_{status}"
                self.save_jobs(jobs)

    def blank_unbuilt(self):
        """Builds that failed or never arrived get the blank recording judges see
        in their place (intention to treat), so judging covers every planned
        pair. Returns their job ids."""
        made = []
        for j in self.jobs():
            sheet = self.out / "plays" / j["id"] / "sheet.jpg"
            if j["status"] in ("built", "played") or sheet.exists():
                continue
            sheet.parent.mkdir(parents=True, exist_ok=True)
            media.blank_sheet(sheet, "No game: the build failed or never arrived.")
            made.append(j["id"])
        return made

    # ---------- play ----------
    def _finished(self, job_id):
        p = self.out / "plays" / job_id / "play.json"
        return p.exists() and "play_wall_s" in read_json(p)

    def _mark_played(self, job_id):
        """Only a job still `built`: a status set while it played, such as an
        exclusion's `replace`, stands."""
        jobs = self.jobs()
        for j in jobs:
            if j["id"] == job_id and j["status"] == "built":
                j["status"] = "played"
        self.save_jobs(jobs)

    def play(self, workers=3, only=None):
        jobs = self.jobs()
        todo = []
        for j in jobs:
            if j["status"] != "built" or (only is not None and j["id"] not in only):
                continue
            if only is None and self._finished(j["id"]):
                self._mark_played(j["id"])  # finished before an interruption
                continue
            todo.append(j)
        args = [(str(self.spec_path), str(self.out), j) for j in todo]
        results = {}
        if workers <= 1:
            for a in args:
                jid, summary = _play_one(a)
                results[jid] = summary
                self._mark_played(jid)
        else:
            import multiprocessing as mp

            with cf.ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context("spawn")) as ex:
                futures = [ex.submit(_play_one, a) for a in args]
                for fut in cf.as_completed(futures):
                    jid, summary = fut.result()
                    results[jid] = summary
                    self._mark_played(jid)
        return results


def _play_one(args):
    spec_path, out, job = args
    exp = Experiment(spec_path, out)
    cell = exp.cell(job)
    brief = cell["brief_obj"]
    adapter = get_adapter(job["engine"])
    compiled = compile_plan(brief.input_plan, seed=f"{brief.id}|{job['replicate']}|{job['seed']}")
    play_dir = exp.out / "plays" / job["id"]
    t0 = time.time()
    summary = adapter.play(exp.out / "builds" / job["id"], brief, compiled, play_dir, seed=job["seed"])
    summary["play_wall_s"] = round(time.time() - t0, 1)
    m = metrics_mod.compute(play_dir, brief, compiled) if (play_dir / "events.jsonl").exists() or (play_dir / "frames.jsonl").exists() else {"launch_ok": 0.0}
    if not (play_dir / "metrics.json").exists():
        write_json(play_dir / "metrics.json", m)
    events, _tel = metrics_mod.load_capture(play_dir)
    probes, moments = metrics_mod.sheet_moments(play_dir, brief, compiled)
    if media.frames_meta(play_dir):
        media.make_sheet(play_dir, events, compiled, probes, moments, play_dir / "sheet.jpg")
        media.make_video(play_dir, events, compiled, play_dir / "video.mp4")
    else:
        media.blank_sheet(play_dir / "sheet.jpg", "The game did not start: no frames were captured.")
    write_json(play_dir / "compiled_plan.json", compiled)
    write_json(play_dir / "play.json", summary)
    return job["id"], summary
