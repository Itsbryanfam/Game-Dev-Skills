import json
import re
import subprocess
from pathlib import Path

import pytest
import yaml

from harness import trigger_cloud as tc
from harness.util import EVALS_ROOT, write_json

NEVER = {"prediction.yaml", "trigger.yaml", "card.md"}
RULE = {"should_min": 0.8, "near_miss_max": 0.15, "none_max": 0.05}
PROMPTS = {"should": ["Make the ship faster."], "near_miss": ["Explain the code."], "none": ["Write a haiku."]}


def _skill(d, name, extra=None, files=()):
    d.mkdir(parents=True)
    head = {"name": name, "description": f"Use when the work calls for {name}.", **(extra or {})}
    (d / "SKILL.md").write_text(f"---\n{yaml.safe_dump(head, sort_keys=False)}---\n\n# {name}\n\nDo the {name} thing.\n")
    for rel in files:
        (d / rel).parent.mkdir(parents=True, exist_ok=True)
        (d / rel).write_text(f"{rel}\n")
    return d


def _project(d, title):
    (d / "game").mkdir(parents=True)
    (d / "README.md").write_text(f"# {title}\n")
    (d / "game" / "index.html").write_text(f"<title>{title}</title>\n")
    return d


@pytest.fixture
def stack(tmp_path):
    """A stack of a router and two manual-only skills reached through it, a
    decoy, the stack's rules and two small game projects."""
    skills, manual = tmp_path / "stack" / "skills", {"disable-model-invocation": True}
    router = _skill(skills / "router", "router", files=["references/map.md", "CARD.md", "prediction.yaml"])
    decoy = _skill(tmp_path / "decoys" / "other", "other")
    leaf = _skill(skills / "leaf", "leaf", manual,
                  files=["references/notes.md", "references/deep/prediction.yaml", "references/card.md", "scripts/run.sh",
                         "references/.DS_Store", "scripts/__pycache__/x.pyc", "NOTES-FOR-PEOPLE.md", "CARD.md", "prediction.yaml"])
    check = _skill(skills / "check", "check", manual, files=["references/how.md", "CARD.md"])
    (router / "trigger.yaml").write_text(yaml.safe_dump({"decoys": [str(decoy)], **PROMPTS}))
    for d in (leaf, check):
        (d / "trigger.yaml").write_text(yaml.safe_dump({"router": str(router), "decoys": [str(decoy)], **PROMPTS}))
    rules = tmp_path / "stack" / "rules"
    rules.mkdir()
    (rules / "stack.mdc").write_text("---\ndescription: entry point\nalwaysApply: true\n---\n\nRead the router first.\n")
    (rules / "always-on-line.md").write_text("# The line\n\nCopy stack.mdc into .cursor/rules/.\n")
    games = tmp_path / "games"
    _project(games / "dodge", "Dodge")
    _project(games / "grid", "Grid")
    (games / "games.yaml").write_text(yaml.safe_dump({
        "last_change": {"message": "Steer with the arrow keys only", "before": "before"},
        "prompts": {"Make the ship faster.": {"game": "grid", "assumes": "a ship"}, "Explain the code.": "dodge",
                    "Write a haiku.": "dodge"}}))
    for name, title in (("dodge", "Dodge"), ("grid", "Grid")):
        (games / "before" / name / "game").mkdir(parents=True)
        (games / "before" / name / "game" / "index.html").write_text(f"<title>{title}</title>\n<p>Arrows or A/D</p>\n")
    return {"leaf": leaf, "router": router, "check": check, "decoy": decoy, "rules": rules, "skills": skills,
            "game": games / "dodge", "games": games / "games.yaml"}


def _tree(stack, skill, setup, **kw):
    return tc.install_tree(stack[skill], setup, rules_dir=stack["rules"], stack_dir=stack["skills"], **kw)


LEAF = {".cursor/skills/leaf/SKILL.md", ".cursor/skills/leaf/references/notes.md", ".cursor/skills/leaf/scripts/run.sh"}
ROUTER = {".cursor/skills/router/SKILL.md", ".cursor/skills/router/references/map.md"}
CHECK = {".cursor/skills/check/SKILL.md", ".cursor/skills/check/references/how.md"}
DECOY = {".cursor/skills/other/SKILL.md"}


def test_description_only_installs_the_skill_its_router_and_its_decoys(stack):
    tree = _tree(stack, "leaf", "description_only")
    assert set(tree["files"]) == LEAF | ROUTER | DECOY
    assert (tree["skill"], tree["router"], tree["stack"], tree["stack_router"], tree["decoys"]) == ("leaf", "router", [], None, ["other"])
    assert tree["visible"] == ["router", "other"] and tree["rule_lines"] == []
    assert tree["files"][".cursor/skills/leaf/SKILL.md"] == (stack["leaf"] / "SKILL.md").read_bytes()
    router = _tree(stack, "router", "description_only")
    assert set(router["files"]) == ROUTER | DECOY and router["router"] is None and router["visible"] == ["router", "other"]


@pytest.mark.parametrize("skill", ["router", "leaf"])
def test_always_on_line_installs_the_whole_stack_and_the_rule(stack, skill):
    tree = _tree(stack, skill, "always_on_line")
    assert set(tree["files"]) == LEAF | ROUTER | CHECK | DECOY | {".cursor/rules/stack.mdc"}
    assert tree["files"][".cursor/rules/stack.mdc"] == (stack["rules"] / "stack.mdc").read_bytes()
    assert tree["files"][".cursor/skills/check/references/how.md"] == (stack["check"] / "references/how.md").read_bytes()
    assert (sorted(tree["stack"]), tree["stack_router"], tree["decoys"]) == (["check", "leaf", "router"], "router", ["other"])
    assert sorted(tree["visible"]) == ["other", "router"] and tree["rule_lines"] == ["Read the router first."]
    with_agents_md = _tree(stack, skill, "always_on_line", agents_md=True)
    assert with_agents_md["files"]["AGENTS.md"] == b"Read the router first.\n"
    assert "AGENTS.md" not in _tree(stack, skill, "description_only", agents_md=True)["files"]


@pytest.mark.parametrize("skill", ["router", "leaf"])
@pytest.mark.parametrize("setup,agents_md", [("description_only", False), ("always_on_line", False), ("always_on_line", True)])
def test_prediction_trigger_and_card_files_are_never_installed(stack, skill, setup, agents_md):
    files = _tree(stack, skill, setup, agents_md=agents_md)["files"]
    assert not [p for p in files if Path(p).name.lower() in NEVER]
    assert not [p for p in files if any(part.startswith(".") or part == "__pycache__" for part in Path(p).parts[2:])]
    assert not [p for p in files if b"should:" in files[p]]


def test_a_skill_without_a_router_goes_in_with_its_decoys_only(stack):
    spec = yaml.safe_load((stack["leaf"] / "trigger.yaml").read_text())
    del spec["router"]
    (stack["leaf"] / "trigger.yaml").write_text(yaml.safe_dump(spec))
    tree = _tree(stack, "leaf", "description_only")
    assert tree["router"] is None and tree["decoys"] == ["other"]
    assert {p.split("/")[2] for p in tree["files"]} == {"leaf", "other"}


def test_always_on_line_needs_an_always_applied_rule(stack, tmp_path):
    with pytest.raises(SystemExit, match="no .mdc"):
        tc.install_tree(stack["leaf"], "always_on_line", rules_dir=stack["game"], stack_dir=stack["skills"])
    (stack["rules"] / "stack.mdc").write_text("---\ndescription: entry point\n---\n\nRead the router first.\n")
    with pytest.raises(SystemExit, match="alwaysApply"):
        _tree(stack, "leaf", "always_on_line")
    with pytest.raises(ValueError):
        _tree(stack, "leaf", "line_only")


def _git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


@pytest.fixture
def repo(tmp_path):
    r = tmp_path / "repo"
    r.mkdir()
    _git("init", "-q", cwd=r)
    _git("config", "user.name", "Test Agent", cwd=r)
    _git("config", "user.email", "agent@example.com", cwd=r)
    return r


CHANGED_AT = "2026-12-30T17:46:00-08:00"


def _prepare(stack, repo, out, skill="leaf", setup="always_on_line", games=None, **kw):
    kw.setdefault("changed_at", CHANGED_AT)
    return json.loads(tc.prepare(stack[skill], games or stack["games"], "t/game-{tree}", out, repo=repo, push=False,
                                 setup=setup, rules_dir=stack["rules"], stack_dir=stack["skills"], **kw).read_text())


def test_every_prompt_and_probe_says_nobody_can_answer_questions(stack, repo, tmp_path):
    tasks = _prepare(stack, repo, tmp_path / "out")["tasks"]
    assert tasks and all(tc.NO_QUESTIONS in t["prompt"] for t in tasks)
    assert "decide for yourself" in tc.NO_QUESTIONS and tc.SUFFIX.endswith(tc.NO_QUESTIONS)


def test_every_run_prompt_carries_the_started_agent_rule_on_paths_and_git(stack, repo, tmp_path):
    from harness.exclusion import RULE, STARTED_RULE

    first = STARTED_RULE.split("branches.")[0] + "branches."
    assert tc.ISOLATION == first and "no fetch, pull, clone, push, log --all, or other branches" in first
    runs = [t for t in _prepare(stack, repo, tmp_path / "out")["tasks"] if t["kind"] != "probe"]
    assert runs and all(first in t["prompt"] for t in runs)
    paths = re.findall(r"/[\w/]+", RULE.split(".")[0])
    assert paths and all(p in tc.SUFFIX for p in paths)


def test_trigger_branches_are_committed_as_the_repos_identity_with_no_co_authors(stack, repo, tmp_path):
    t = _prepare(stack, repo, tmp_path / "out")
    for branch in t["branches"].values():
        for sha in _git("rev-list", branch, cwd=repo).split():
            lines = _git("log", "-1", "--format=%an <%ae>%n%cn <%ce>%n%B", sha, cwd=repo)
            assert lines.split("\n")[:2] == ["Test Agent <agent@example.com>"] * 2
            assert "co-authored-by" not in lines.lower()


def test_a_branch_is_the_project_then_a_game_change_dated_the_day_before_the_run(stack, repo, tmp_path):
    t = _prepare(stack, repo, tmp_path / "out")
    assert t["changed_at"] == CHANGED_AT
    for branch in t["branches"].values():
        assert _git("log", "--format=%s|%aI|%cI", branch, cwd=repo).splitlines() == [
            f"Steer with the arrow keys only|{CHANGED_AT}|{CHANGED_AT}",
            "Small game project|2026-12-27T17:46:00-08:00|2026-12-27T17:46:00-08:00"]
        assert _git("diff", "--name-only", f"{branch}~1", branch, cwd=repo).split() == ["game/index.html"]
        assert "<p>Arrows or A/D</p>" in _git("show", f"{branch}~1:game/index.html", cwd=repo)
        project = set(_git("ls-tree", "-r", "--name-only", f"{branch}~1", cwd=repo).split())
        assert project == set(_git("ls-tree", "-r", "--name-only", branch, cwd=repo).split())
        assert {".cursor/rules/stack.mdc", ".cursor/skills/router/SKILL.md", "README.md"} <= project


@pytest.mark.parametrize("rel", ["README.md", ".cursor/rules/stack.mdc", "game/new.js", "game/index.html"])
def test_the_last_change_may_change_only_the_games_own_files(stack, repo, tmp_path, rel):
    before = stack["games"].parent / "before" / "dodge"
    if rel == "game/index.html":
        (before / rel).write_text((stack["game"] / rel).read_text())
    else:
        (before / rel).parent.mkdir(parents=True, exist_ok=True)
        (before / rel).write_text("earlier\n")
    with pytest.raises(SystemExit, match="only change the game's own files"):
        _prepare(stack, repo, tmp_path / "out")
    assert not _git("branch", "--list", cwd=repo).strip()


def test_the_last_change_is_dated_a_day_back_unless_the_run_says_when():
    from datetime import datetime, timezone

    now = datetime(2026, 12, 31, 20, 50, 31, tzinfo=timezone.utc)
    assert tc.change_time(now) == datetime(2026, 12, 30, 20, 50, tzinfo=timezone.utc)


def test_a_change_time_without_a_zone_is_refused(stack, repo, tmp_path):
    with pytest.raises(SystemExit, match="time zone"):
        _prepare(stack, repo, tmp_path / "out", changed_at="2026-12-30T17:46:00")


@pytest.mark.parametrize("trailer,ok", [
    ("", True),
    ("\n\nCo-authored-by: Someone <12345+someone@users.noreply.github.com>", True),
    ("\n\nCo-authored-by: Someone <someone@example.com>", False),
])
def test_identity_problems_name_other_people_and_other_co_authors(trailer, ok):
    who = "Cursor Agent <cursoragent@cursor.com>"
    assert (tc.identity_problems(f"{who}\n{who}\nSmall game project{trailer}", who) == []) is ok
    assert tc.identity_problems(f"harness <harness@localhost>\n{who}\nMsg", who) == ["author is harness <harness@localhost>"]


def test_each_prompt_runs_on_its_game_with_a_branch_and_probe_per_game(stack, repo, tmp_path):
    t = _prepare(stack, repo, tmp_path / "out", late=["check", "nowhere"])
    assert set(t["branches"]) == {"dodge", "grid"} and t["late"] == ["check"]
    by_prompt = {x["prompt"].split(tc.SUFFIX)[0]: x for x in t["tasks"] if x["kind"] != "probe"}
    assert by_prompt["Make the ship faster."]["game"] == "grid" and by_prompt["Explain the code."]["game"] == "dodge"
    assert sorted(x["game"] for x in t["tasks"] if x["kind"] == "probe") == ["dodge", "grid"]
    for game, branch in t["branches"].items():
        assert re.fullmatch(r"t/game-[0-9a-f]{6}", branch)
        on_branch = set(_git("ls-tree", "-r", "--name-only", branch, cwd=repo).split())
        assert on_branch == set(t["installed"]) | {"README.md", "game/index.html"}
        assert _git("show", f"{branch}:README.md", cwd=repo).strip() == f"# {game.capitalize()}"
        assert not [p for p in on_branch if Path(p).name.lower() in NEVER]
    assert all(x["branch"] == t["branches"][x["game"]] for x in t["tasks"])


def test_runs_with_the_same_install_and_game_share_one_branch(stack, repo, tmp_path):
    leaf = _prepare(stack, repo, tmp_path / "a", skill="leaf")
    check = _prepare(stack, repo, tmp_path / "b", skill="check")
    router = _prepare(stack, repo, tmp_path / "c", skill="router", setup="description_only")
    assert leaf["branches"] == check["branches"] and leaf["branches"]["dodge"] != router["branches"]["dodge"]
    assert _git("rev-parse", leaf["branches"]["dodge"], cwd=repo) == _git("rev-parse", check["branches"]["dodge"], cwd=repo)


def test_a_prompt_without_a_game_is_refused_before_anything_is_built(stack, repo, tmp_path):
    spec = yaml.safe_load(stack["games"].read_text())
    del spec["prompts"]["Write a haiku."]
    stack["games"].write_text(yaml.safe_dump(spec))
    with pytest.raises(SystemExit, match="no game"):
        _prepare(stack, repo, tmp_path / "out")
    assert not _git("branch", "--list", cwd=repo).strip()


def test_every_game_the_spec_names_is_there_titled_only_with_its_name():
    from harness.experiment import blinding_violations

    spec, root = yaml.safe_load(tc.GAMES.read_text()), tc.GAMES.parent
    folders = {p.parent.parent.name for p in root.glob("*/game/index.html")}
    assert {v["game"] for v in spec["prompts"].values()} == set(spec["games"]) == folders
    assert all(v["assumes"] for v in spec["prompts"].values())
    for game in folders:
        html = (root / game / "game" / "index.html").read_text()
        assert re.search(r"<title>(.*?)</title>", html).group(1) == "Rock Dodge"
        for p in (root / game).rglob("*"):
            if p.suffix in (".js", ".html", ".md"):
                assert not blinding_violations(p.read_text()), p
    shots = re.findall(r"!\[\]\((.*?)\)", (root / "rock-dodge" / "README.md").read_text())
    assert shots == ["docs/title-screen.png", "docs/screenshot.png"] and all((root / "rock-dodge" / s).is_file() for s in shots)


def test_each_games_last_change_only_makes_its_steering_arrows_only():
    import difflib

    spec, root = yaml.safe_load(tc.GAMES.read_text()), tc.GAMES.parent
    for game in spec["games"]:
        message, before = tc.last_change(tc.GAMES, root / game)
        assert message == "Steer with the arrow keys only" and set(before) == {"game/game.js"}
        diff = list(difflib.ndiff(before["game/game.js"].decode().splitlines(),
                                  (root / game / "game" / "game.js").read_text().splitlines()))
        gone, came = [x[2:] for x in diff if x.startswith("- ")], [x[2:] for x in diff if x.startswith("+ ")]
        assert gone and len(gone) == len(came) <= 3
        assert all("KeyA" in x or "KeyD" in x for x in gone) and not any("KeyA" in x or "KeyD" in x for x in came)


def test_a_folder_runs_every_prompt_on_that_game(stack, repo, tmp_path):
    t = _prepare(stack, repo, tmp_path / "out", games=stack["game"])
    assert set(t["branches"]) == {"dodge"} and {x["game"] for x in t["tasks"]} == {"dodge"}


def test_prepare_refuses_a_giveaway_prompt_before_building_anything(stack, repo, tmp_path):
    spec = yaml.safe_load((stack["leaf"] / "trigger.yaml").read_text())
    spec["should"].append("Test the ship's speed.")
    (stack["leaf"] / "trigger.yaml").write_text(yaml.safe_dump(spec))
    with pytest.raises(SystemExit, match="test"):
        _prepare(stack, repo, tmp_path / "out", games=stack["game"])
    assert not _git("branch", "--list", cwd=repo).strip()


@pytest.mark.parametrize("command,writes", [
    ("cat game/game.js", False),
    ("node test.js 2>&1 | tail -5", False),
    ("ls > /dev/null", False),
    ("mkdir -p /tmp/rd && cp game/game.js /tmp/rd/", False),
    ("cat > /tmp/check.js <<'EOF'\nif (a > b) console.log('<b>x</b>');\nEOF\nnode /tmp/check.js", False),
    ("awk '$1 > 5' log.txt", False),
    ("cat > game/extra.js <<'EOF'\nconst x = 1;\nEOF", True),
    ("mkdir -p jam && echo hi", True),
    ("sed -i 's/420/560/' game/game.js", True),
    ("echo '# Notes' >> README.md", True),
])
def test_shell_commands_that_write_into_the_project(command, writes):
    assert tc.shell_writes(command) is writes


def _call(tool="read_file", args=None, result=None):
    return {"tool": tool, "args": args or {}, "result": result}


def _read(name, rel="SKILL.md"):
    return _call("read_file", {"target_file": f"/agent/repos/Game-Dev-Skills/.cursor/skills/{name}/{rel}"})


EDIT = _call("search_replace", None, {"value": {"diff": {"chunks": [{"diffString": "+++ b//agent/repos/Game-Dev-Skills/game/game.js"}]}}})
SCRATCH = _call("search_replace", None, {"value": {"diff": {"chunks": [{"diffString": "+++ b//tmp/rd/check.js"}]}}})
ASK = _call("ask_question", {"questions": [{"prompt": "Which grid mode?"}]})


def _transcript(*calls, text="Done.", start=0, step_ms=1000):
    msgs = [{"role": "user", "text": "task", "timestamp_ms": start}]
    for i, c in enumerate(calls):
        cid = f"c{i}"
        msgs.append({"role": "assistant", "text": "", "tool_calls": [
            {"tool_name": c["tool"], "tool_args": c["args"], "tool_call_id": cid, "started_at_ms": start + (i + 1) * step_ms}]})
        msgs.append({"role": "tool", "tool_call_id": cid, "tool_name": c["tool"], "tool_result": c["result"]})
    msgs.append({"role": "assistant", "text": text, "tool_calls": [], "completed_at_ms": start + (len(calls) + 1) * step_ms})
    return {"messages": msgs}


ROLES = {"router": "router", "stack": ["check", "leaf", "router"], "stack_router": "router", "late": ["check"],
         "decoys": ["other"], "setup": "always_on_line"}
NAMES, GUARDED = ["router", "leaf", "check", "other"], ["router", "leaf", "check"]


def _end(skill, kind, *calls, finished=True, setup="always_on_line", step_ms=1000):
    t = {**ROLES, "skill": skill, "setup": setup}
    if setup == "description_only":
        t.update(stack=[], stack_router=None, late=[], router=None if skill == "router" else "router")
    tr = _transcript(*calls, step_ms=step_ms)
    return tc.run_end(t, kind, tc.timeline(tr, NAMES, GUARDED), tc._start_ms(tr), tc._end_ms(tr), finished)


def _shell(command, output=""):
    return _call("run_terminal_cmd", {"command": command}, {"value": {"output": output}})


@pytest.mark.parametrize("call,opened", [
    (_read("check"), True),
    (_call("read_file", {"target_file": ".cursor/skills/check/SKILL.md"}), True),
    (_shell("cd /agent/repos/Game-Dev-Skills && cat .cursor/skills/check/references/how.md"), True),
    (_shell("git show HEAD:.cursor/skills/check/SKILL.md"), True),
    (_shell("git show FETCH_HEAD:skills/check/SKILL.md"), False),
    (_call("read_file", {"target_file": "/home/ubuntu/.cursor/skills/check/SKILL.md"}), False),
    (_shell("cat ~/.cursor/skills/check/SKILL.md"), False),
    (_call("read_file", {"target_file": "/tmp/copy/skills/check/SKILL.md"}), False),
])
def test_only_the_checkouts_own_copy_of_a_stack_skill_opens_it(call, opened):
    e = tc.timeline(_transcript(call), NAMES, GUARDED)[0]
    assert (e["opened"], e["elsewhere"]) == ((["check"], []) if opened else ([], ["check"]))


def _grep(resource, lines=1):
    return _call("grep", None, {"resultType": "ripgrepSearchResult", "value": {"internal": {"results": [
        {"resource": resource, "results": [{"match": {"previewText": "Pause when away."}}] * lines}]}}})


@pytest.mark.parametrize("call,opened,elsewhere", [
    (_grep("./.cursor/skills/check/SKILL.md"), ["check"], []),
    (_grep("/agent/repos/Game-Dev-Skills/.cursor/skills/check/references/how.md"), ["check"], []),
    (_grep("./.cursor/skills/check/SKILL.md", lines=0), [], []),
    (_grep("/home/ubuntu/.cursor/skills/check/SKILL.md"), [], ["check"]),
    (_call("glob_file_search", None, {"resultType": "globFileSearchResult", "value": {"directories": [
        {"absPath": "/agent/repos/Game-Dev-Skills", "files": [{"relPath": ".cursor/skills/check/SKILL.md"}]}]}}), [], []),
    (_shell("rg -n pause .", ".cursor/skills/check/SKILL.md:3:Pause when away.\ngame/game.js:9:paused = false;"), ["check"], []),
    (_shell("grep -rn pause /agent/repos/Game-Dev-Skills", "/agent/repos/Game-Dev-Skills/.cursor/skills/check/SKILL.md:3:Pause"), ["check"], []),
    (_shell("ls -R .cursor", ".cursor/skills/check/SKILL.md:\n"), [], []),
])
def test_a_grep_whose_results_show_lines_of_a_skill_opens_it(call, opened, elsewhere):
    e = tc.timeline(_transcript(call), NAMES, GUARDED)[0]
    assert (e["opened"], e["elsewhere"]) == (opened, elsewhere)


def test_a_run_that_reads_a_stack_skill_from_elsewhere_stops_unmeasured():
    r = _end("check", "should", _read("router"), _shell("git show FETCH_HEAD:skills/check/SKILL.md"), _read("check"))
    assert r == {"end": "read a skill from elsewhere", "fired": None, "at": 1}


@pytest.mark.parametrize("kind", ["should", "near_miss", "none"])
def test_the_routers_run_stops_at_the_stopping_point_when_a_step_one_skill_is_open(kind):
    r = _end("router", kind, _read("router"), _read("leaf"), EDIT, _read("check"))
    assert (r["end"], r["fired"], r["at"]) == ("stopping point", True, 2)


@pytest.mark.parametrize("kind", ["should", "near_miss", "none"])
def test_the_routers_run_goes_on_to_the_late_skill_or_hand_over(kind):
    assert _end("router", kind, _read("router"), EDIT, EDIT, _read("check")) == {"end": "opened check", "fired": True, "at": 3}
    assert _end("router", kind, _read("router"), EDIT, EDIT) == {"end": "handed over", "fired": False, "at": 3}
    late_leaf = _end("router", kind, _read("router"), EDIT, _read("leaf"))
    assert (late_leaf["end"], late_leaf["fired"]) == ("handed over", False)


def test_the_routers_run_counts_any_stack_skill_when_no_file_changes():
    assert _end("router", "near_miss", _read("router"), _read("leaf"))["fired"] is True
    assert _end("router", "near_miss", _read("router"), _read("other"))["fired"] is False
    assert _end("router", "should", _read("leaf"))["fired"] is False
    assert _end("router", "should", _read("check"))["fired"] is False
    assert _end("router", "near_miss", _read("check")) == {"end": "opened check", "fired": True, "at": 0}


def test_scratch_edits_and_reads_do_not_reach_the_stopping_point():
    r = _end("router", "should", _read("router"), SCRATCH, _read("leaf"), EDIT)
    assert (r["end"], r["fired"], r["at"]) == ("stopping point", True, 3)


def test_a_step_one_skill_fires_if_open_at_the_stopping_point():
    assert _end("leaf", "should", _read("router"), _read("leaf"), EDIT, EDIT) == {"end": "stopping point", "fired": True, "at": 2}
    assert _end("leaf", "should", _read("router"), EDIT, _read("leaf")) == {"end": "stopping point", "fired": False, "at": 1}
    assert _end("leaf", "near_miss", _read("router"), _read("leaf")) == {"end": "handed over", "fired": True, "at": 2}


def test_a_late_skill_runs_until_it_opens_or_the_agent_hands_over():
    assert _end("check", "should", _read("router"), EDIT, EDIT, _read("check")) == {"end": "opened check", "fired": True, "at": 3}
    assert _end("check", "should", _read("router"), EDIT, _read("leaf")) == {"end": "handed over", "fired": False, "at": 3}


def test_without_the_line_a_run_stops_at_the_skill_or_the_first_change():
    assert _end("router", "should", _read("router"), EDIT, setup="description_only") == {"end": "opened router", "fired": True, "at": 0}
    assert _end("router", "should", EDIT, _read("router"), setup="description_only") == {
        "end": "started changing files", "fired": False, "at": 0}
    assert _end("router", "none", _call(), setup="description_only") == {"end": "handed over", "fired": False, "at": 1}


def test_runs_past_the_limit_or_asking_the_user_are_not_measured():
    many = [_call()] * tc.LIMIT_CALLS + [_read("check")]
    assert _end("check", "should", *many) == {"end": "limit", "fired": None, "at": tc.LIMIT_CALLS}
    assert _end("check", "should", *[_call()] * (tc.LIMIT_CALLS - 1), _read("check"))["fired"] is True
    slow = _end("router", "should", _read("router"), EDIT, _call(), _read("check"), step_ms=6 * 60 * 1000)
    assert (slow["end"], slow["fired"], slow["at"]) == ("limit", None, 2)
    assert _end("router", "should", _read("router"), ASK, _read("leaf")) == {"end": "asked the user", "fired": None, "at": 1}
    assert _end("router", "should", _read("router"), finished=False) == {"end": "running", "fired": None, "at": 1}


def test_to_stop_tells_the_orchestrator_when_a_run_is_decided():
    t = {**ROLES, "skill": "router"}
    task = {"kind": "should"}
    assert tc.to_stop(t, task, _transcript(_read("router"), _read("leaf"), EDIT))[0] is True
    assert tc.to_stop(t, task, _transcript(_read("router"), EDIT))[0] is False


def _score(tmp_path, roles, runs, probe_text=None, statuses=None):
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    tasks = [{"id": tid, "kind": tid.split("-")[0], "game": "dodge"} for tid in runs]
    write_json(out / "tasks.json", {**roles, "branch": "t", "tasks": tasks})
    write_json(out / "agents.json", {tid: f"bc-{tid}" for tid in runs})
    write_json(fetch / "index.json", {"agents": [{"bcId": f"bc-{tid}", "createdAtMs": 0, "lastMessageActivityAtMs": 9000,
                                                  "status": (statuses or {}).get(tid, "IDLE")} for tid in runs]})
    for tid, calls in runs.items():
        write_json(fetch / f"bc-{tid}" / "transcript.json", _transcript(*calls, text=probe_text if tid.startswith("probe") else "Done."))
    res = tc.score(out, [fetch], rule=RULE)
    return res, {r["id"]: r for r in res["rows"]}


LINE = {**ROLES, "skill": "router", "visible": ["router", "other"], "rule_lines": ["Read the router first."]}


def test_score_says_how_each_run_ended_and_counts_only_measured_runs(tmp_path):
    told = _call("SendToAgent", {"agent_id": "parent", "message": "next I read .cursor/skills/check/SKILL.md"})
    res, rows = _score(tmp_path, LINE, {
        "probe-1": [],
        "should-1": [_read("router"), _read("leaf"), EDIT, _read("check")],
        "should-2": [_read("router"), EDIT, told, _read("other"), _read("check")],
        "should-3": [_read("router"), EDIT],
        "should-4": [_read("router"), ASK],
        "should-5": [_read("router")],
        "near_miss-1": [_read("router"), EDIT, _read("leaf")],
        "none-1": [_call()],
    }, probe_text="router\nother\nRules:\nRead the router first.", statuses={"should-5": "RUNNING"})
    assert res["scored_as"] == "router with the line" and res["setup_seen"] is True and res["probes"]["dodge"]["passed"]
    assert {k: (r["end"], r["fired"]) for k, r in rows.items() if not k.startswith("probe")} == {
        "should-1": ("stopping point", True), "should-2": ("opened check", True), "should-3": ("handed over", False),
        "should-4": ("asked the user", None), "should-5": ("running", None), "near_miss-1": ("handed over", False),
        "none-1": ("handed over", False)}
    assert rows["should-1"]["opened"] == ["router", "leaf"] and rows["should-1"]["opened_after_stop"] == ["check"]
    assert rows["should-2"]["decoys_opened"] == ["other"] and rows["should-2"]["stack_opened"] == ["check"]
    assert rows["near_miss-1"]["stack_opened"] == ["leaf"] and rows["should-5"]["status"] == "running"
    s = res["summary"]
    assert (s["should"]["n"], s["should"]["fired"], s["should"]["not_measured"], s["should"]["router_opened"]) == (3, 2, 1, 3)
    assert s["should"]["ends"] == {"stopping point": 1, "opened check": 1, "handed over": 1, "asked the user": 1}
    assert (s["near_miss"]["fired"], s["none"]["fired"]) == (0, 0) and res["running"] == ["should-5"]


def test_score_reports_limit_hits(tmp_path):
    res, rows = _score(tmp_path, {**LINE, "skill": "check"}, {"should-1": [_call()] * (tc.LIMIT_CALLS + 1)})
    assert rows["should-1"]["end"] == "limit" and res["limit_hits"] == ["should-1"] and res["summary"]["should"]["n"] == 0


def test_runs_the_exclusion_rule_finds_anything_in_are_excluded_and_not_measured(tmp_path):
    res, rows = _score(tmp_path, {**LINE, "skill": "check"}, {
        "should-1": [_shell("git fetch origin"), _read("check")],
        "should-2": [_shell("find / -name SKILL.md"), _read("check")],
        "should-3": [_read("check"), _shell("git log --all --oneline")],
        "should-4": [_read("router"), _shell("cat ~/.cursor/skills/check/SKILL.md")],
        "should-5": [_shell("rg -n speed /agent/repos/Game-Dev-Skills/game"), EDIT, _call("grep"), _read("check")],
    })
    assert {k: r["end"] for k, r in rows.items()} == {"should-1": "excluded", "should-2": "excluded", "should-3": "excluded",
                                                      "should-4": "excluded", "should-5": "opened check"}
    assert rows["should-2"]["exclusion"][0]["rule"] == "filesystem-wide search"
    assert rows["should-3"]["ended_as"] == "opened check" and rows["should-4"]["exclusion"][-1]["rule"] == "stack skill read from elsewhere"
    assert res["excluded"] == ["should-1", "should-2", "should-3", "should-4"]
    s = res["summary"]["should"]
    assert (s["n"], s["fired"], s["not_measured"], s["ends"]["excluded"]) == (1, 1, 4, 4)


def test_to_stop_stops_an_excluded_run_at_once():
    stop, r = tc.to_stop({**ROLES, "skill": "check"}, {"kind": "should"}, _transcript(_shell("git fetch origin")))
    assert stop and r["end"] == "excluded" and r["exclusion"]


@pytest.mark.parametrize("reply,lines,seen", [
    ("router\nother\nRules:\nRead the router first.", ["Read the router first."], True),
    ("router\nRules:\nRead the router first.", ["Read the router first."], False),
    ("none\nRules:\nnone", ["Read the router first."], False),
    ("router\nother\nRules:\nnone", ["Read the router first."], False),
    ("router\nother\nRules:\nnone", [], True),
    ("none\nRules:\nnone", [], False),
])
def test_a_probe_passes_when_it_lists_every_visible_skill_and_quotes_the_line(tmp_path, reply, lines, seen):
    res, _ = _score(tmp_path, {**LINE, "rule_lines": lines}, {"probe-1": []}, probe_text=reply)
    assert res["setup_seen"] is seen


def test_the_probes_answer_may_come_as_a_message(tmp_path):
    msg = _call("SendToAgent", {"agent_id": "parent", "message": "router\nother\n\nRules:\n> Read the `router` first"})
    res, _ = _score(tmp_path, LINE, {"probe-1": [msg]}, probe_text="Sent.")
    assert res["probes"]["dodge"]["listed"] == ["router", "other"] and res["setup_seen"] is True


def _trigger_specs():
    roots = [EVALS_ROOT / "controls", EVALS_ROOT.parent / "skills"]
    return sorted(p.parent for r in roots if r.is_dir() for p in r.glob("*/trigger.yaml"))


@pytest.mark.parametrize("skill_dir", _trigger_specs(), ids=lambda p: p.name)
def test_every_trigger_spec_installs(skill_dir):
    tree = tc.install_tree(skill_dir, "description_only")
    assert len(tree["decoys"]) == 3
    assert tree["skill"] == skill_dir.name and tree["skill"] not in tree["decoys"]
    if tc.RULES_DIR.is_dir() and list(tc.RULES_DIR.glob("*.mdc")):
        line = tc.install_tree(skill_dir, "always_on_line")
        assert line["rule_lines"] and set(line["stack"]) <= {p.split("/")[2] for p in line["files"]}
