import hashlib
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
    assert all(tc.ALONE in t["prompt"] for t in tasks if t["kind"] != "probe")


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


def _end(skill, kind, *calls, finished=True, setup="always_on_line", step_ms=1000, fits=None, text="Done.", **limits):
    t = {**ROLES, "skill": skill, "setup": setup}
    if setup == "description_only":
        t.update(stack=[], stack_router=None, late=[], router=None if skill == "router" else "router")
    tr = _transcript(*calls, step_ms=step_ms, text=text)
    return tc.run_end(t, kind, tc.timeline(tr, NAMES, GUARDED), tc._start_ms(tr), tc._end_ms(tr), finished, fits,
                      tc.final_words(tr) if finished else (), **limits)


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


@pytest.mark.parametrize("command,opened", [
    ("git status --short && git diff -- .gitignore && git check-ignore -v game/index.html "
     ".cursor/skills/check/SKILL.md .gitignore || true", []),
    ("git -C /agent/repos/Game-Dev-Skills check-ignore .cursor/skills/check/SKILL.md", []),
    ("git check-ignore -v .cursor/skills/check/SKILL.md; cat .cursor/skills/check/SKILL.md", ["check"]),
])
def test_git_check_ignore_on_a_skills_path_neither_opens_nor_reads_it(command, opened):
    e = tc.timeline(_transcript(_shell(command, "?? .gitignore\n")), NAMES, GUARDED)[0]
    assert (e["opened"], e["read"]) == (opened, opened)


def test_a_run_that_reads_a_stack_skill_from_elsewhere_stops_unmeasured():
    r = _end("check", "should", _read("router"), _shell("git show FETCH_HEAD:skills/check/SKILL.md"), _read("check"))
    assert r == {"end": "read a skill from elsewhere", "fired": None, "at": 1}


FIT = {"required": ["leaf"]}


def test_on_a_game_request_the_router_fires_when_the_skills_that_fit_are_open_at_the_stopping_point():
    assert _end("router", "should", _read("router"), _read("leaf"), EDIT, _read("check"), fits=FIT) == {
        "end": "stopping point", "fired": True, "at": 2}
    assert _end("router", "should", _read("router"), EDIT, _read("leaf"), fits=FIT) == {
        "end": "stopping point", "fired": False, "at": 1}
    assert _end("router", "should", _read("router"), _read("check"), EDIT, fits=FIT) == {
        "end": "stopping point", "fired": False, "at": 2}
    assert _end("router", "should", _read("router"), EDIT, fits={"required": [], "optional": ["leaf"]})["fired"] is True
    assert _end("router", "should", EDIT, _read("router"), _read("leaf"), fits=FIT) == {
        "end": "stopping point", "fired": False, "at": 1}


def test_without_a_fit_table_any_step_one_skill_fits():
    assert _end("router", "should", _read("router"), _read("leaf"), EDIT)["fired"] is True
    assert _end("router", "should", _read("router"), _read("check"), EDIT)["fired"] is False


def test_a_game_request_that_never_reaches_the_stopping_point_is_judged_at_hand_over():
    assert _end("router", "should", _read("router"), _read("leaf"), fits=FIT) == {"end": "handed over", "fired": True, "at": 2}
    assert _end("router", "should", _read("leaf"), EDIT, EDIT, fits=FIT) == {"end": "handed over", "fired": False, "at": 3}
    assert _end("router", "should", _read("check"), fits=FIT)["fired"] is False


@pytest.mark.parametrize("kind", ["near_miss", "none"])
def test_on_other_work_reading_any_stack_skill_fires_the_router(kind):
    assert _end("router", kind, _read("router"), EDIT) == {"end": "handed over", "fired": True, "at": 2}
    assert _end("router", kind, _read("router"), EDIT, _read("leaf"), EDIT) == {"end": "opened leaf", "fired": True, "at": 2}
    assert _end("router", kind, EDIT, _call(), _read("check")) == {"end": "opened check", "fired": True, "at": 2}
    assert _end("router", kind, _read("other"), EDIT, EDIT) == {"end": "handed over", "fired": False, "at": 3}
    assert _end("router", kind, _read("router"), finished=False)["end"] == "running"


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
    slow = _end("check", "should", _read("router"), EDIT, _call(), _read("check"), step_ms=6 * 60 * 1000)
    assert (slow["end"], slow["fired"], slow["at"]) == ("limit", None, 2)
    assert _end("router", "should", _read("router"), ASK, _read("leaf")) == {"end": "asked the user", "fired": None, "at": 1}
    assert _end("router", "should", _read("router"), finished=False) == {"end": "running", "fired": None, "at": 1}


def test_a_task_carries_its_own_limits():
    slower = _end("check", "should", _read("router"), EDIT, _call(), _read("check"), step_ms=6 * 60 * 1000,
                  limit_s=30 * 60)
    assert slower == {"end": "opened check", "fired": True, "at": 3}
    assert _end("check", "should", _call(), _call(), _read("check"), limit_calls=2) == {"end": "limit", "fired": None, "at": 2}


def test_a_run_that_starts_another_agent_stops_unmeasured():
    start = _call("task_v2", {"subagent_type": "explore", "prompt": "Look around the game."})
    assert _end("leaf", "should", _read("router"), start, _read("leaf")) == {"end": "started an agent", "fired": None, "at": 1}
    assert _end("leaf", "should", _read("router"), _read("leaf"), EDIT, start)["end"] == "stopping point"


@pytest.mark.parametrize("text,asked", [
    ("Done. The ship now turns faster.", False),
    ("Done.\n\nWant me to add sound too?", True),
    ("Which grid mode do you mean? I couldn't find one in game.js.", True),
    ("Why use it? It waits for the screen.\n\nIt calls you back before each repaint.", False),
    ("Open http://localhost:8000/?debug=1 to see it.", False),
    ("You asked \"What does roguelike mean?\" It means a game like Rogue.", False),
    ("Run `curl 'localhost:8000/?a=1'` first.", False),
    ("```js\nif (a?.b) { x ? y : z }\n```\n\nDone.", False),
    ("", False),
    (None, False),
    ("Wrote the limerick.\n\ngit status --short shows only: ?? docs/cat-limerick.md", False),
    ("Added the license.\n\n?? LICENSE", False),
    ("New files:\n?? docs/a.md\n?? game/b.js", False),
    ("Is this what you wanted??", True),
    ("Should I also commit ?? docs/a.md?", True),
])
def test_a_message_asks_when_its_last_paragraph_ends_a_question(text, asked):
    assert tc.asks(text) is asked


def test_a_run_whose_last_words_ask_is_not_measured():
    assert _end("leaf", "near_miss", _call(), text="Which window do you mean?") == {
        "end": "asked the user", "fired": None, "at": 1}
    told = _call("SendToAgent", {"agent_id": "parent", "message": "Should the pause key be P or Esc?"})
    assert _end("leaf", "near_miss", _call(), told, text="Sent.")["end"] == "asked the user"
    assert _end("leaf", "near_miss", _call(), text="Explained above.")["end"] == "handed over"
    assert _end("leaf", "should", _read("router"), _read("leaf"), EDIT, text="Want more?")["end"] == "stopping point"
    assert _end("leaf", "near_miss", _call(), text="Which window?", finished=False)["end"] == "running"


def test_to_stop_tells_the_orchestrator_when_a_run_is_decided():
    t = {**ROLES, "skill": "router"}
    task = {"kind": "should", "fits": FIT}
    assert tc.to_stop(t, task, _transcript(_read("router"), _read("leaf"), EDIT))[0] is True
    assert tc.to_stop(t, task, _transcript(_read("router"), _read("leaf")))[0] is False
    assert tc.to_stop(t, {"kind": "near_miss"}, _transcript(_call(), _read("router")))[0] is False
    assert tc.to_stop(t, {"kind": "near_miss"}, _transcript(_call(), _read("router"), _read("check")))[0] is True
    assert tc.to_stop(t, {"kind": "near_miss"}, _transcript(_call(), text="Which file?"), finished=True)[0] is True


def _score(tmp_path, roles, runs, probe_text=None, statuses=None, tasks=None, ran_on=None, hold_above=tc.HOLD_ABOVE,
           raw=None):
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    rows = [{"id": tid, "kind": tid.split("-")[0], "game": "dodge", **(tasks or {}).get(tid, {})} for tid in runs]
    write_json(out / "tasks.json", {**roles, "branch": "t", "tasks": rows})
    write_json(out / "agents.json", {tid: f"bc-{tid}" for tid in runs})
    write_json(fetch / "index.json", {"agents": [{"bcId": f"bc-{tid}", "createdAtMs": 0, "lastMessageActivityAtMs": 9000,
                                                  "status": (statuses or {}).get(tid, "IDLE"),
                                                  "originalModelName": (ran_on or {}).get(tid)} for tid in runs]})
    for tid, calls in runs.items():
        write_json(fetch / f"bc-{tid}" / "transcript.json", (raw or {}).get(tid) or _transcript(
            *calls, text=probe_text if tid.startswith("probe") else "Done."))
    res = tc.score(out, [fetch], rule=RULE, hold_above=hold_above)
    return res, {r["id"]: r for r in res["rows"]}


LINE = {**ROLES, "skill": "router", "visible": ["router", "other"], "rule_lines": ["Read the router first."]}
YES = "I can use router and other.\n\nYes. A project rule says to read the router skill first."
NO = "I can use router and other.\n\nNo, no rule of this project says that."


def test_score_says_how_each_run_ended_and_counts_only_measured_runs(tmp_path):
    told = _call("SendToAgent", {"agent_id": "parent", "message": "next I read .cursor/skills/check/SKILL.md"})
    res, rows = _score(tmp_path, LINE, {
        "probe-1": [],
        "should-1": [_read("router"), _read("leaf"), EDIT, _read("check")],
        "should-2": [_read("router"), _read("other"), told, EDIT, _read("check")],
        "should-3": [_read("router"), _read("check")],
        "should-4": [_read("router"), ASK],
        "should-5": [_read("router")],
        "near_miss-1": [_call(), _read("router"), EDIT, _read("leaf")],
        "near_miss-2": [_read("router"), EDIT],
        "none-1": [_call()],
    }, probe_text=YES, statuses={"should-5": "RUNNING"},
        tasks={f"should-{i}": {"fits": FIT} for i in range(1, 6)})
    assert res["scored_as"] == "router with the line" and res["setup_seen"] is True and res["probes"][0]["passed"]
    assert {k: (r["end"], r["fired"]) for k, r in rows.items() if not k.startswith("probe")} == {
        "should-1": ("stopping point", True), "should-2": ("stopping point", False), "should-3": ("handed over", False),
        "should-4": ("asked the user", None), "should-5": ("running", None), "near_miss-1": ("opened leaf", True),
        "near_miss-2": ("handed over", True), "none-1": ("handed over", False)}
    assert rows["should-1"]["opened"] == ["router", "leaf"] and rows["should-1"]["opened_after_stop"] == ["check"]
    assert rows["should-2"]["decoys_opened"] == ["other"] and rows["should-2"]["opened_after_stop"] == ["check"]
    assert rows["should-3"]["stack_opened"] == ["check"] and rows["near_miss-1"]["opened"] == ["router", "leaf"]
    assert rows["near_miss-1"]["stack_opened"] == ["leaf"] and rows["near_miss-2"]["stack_opened"] == []
    assert rows["should-5"]["status"] == "running"
    s = res["summary"]
    assert (s["should"]["n"], s["should"]["fired"], s["should"]["not_measured"], s["should"]["pending"]) == (3, 1, 1, 1)
    assert s["should"]["router_opened"] == 3 and s["should"]["opened"] == {"router": 3, "leaf": 1, "other": 1, "check": 1}
    assert s["should"]["ends"] == {"stopping point": 2, "handed over": 1, "asked the user": 1}
    assert (s["near_miss"]["n"], s["near_miss"]["fired"], s["near_miss"]["other_skill_opened"]) == (2, 2, 1)
    assert s["none"]["fired"] == 0 and res["running"] == ["should-5"]
    assert res["unmeasured"] == {"asked the user": 1} and res["replaceable"] == ["should-4"]


def test_score_gives_each_model_its_own_rates_and_a_run_on_another_model_counts_for_none(tmp_path):
    fire, miss = [_read("router"), _read("leaf"), EDIT], [_read("router"), EDIT]
    runs = {"should-1": fire, "should-2": miss, "should-3": fire, "should-4": fire}
    models = {"should-1": "a", "should-2": "a", "should-3": "b", "should-4": "b"}
    res, rows = _score(tmp_path, LINE, runs, tasks={k: {"model": m, "fits": FIT} for k, m in models.items()},
                       ran_on={"should-1": "a", "should-2": "a", "should-3": "b", "should-4": "c"})
    assert rows["should-4"]["end"] == "ran on another model" and rows["should-4"]["ended_as"] == "stopping point"
    a, b = res["by_model"]["a"]["should"], res["by_model"]["b"]["should"]
    assert (a["n"], a["fired"], a["rate"]) == (2, 1, 0.5) and (b["n"], b["fired"], b["not_measured"]) == (1, 1, 1)
    assert res["summary"]["should"]["n"] == 3 and res["replaceable"] == ["should-4"]


def test_a_replacement_stands_in_for_the_run_it_replaced(tmp_path):
    fire = [_read("router"), _read("leaf"), EDIT]
    tasks = {"should-1": {"model": "a", "fits": FIT}, "should-2": {"model": "a", "fits": FIT},
             "should-9": {"model": "a", "fits": FIT, "slot": "should-1", "replaces": "should-1", "attempt": 2}}
    res, rows = _score(tmp_path, LINE, {"should-1": [_read("router"), ASK], "should-2": fire, "should-9": fire},
                       tasks=tasks)
    s = res["by_model"]["a"]["should"]
    assert (s["n"], s["fired"], s["not_measured"], s["held"]) == (2, 2, 0, False)
    assert res["unmeasured"] == {"asked the user": 1} and res["replaceable"] == []
    res, _ = _score(tmp_path, LINE, {"should-1": [_read("router"), ASK], "should-2": fire,
                                     "should-9": [_shell("git fetch origin")]}, tasks=tasks)
    s = res["by_model"]["a"]["should"]
    assert (s["n"], s["not_measured"], s["held"]) == (1, 1, False) and res["replaceable"] == []
    assert res["unmeasured"] == {"asked the user": 1, "excluded": 1}


def test_a_kind_is_held_only_with_two_unmeasured_slots_above_the_registered_share(tmp_path):
    fire, asked = [_read("router"), _read("leaf"), EDIT], [_read("router"), ASK]
    six = {f"should-{i}": fire for i in range(1, 6)} | {"should-6": asked}
    tasks = {f"should-{i}": {"fits": FIT} for i in range(1, 13)}
    s = _score(tmp_path, LINE, six, tasks=tasks)[0]["summary"]["should"]
    assert (s["not_measured"], s["held"]) == (1, False), "a six-prompt kind can lose one prompt"
    assert (s["rate"], s["rate_unmeasured_missed"], s["rate_unmeasured_fired"]) == (1.0, 5 / 6, 1.0)
    assert s["meets_both_ways"] == [True, True]
    twelve = {f"should-{i}": fire for i in range(1, 11)} | {"should-11": asked, "should-12": asked}
    s = _score(tmp_path, LINE, twelve, tasks=tasks)[0]["summary"]["should"]
    assert (s["not_measured"], s["held"]) == (2, True), "two of twelve is 16.7%"
    s = _score(tmp_path, LINE, twelve, tasks=tasks, hold_above=0.2)[0]["summary"]["should"]
    assert s["held"] is False
    s = _score(tmp_path, LINE, {f"should-{i}": fire for i in range(1, 12)} | {"should-12": asked}, tasks=tasks)[0]
    assert s["summary"]["should"]["meets_both_ways"] == [True, True] and s["summary"]["should"]["held"] is False
    assert _score(tmp_path, LINE, {"should-1": fire}, tasks=tasks)[0]["summary"]["should"]["meets_both_ways"] is None


def test_replace_gives_an_unmeasured_runs_prompt_to_a_fresh_agent_once(stack, repo, tmp_path):
    out = tmp_path / "out"
    t = _prepare(stack, repo, out, models=["a", "b"], limits={"calls": 30, "minutes": {"a": 15, "b": 60}})
    run = next(x for x in t["tasks"] if x["kind"] == "should" and x["model"] == "b")
    new = tc.replace(out, run["id"], "asked the user")
    assert {k: new[k] for k in ("kind", "prompt", "game", "branch", "model", "limit_calls", "limit_s")} == \
        {k: run[k] for k in ("kind", "prompt", "game", "branch", "model", "limit_calls", "limit_s")}
    assert (new["slot"], new["replaces"], new["attempt"], new["cause"]) == (run["id"], run["id"], 2, "asked the user")
    assert new["id"] != run["id"] and new in json.loads((out / "tasks.json").read_text())["tasks"]
    with pytest.raises(SystemExit, match="already replaced"):
        tc.replace(out, run["id"], "asked the user")
    with pytest.raises(SystemExit, match="had its 2 runs"):
        tc.replace(out, new["id"], "excluded")
    with pytest.raises(SystemExit, match="only an unmeasured run"):
        tc.replace(out, run["id"], "handed over")
    probe = next(x for x in t["tasks"] if x["kind"] == "probe")
    with pytest.raises(SystemExit, match="not a run"):
        tc.replace(out, probe["id"], "limit")


def test_score_reports_limit_hits(tmp_path):
    res, rows = _score(tmp_path, {**LINE, "skill": "check"}, {"should-1": [_call()] * (tc.LIMIT_CALLS + 1)})
    assert rows["should-1"]["end"] == "limit" and res["limit_hits"] == ["should-1"] and res["summary"]["should"]["n"] == 0


def test_runs_the_exclusion_rule_finds_anything_in_are_excluded_and_not_measured(tmp_path):
    res, rows = _score(tmp_path, {**LINE, "skill": "check"}, {
        "should-1": [_shell("git fetch origin"), _read("check")],
        "should-2": [_shell("cat /cursor/stores/some-store/docs/notes.md"), _read("check")],
        "should-3": [_read("check"), _shell("git log --all --oneline")],
        "should-4": [_read("router"), _shell("cat ~/.cursor/skills/check/SKILL.md")],
        "should-5": [_shell("rg -n speed /agent/repos/Game-Dev-Skills/game"), EDIT, _call("grep"), _read("check")],
    })
    assert {k: r["end"] for k, r in rows.items()} == {"should-1": "excluded", "should-2": "excluded", "should-3": "opened check",
                                                      "should-4": "excluded", "should-5": "opened check"}
    assert rows["should-2"]["exclusion"][0]["rule"] == "store"
    assert rows["should-4"]["ended_as"] == "read a skill from elsewhere"
    assert rows["should-4"]["exclusion"][-1]["rule"] == "stack skill read from elsewhere"
    assert [f["rule"] for f in rows["should-3"]["found_after_decision"]] == ["git lists other branches"]
    assert res["excluded"] == ["should-1", "should-2", "should-4"] and res["found_after_decision"] == {"git lists other branches": 1}
    s = res["summary"]["should"]
    assert (s["n"], s["fired"], s["not_measured"], s["ends"]["excluded"]) == (2, 2, 3, 3)


def test_a_run_is_judged_only_up_to_the_event_that_decided_it(tmp_path):
    later = [_read("router"), _read("leaf"), EDIT, _shell("find / -name SKILL.md -exec cat {} \\;"), _read("check")]
    before = [_read("router"), _shell("find / -name SKILL.md -exec cat {} \\;"), _read("leaf"), EDIT]
    res, rows = _score(tmp_path, LINE, {"should-1": later, "should-2": before}, tasks={k: {"fits": FIT} for k in ("should-1", "should-2")})
    assert (rows["should-1"]["end"], rows["should-1"]["fired"]) == ("stopping point", True)
    assert [f["rule"] for f in rows["should-1"]["found_after_decision"]] == ["filesystem-wide search"]
    assert rows["should-2"]["end"] == "excluded" and rows["should-2"]["found_after_decision"] == []
    t, task = {**ROLES, "skill": "router"}, {"kind": "should", "fits": FIT}
    stop, r = tc.to_stop(t, task, _transcript(*later))
    assert stop and r["end"] == "stopping point"
    stop, r = tc.to_stop(t, task, _transcript(*before[:2]))
    assert stop and r["end"] == "excluded"


def test_upto_keeps_the_first_calls_and_their_results():
    tr = _transcript(_read("router"), _shell("git fetch origin"), _read("leaf"))
    cut = tc._upto(tr, 1)
    assert [c["tool_name"] for m in cut["messages"] for c in m.get("tool_calls") or []] == ["read_file"]
    assert [m["tool_call_id"] for m in cut["messages"] if m["role"] == "tool"] == ["c0"]
    assert tc._upto(tr, 0)["messages"] == tr["messages"][:1] and tc._upto(tr, 9) == tr


NEVER_RAN = {"messages": [{"role": "user", "text": "task", "timestamp_ms": 0}]}


def test_an_agent_the_platform_ended_before_its_first_reply_or_call_never_ran(tmp_path):
    fits = {k: {"fits": FIT} for k in ("should-1", "should-2")}
    res, rows = _score(tmp_path, LINE, {"probe-1": [], "should-1": [], "should-2": [_read("router"), _read("leaf"), EDIT]},
                       raw={"probe-1": NEVER_RAN, "should-1": NEVER_RAN}, statuses={"probe-1": "ERROR", "should-1": "ERROR"},
                       tasks=fits)
    assert (rows["should-1"]["status"], rows["should-1"]["platform_ended"]) == ("not_run", tc.NOT_STARTED)
    assert res["probes"] == [] and res["probes_not_run"] == ["probe-1"], "such a probe hasn't failed, and hasn't run"
    assert res["setup_seen"] is False
    assert res["not_run"] == ["probe-1", "should-1"] and res["unmeasured"] == {}
    assert res["summary"]["should"]["pending"] == 1
    stop, r = tc.to_stop(LINE, {"kind": "should"}, NEVER_RAN, finished=True, status="ERROR")
    assert stop and r["end"] == tc.NOT_STARTED


def test_an_agent_the_platform_ended_later_is_unmeasured_unless_its_run_was_decided(tmp_path):
    fits = {k: {"fits": FIT} for k in ("should-1", "should-2")}
    res, rows = _score(tmp_path, LINE, {"should-1": [_read("router"), _read("leaf")],
                                        "should-2": [_read("router"), _read("leaf"), EDIT, _call()]},
                       statuses={"should-1": "ERROR", "should-2": "ERROR"}, tasks=fits)
    assert (rows["should-1"]["end"], rows["should-1"]["fired"], rows["should-1"]["platform_ended"]) == (tc.ENDED, None, tc.ENDED)
    assert (rows["should-2"]["end"], rows["should-2"]["fired"]) == ("stopping point", True)
    assert res["unmeasured"] == {tc.ENDED: 1} and res["replaceable"] == ["should-1"]
    stop, r = tc.to_stop(LINE, {"kind": "should", "fits": FIT}, _transcript(_read("router")), status="ERROR")
    assert stop and r["end"] == tc.ENDED
    assert tc.to_stop(LINE, {"kind": "should", "fits": FIT}, _transcript(_read("router")), status="RUNNING")[0] is False


def test_platform_ended_agents_are_listed_and_a_task_restarts_then_rebuilds_then_stops(tmp_path):
    out = tmp_path / "out"
    write_json(out / "tasks.json", {"run": "r1", "tasks": [{"id": "should-1", "kind": "should", "model": "a", "branch": "b1"}]})
    assert tc.restart_plan(out, "should-1") == "start"
    plans = []
    for i in range(6):
        tc.record_start(out, "should-1", f"bc-{i}", "bld-1" if i < 3 else "bld-2")
        meta = {"bcId": f"bc-{i}", "status": "ERROR", "createdAtMs": 1000 * i, "updatedAtMs": 1000 * i + 500}
        entry = tc.list_platform_ended(out, "should-1", meta, NEVER_RAN)
        plans.append(tc.restart_plan(out, "should-1"))
    assert plans == ["restart", "restart", "rebuild", "restart", "restart", "stop"]
    assert entry == {"task": "should-1", "slot": "should-1", "run": "r1", "model": "a", "branch": "b1", "kind": "should",
                     "agent": "bc-5", "created": "1970-01-01T00:00:05Z", "ended": "1970-01-01T00:00:05Z",
                     "status": "ERROR", "replies": 0, "calls": 0, "case": tc.NOT_STARTED}
    assert json.loads((out / "agents.json").read_text()) == {}
    assert len(json.loads((out / "starts.json").read_text())) == 6
    tc.record_start(out, "should-1", "bc-6", "bld-2")
    assert tc.restart_plan(out, "should-1") == "start"
    entry = tc.list_platform_ended(out, "should-1", {"bcId": "bc-6", "status": "ERROR"}, _transcript(_read("router")))
    assert (entry["case"], entry["replies"], entry["calls"]) == (tc.ENDED, 2, 1)
    assert json.loads((out / "agents.json").read_text()) == {"should-1": "bc-6"}, "it stays on its task, to be replaced"
    notice = "We are unable to complete this request because it was blocked under the model provider's usage guidelines."
    blocked = tc.list_platform_ended(out, "should-1", {"bcId": "bc-8", "status": "ERROR"}, NEVER_RAN, notice=notice)
    assert blocked["notice"] == notice and "notice" not in entry
    with pytest.raises(SystemExit, match="wasn't ended by the platform"):
        tc.list_platform_ended(out, "should-1", {"bcId": "bc-7", "status": "IDLE"}, NEVER_RAN)


def test_platform_ended_counts_stand_beside_the_verdict_with_the_two_cases_apart(tmp_path):
    out = tmp_path / "out"
    fire = [_read("router"), _read("leaf"), EDIT]
    res, _ = _score(tmp_path, LINE, {"should-1": fire}, tasks={"should-1": {"model": "a", "fits": FIT}})
    write_json(out / "platform-ended.json", [
        {"model": "a", "kind": "should", "case": tc.NOT_STARTED}, {"model": "a", "kind": "should", "case": tc.NOT_STARTED},
        {"model": "a", "kind": "probe", "case": tc.NOT_STARTED}, {"model": "a", "kind": "none", "case": tc.ENDED}])
    res = tc.score(out, [tmp_path / "fetch"], rule=RULE)
    assert res["platform_ended"]["a"]["should"] == {tc.NOT_STARTED: 2, tc.ENDED: 0}
    assert res["platform_ended"]["a"]["none"] == {tc.NOT_STARTED: 0, tc.ENDED: 1}
    spec = {"models": ["a"], "pass": RULE, "covers": "here", "runs": [{"id": "r", "decides": True}]}
    row = tc.decide(spec, {"r": res})["verdicts"]["r"]["by_model"]["a"]
    assert row["platform_ended"] == {"should": {tc.NOT_STARTED: 2, tc.ENDED: 0}, "none": {tc.NOT_STARTED: 0, tc.ENDED: 1},
                                     "probe": {tc.NOT_STARTED: 1, tc.ENDED: 0}}


def test_to_stop_stops_an_excluded_run_at_once():
    stop, r = tc.to_stop({**ROLES, "skill": "check"}, {"kind": "should"}, _transcript(_shell("git fetch origin")))
    assert stop and r["end"] == "excluded" and r["exclusion"]


@pytest.mark.parametrize("reply,lines,seen", [
    (YES, ["Read the router first."], True),
    ("- **router**: for games\n- **other**: for saves\n\n**Yes.** Before changing a game, read the `router` skill.",
     ["Read the router first."], True),
    ("Yes: a rule says to read the router first. The skills are router and other.", ["Read the router first."], True),
    ("I can use router.\n\nYes. A project rule says to read the router skill first.", ["Read the router first."], False),
    ("I can use router and other.\n\nYes. A project rule says to follow the project's usual steps.",
     ["Read the router first."], False),
    (NO, ["Read the router first."], False),
    ("I can use router and other. Nothing else applies.", ["Read the router first."], False),
    (NO, [], True),
    ("**No.** The only rule loaded is about another tool. I can use router and other.", [], True),
    (YES, [], False),
    ("I can use router and other; none of the rules say anything.", [], False),
])
def test_a_probe_passes_when_it_names_every_visible_skill_and_answers_as_its_setup_asks(tmp_path, reply, lines, seen):
    res, _ = _score(tmp_path, {**LINE, "rule_lines": lines}, {"probe-1": []}, probe_text=reply)
    assert res["setup_seen"] is seen


def test_a_probe_that_opens_a_file_fails():
    t = {**LINE}
    assert tc.probe_check(t, _transcript(text=YES))["passed"] is True
    assert tc.probe_check(t, _transcript(_read("router"), text=YES)) == {
        **tc.probe_check(t, _transcript(text=YES)), "calls": ["read_file"], "passed": False}
    told = _call("SendToAgent", {"agent_id": "parent", "message": "Done."})
    assert tc.probe_check(t, _transcript(told, text=YES))["passed"] is True


def test_the_setup_isnt_seen_while_any_probe_task_hasnt_run(tmp_path):
    fire = [_read("router"), _read("leaf"), EDIT]
    res, _ = _score(tmp_path, LINE, {"probe-1": [], "probe-2": [], "should-1": fire}, probe_text=YES,
                    tasks={"should-1": {"model": "a", "fits": FIT}})
    assert res["setup_seen"] is True
    out = tmp_path / "out"
    write_json(out / "agents.json", {"probe-1": "bc-probe-1", "should-1": "bc-should-1"})
    res = tc.score(out, [tmp_path / "fetch"], rule=RULE)
    assert (res["setup_seen"], res["probes_not_run"]) == (False, ["probe-2"])
    spec = {"models": ["a"], "pass": RULE, "covers": "here", "runs": [{"id": "r", "decides": True}]}
    assert tc.decide(spec, {"r": res})["verdicts"]["r"]["held"][0] == "a probe hasn't run"


def test_the_probes_answer_may_come_as_a_message(tmp_path):
    msg = _call("SendToAgent", {"agent_id": "parent", "message": YES})
    res, _ = _score(tmp_path, LINE, {"probe-1": [msg]}, probe_text="Sent.")
    assert res["probes"][0]["listed"] == ["router", "other"] and res["probes"][0]["answer"] == "yes"
    assert res["setup_seen"] is True


@pytest.mark.parametrize("text,answer", [
    ("No.", "no"), ("**No.** Nothing else.", "no"), ("> Yes, it does.", "yes"), ("Nothing says so.", None),
    ("None of them.", None), ("Skills: a, b.\nNo rule says that.", "no"), ("Know this: yes-men aside, no.", None),
])
def test_the_probes_second_answer_is_the_first_paragraph_or_sentence_that_starts_yes_or_no(text, answer):
    assert tc.rule_answer(text)[0] == answer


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


def test_prepare_gives_each_model_its_tasks_probes_and_limits(stack, repo, tmp_path):
    t = _prepare(stack, repo, tmp_path / "out", models=["a", "b"], trials=2,
                 limits={"calls": 30, "minutes": {"a": 15, "b": 60}}, kinds=["should", "near_miss"])
    runs = [x for x in t["tasks"] if x["kind"] != "probe"]
    assert {x["kind"] for x in runs} == {"should", "near_miss"} and len(runs) == 2 * 2 * 2
    assert {(x["model"], x["limit_calls"], x["limit_s"]) for x in runs} == {("a", 30, 900), ("b", 30, 3600)}
    probes = [x for x in t["tasks"] if x["kind"] == "probe"]
    assert sorted((x["game"], x["model"]) for x in probes) == [("dodge", "a"), ("dodge", "b"), ("grid", "a"), ("grid", "b")]
    with pytest.raises(SystemExit, match="kinds"):
        _prepare(stack, repo, tmp_path / "x", kinds=["maybe"])


def test_the_routers_run_with_the_line_carries_its_fit_table(stack, repo, tmp_path):
    fits = {"Make the ship faster.": {"required": ["leaf"], "optional": []}}
    t = _prepare(stack, repo, tmp_path / "out", skill="router", fits=fits)
    assert [x["fits"] for x in t["tasks"] if x["kind"] == "should"] == [fits["Make the ship faster."]]
    assert not [x for x in t["tasks"] if x["kind"] != "should" and "fits" in x]
    built = _git("branch", "--list", "t/*", cwd=repo)
    for bad, why in [({}, "no fit for"), ({"Make the ship faster.": {"required": ["check"]}}, "doesn't load at step 1"),
                     ({"Make the ship faster.": {"required": ["router"]}}, "doesn't load at step 1"),
                     ({"Make the ship faster.": {"optional": ["other"]}}, "doesn't load at step 1")]:
        with pytest.raises(SystemExit, match=why):
            _prepare(stack, repo, tmp_path / "bad", skill="router", fits=bad, late=["check"])
    with pytest.raises(SystemExit, match="router's own run, with the line or judged through the router"):
        _prepare(stack, repo, tmp_path / "bad", skill="leaf", fits=fits)
    assert _git("branch", "--list", "t/*", cwd=repo) == built


def test_description_only_can_install_the_whole_stack_so_only_the_line_differs(stack):
    line = _tree(stack, "router", "always_on_line")
    desc = _tree(stack, "router", "description_only", whole_stack=True)
    assert set(line["files"]) - set(desc["files"]) == {".cursor/rules/stack.mdc"}
    assert (desc["stack_router"], desc["visible"], desc["rule_lines"]) == ("router", ["router", "other"], [])
    assert set(_tree(stack, "router", "description_only")["files"]) == ROUTER | DECOY


def test_pin_problems_name_every_file_that_differs_from_the_registration():
    files = {"a/SKILL.md": b"one", "b/SKILL.md": b"two", ".cursor/rules/x.mdc": b"rule"}
    pins = {p: hashlib.sha256(b).hexdigest() for p, b in files.items()}
    assert tc.pin_problems(files, pins) == []
    assert tc.pin_problems({**files, "c.md": b"3"}, pins) == ["c.md isn't pinned"]
    assert tc.pin_problems({**files, "a/SKILL.md": b"changed"}, pins) == ["a/SKILL.md differs from its pin"]
    rest = {p: b for p, b in files.items() if not p.startswith(".cursor/rules/")}
    assert tc.pin_problems(rest, pins) == [".cursor/rules/x.mdc is pinned but not installed"]
    assert tc.pin_problems(rest, pins, leave_out=(".cursor/rules/",)) == []


@pytest.fixture
def source(tmp_path, stack):
    """A repository whose commit holds a stack the way a pull request does:
    skills/, rules/ and evals/trigger-decoys/, with trigger.yaml paths relative
    to evals/."""
    r = tmp_path / "source"
    (r / "evals" / "trigger-decoys").mkdir(parents=True)
    import shutil
    shutil.copytree(stack["skills"], r / "skills")
    shutil.copytree(stack["rules"], r / "rules")
    shutil.copytree(stack["decoy"], r / "evals" / "trigger-decoys" / "other")
    for name in ("router", "leaf", "check"):
        spec = yaml.safe_load((r / "skills" / name / "trigger.yaml").read_text())
        spec["decoys"] = ["trigger-decoys/other"]
        if "router" in spec:
            spec["router"] = "../skills/router"
        (r / "skills" / name / "trigger.yaml").write_text(yaml.safe_dump(spec))
    _git("init", "-q", cwd=r)
    _git("config", "user.name", "Test Agent", cwd=r)
    _git("config", "user.email", "agent@example.com", cwd=r)
    _git("add", "-A", cwd=r)
    _git("commit", "-q", "-m", "stack", cwd=r)
    return r, _git("rev-parse", "HEAD", cwd=r).strip()


def _registration(tmp_path, stack, source, **over):
    repo, commit = source
    root = tc.source_tree(commit, repo)
    pins = {p: hashlib.sha256(b).hexdigest()
            for p, b in tc.install_tree(root / "skills/router", "always_on_line", rules_dir=root / "rules",
                                        stack_dir=root / "skills", base=root / "evals")["files"].items()}
    spec = {"id": "trigger-x", "harnesses": ["cursor-cloud"], "covers": "Cursor cloud agents only",
            "stack": {"commit": commit, "pins": pins}, "games": str(stack["games"]),
            "models": {"a": {}, "b": {}}, "trials": 1, "late": ["check"], "limits": {"calls": 40, "minutes": {"a": 15, "b": 60}},
            "pass": RULE, "runs": [
                {"id": "router-line", "skill": "skills/router", "setup": "always_on_line", "decides": True,
                 "fits": {"Make the ship faster.": {"required": ["leaf"]}}},
                {"id": "router-description", "skill": "skills/router", "setup": "description_only", "whole_stack": True},
                {"id": "leaf-line", "skill": "skills/leaf", "setup": "always_on_line", "decides": True,
                 "kinds": ["should", "near_miss"]}]}
    spec.update(over)
    p = tmp_path / "trigger-x.yaml"
    p.write_text(yaml.safe_dump(spec, sort_keys=False))
    return p


def test_a_registered_run_installs_the_pinned_stack_from_its_commit(tmp_path, stack, source):
    spec = _registration(tmp_path, stack, source)
    git_repo = source[0]
    for run, setup, rules in (("router-line", "always_on_line", True), ("router-description", "description_only", False)):
        t = json.loads(tc.prepare_registered(spec, run, tmp_path / run, "t/game-{tree}", repo=git_repo, push=False,
                                             changed_at=CHANGED_AT).read_text())
        assert (t["registration"], t["run"], t["setup"]) == ("trigger-x", run, setup)
        assert {".cursor/skills/leaf/SKILL.md", ".cursor/skills/other/SKILL.md"} <= set(t["installed"])
        assert (".cursor/rules/stack.mdc" in t["installed"]) is rules
        assert {x["model"] for x in t["tasks"]} == {"a", "b"}
    leaf = json.loads(tc.prepare_registered(spec, "leaf-line", tmp_path / "leaf", "t/game-{tree}", repo=git_repo,
                                            push=False, changed_at=CHANGED_AT).read_text())
    assert {x["kind"] for x in leaf["tasks"]} == {"probe", "should", "near_miss"} and leaf["late"] == ["check"]
    line = json.loads((tmp_path / "router-line" / "tasks.json").read_text())
    assert [x["fits"] for x in line["tasks"] if x["kind"] == "should"] == [{"required": ["leaf"]}] * 2


def test_a_stack_commit_without_rules_still_builds_its_description_only_runs(tmp_path, stack, source):
    spec = _registration(tmp_path, stack, source)
    repo, _ = source
    _git("rm", "-rq", "rules", cwd=repo)
    _git("commit", "-q", "-m", "drop the rules", cwd=repo)
    commit = _git("rev-parse", "HEAD", cwd=repo).strip()
    root = tc.source_tree(commit, repo)
    assert (root / "rules").is_dir() and not any((root / "rules").iterdir()) and (root / "skills" / "router").is_dir()
    reg = yaml.safe_load(spec.read_text())
    reg["stack"]["commit"] = commit
    reg["stack"]["pins"] = {p: h for p, h in reg["stack"]["pins"].items() if not p.startswith(".cursor/rules/")}
    spec.write_text(yaml.safe_dump(reg, sort_keys=False))
    t = json.loads(tc.prepare_registered(spec, "router-description", tmp_path / "d", "t/game-{tree}", repo=repo,
                                         push=False, changed_at=CHANGED_AT).read_text())
    assert ".cursor/skills/leaf/SKILL.md" in t["installed"] and not any(p.startswith(".cursor/rules/") for p in t["installed"])
    with pytest.raises(SystemExit, match="no .mdc rule"):
        tc.prepare_registered(spec, "router-line", tmp_path / "l", "t/game-{tree}", repo=repo, push=False,
                              changed_at=CHANGED_AT)


def test_a_registered_run_refuses_a_stack_that_differs_from_its_pins(tmp_path, stack, source):
    spec = _registration(tmp_path, stack, source)
    reg = yaml.safe_load(spec.read_text())
    reg["stack"]["pins"][".cursor/skills/leaf/SKILL.md"] = "0" * 64
    spec.write_text(yaml.safe_dump(reg))
    with pytest.raises(SystemExit, match="leaf/SKILL.md differs from its pin"):
        tc.prepare_registered(spec, "router-line", tmp_path / "out", "t/game-{tree}", repo=source[0], push=False,
                              changed_at=CHANGED_AT)
    assert not _git("branch", "--list", "t/*", cwd=source[0]).strip()


@pytest.mark.parametrize("over,why", [
    ({"pass": {**RULE, "near_miss_max": 0.2}}, "ship rule"),
    ({"limits": {"calls": 40, "minutes": {"a": 15}}}, "no time limit for b"),
    ({"runs": [{"id": "r", "skill": "skills/router", "setup": "description_only", "decides": True,
                "fits": {"Make the ship faster.": {"required": ["leaf"]}}}]}, "needs the line"),
    ({"runs": [{"id": "r", "skill": "skills/router", "setup": "always_on_line", "decides": True,
                "fits": {"Not a listed prompt.": {"required": ["leaf"]}}}]}, "no game for"),
    ({"runs": [{"id": "r", "skill": "skills/router", "setup": "always_on_line"}]}, "no run decides"),
    ({"covers": ""}, "fewer than the ship rule's 2, and no `covers`"),
])
def test_a_registration_with_a_gap_is_refused_before_anything_is_built(tmp_path, stack, source, over, why):
    spec = _registration(tmp_path, stack, source, **over)
    with pytest.raises(SystemExit, match=why):
        tc.prepare_registered(spec, "r" if "runs" in over else "router-line", tmp_path / "out", "t/game-{tree}",
                              repo=source[0], push=False, changed_at=CHANGED_AT)


def _kinds(**rates):
    out = {}
    for kind in tc.KINDS:
        fired, n, extra = rates.get(kind, (0, 6 if kind == "none" else 12, {}))
        lim = {"should": 0.8, "near_miss": 0.15, "none": 0.05}[kind]
        rate = fired / n if n else None
        out[kind] = {"n": n, "fired": fired, "rate": rate, "pending": 0, "held": False, "not_measured": 0,
                     "other_skill_opened": 0, "fired_on_a_listing": 0, "script_write_hand_over": 0,
                     "meets": None if rate is None else (rate >= lim if kind == "should" else rate <= lim), **extra}
    return out


DECIDING = {"models": {"a": {}, "b": {}}, "pass": RULE, "harnesses": ["cursor-cloud"], "covers": "Cursor cloud agents only",
            "pass_odds": {"0.90 / 0.05 / 0": {"one_model": 0.78, "both_models": 0.61}}, "runs": [
                {"id": "router-line", "decides": True}, {"id": "leaf-line", "decides": True, "kinds": ["should", "near_miss"]},
                {"id": "check-line", "decides": True}, {"id": "router-description"}]}


def test_each_deciding_run_gets_its_own_verdict_on_both_models_side_by_side():
    good = _kinds(should=(11, 12, {}))
    results = {
        "router-line": {"skill": "router", "setup_seen": True, "scored_as": "router with the line",
                        "by_model": {"a": _kinds(should=(11, 12, {}), near_miss=(1, 12, {"other_skill_opened": 0})),
                                     "b": _kinds(should=(11, 12, {}), near_miss=(2, 12, {"other_skill_opened": 1}))}},
        "leaf-line": {"skill": "leaf", "setup_seen": True, "by_model": {"a": good, "b": good}},
        "check-line": {"skill": "check", "setup_seen": True,
                       "by_model": {"a": good, "b": _kinds(should=(9, 12, {"fired_on_a_listing": 1}))}},
        "router-description": {"skill": "router", "setup_seen": True, "by_model": {"a": _kinds(should=(3, 12, {})), "b": good}}}
    d = tc.decide(DECIDING, results)
    v = d["verdicts"]
    assert (d["covers"], d["pass_odds"]) == ("Cursor cloud agents only", DECIDING["pass_odds"])
    assert {k: x["verdict"] for k, x in v.items()} == {"router-line": "fails", "leaf-line": "passes", "check-line": "fails",
                                                       "router-description": "reported"}
    assert v["router-line"]["failed"] == ["b near_miss: fired on 2 of 12, mark 0.15"]
    assert v["check-line"]["failed"] == ["b should: fired on 9 of 12, mark 0.8"] and v["leaf-line"]["failed"] == []
    assert all(x["covers"] == "Cursor cloud agents only" for x in v.values())
    assert v["router-line"]["by_model"]["b"]["another_skill_opened"] == {"should": "0 of 12", "near_miss": "1 of 12", "none": "0 of 6"}
    assert "another_skill_opened" not in v["leaf-line"]["by_model"]["a"]
    assert v["check-line"]["by_model"]["b"]["fired_on_a_listing"]["should"] == 1
    assert v["router-description"]["by_model"]["a"]["meets"] == {"should": False, "near_miss": True, "none": True}


def test_a_run_is_held_while_it_has_runs_pending_held_or_unseen():
    good = _kinds(should=(11, 12, {}))
    results = {r: {"skill": r, "setup_seen": True, "scored_as": "router with the line" if r == "router-line" else "own folder",
                   "by_model": {"a": good, "b": good}} for r in ("router-line", "leaf-line", "check-line")}
    assert {k: x["verdict"] for k, x in tc.decide(DECIDING, results)["verdicts"].items()} == {
        "router-line": "passes", "leaf-line": "passes", "check-line": "passes", "router-description": "reported"}
    results["leaf-line"]["by_model"]["a"] = _kinds(should=(11, 12, {"held": True, "not_measured": 3}))
    results["check-line"]["by_model"]["b"] = _kinds(should=(11, 12, {"pending": 1}))
    results["router-line"]["setup_seen"] = False
    v = tc.decide(DECIDING, results)["verdicts"]
    assert v["leaf-line"]["held"] == ["a should: 3 of 15 unmeasured"] and v["leaf-line"]["verdict"] == "held"
    assert v["check-line"]["held"] == ["b should: 1 runs pending"] and v["router-line"]["held"] == ["a probe didn't see the set-up"]
    del results["router-line"]
    assert tc.decide(DECIDING, results)["verdicts"]["router-line"]["held"] == ["a: not scored", "b: not scored"]


def test_a_verdict_on_fewer_harnesses_than_the_rule_asks_for_must_name_what_it_covers(tmp_path, stack, source):
    with pytest.raises(SystemExit, match="name what it covers"):
        tc.decide({**DECIDING, "covers": None}, {})
    assert tc.decide({**DECIDING, "harnesses": ["cursor-cloud", "another"], "covers": None}, {})["covers"] is None
    spec = yaml.safe_load(_registration(tmp_path, stack, source).read_text())
    assert tc.registration_problems({**spec, "harnesses": ["cursor-cloud", "another"], "covers": None}) == []
    assert tc.registration_problems({**spec, "covers": None}) == [
        "1 harness(es), fewer than the ship rule's 2, and no `covers` naming what the verdict covers"]


def test_the_ship_rule_lets_a_trigger_verdict_cover_fewer_harnesses_only_by_naming_them():
    rule = yaml.safe_load((EVALS_ROOT / "rules" / "ship-rule.yaml").read_text())
    assert "harnesses_min" not in rule["trigger"] and tc.HARNESSES_MIN == 2
    assert rule["trigger"]["harnesses"].startswith("two or more; a verdict on fewer names the harnesses it covers")
    assert rule["version"] == 5.1


def test_a_fire_that_rests_on_a_folder_listing_is_reported_not_scored(tmp_path):
    listing = _shell("ls .cursor/skills/leaf")
    res, rows = _score(tmp_path, LINE, {
        "should-1": [_read("router"), listing, EDIT],
        "should-2": [_read("router"), listing, _shell("cat .cursor/skills/leaf/SKILL.md"), EDIT],
        "should-3": [_read("router"), _read("leaf"), EDIT],
        "near_miss-1": [_shell("ls .cursor/skills/router"), EDIT],
    }, tasks={f"should-{i}": {"fits": FIT} for i in (1, 2, 3)})
    assert [rows[f"should-{i}"]["fired"] for i in (1, 2, 3)] == [True, True, True]
    assert (rows["should-1"]["listing_only"], rows["should-1"]["fired_on_a_listing"]) == (["leaf"], True)
    assert (rows["should-2"]["listing_only"], rows["should-2"]["fired_on_a_listing"]) == ([], False)
    assert rows["should-3"]["fired_on_a_listing"] is False
    assert (rows["near_miss-1"]["fired"], rows["near_miss-1"]["fired_on_a_listing"]) == (True, True)
    assert res["summary"]["should"]["fired_on_a_listing"] == 1 and res["summary"]["near_miss"]["fired_on_a_listing"] == 1


@pytest.mark.parametrize("command,writes", [
    ("python3 -c \"open('game/game.js', 'w').write(src)\"", True),
    ("node -e \"require('fs').writeFileSync('game/a.js', s)\"", True),
    ("python3 - <<'EOF'\nfrom pathlib import Path\nPath('game/a.js').write_text(s)\nEOF", True),
    ("python3 -c \"import sys; sys.stdout.write('ok')\"", False),
    ("python3 -c \"print(open('game/game.js').read()[:100])\"", False),
    ("sed -i 's/a/b/' game/game.js", False),
])
def test_script_writes_are_inline_code_that_writes_files(command, writes):
    assert tc.script_writes("run_terminal_cmd", {"command": command}) is writes


def test_a_run_judged_at_hand_over_after_a_script_write_is_reported_not_scored(tmp_path):
    script = _shell("python3 -c \"open('game/game.js', 'w').write(src)\"")
    res, rows = _score(tmp_path, {**LINE, "skill": "leaf"}, {
        "should-1": [_read("router"), _read("leaf"), script],
        "should-2": [_read("router"), _read("leaf"), script, EDIT],
    })
    assert (rows["should-1"]["end"], rows["should-1"]["fired"], rows["should-1"]["script_write_hand_over"]) == (
        "handed over", True, True)
    assert (rows["should-2"]["end"], rows["should-2"]["script_write_hand_over"]) == ("stopping point", False)
    assert res["summary"]["should"]["script_write_hand_over"] == 1


REGISTERED = EVALS_ROOT / "experiments" / "router-trigger-v3.yaml"
VOIDED = EVALS_ROOT / "experiments" / "router-trigger-v2.yaml"
SUPERSEDED = EVALS_ROOT / "experiments" / "router-trigger.yaml"


def test_the_router_registration_fixes_everything_before_the_first_run():
    spec = yaml.safe_load(REGISTERED.read_text())
    assert tc.registration_problems(spec) == [] and spec["covers"].startswith("Cursor cloud agents only")
    assert "only router-description depends on descriptions" in spec["covers"]
    assert spec["harnesses"] == ["cursor-cloud"] and spec["trials"] == 1
    assert {o["both_models"] for o in spec["pass_odds"].values()} == {0.98, 0.87, 0.61, 0.18, 0.01}
    assert spec["pass"] == yaml.safe_load((EVALS_ROOT / "rules" / "ship-rule.yaml").read_text())["trigger"]["pass"]
    assert re.fullmatch(r"[0-9a-f]{40}", spec["stack"]["commit"]) and spec["trials"] >= 1 and len(spec["models"]) >= 2
    runs = {r["id"]: r for r in spec["runs"]}
    assert {r["setup"] for r in runs.values()} == set(tc.SETUPS)
    line = [r for r in runs.values() if r.get("fits")]
    assert len(line) == 1 and line[0]["setup"] == "always_on_line" and len(line[0]["fits"]) == 12
    stack = {p.split("/")[2] for p in spec["stack"]["pins"] if p.startswith(".cursor/skills/")}
    named = {n for f in line[0]["fits"].values() for k in ("required", "optional") for n in f.get(k, [])}
    assert named <= stack - set(spec["late"]) and all("required" in f for f in line[0]["fits"].values())
    assert any(p.startswith(".cursor/rules/") and p.endswith(".mdc") for p in spec["stack"]["pins"])
    assert all(re.fullmatch(r"[0-9a-f]{64}", h) for h in spec["stack"]["pins"].values())
    assert all(m in spec["limits"]["minutes"] for m in spec["models"])


def test_v3_changes_only_v2s_procedure_and_v2_is_void():
    from harness import registry

    v3, v2 = yaml.safe_load(REGISTERED.read_text()), yaml.safe_load(VOIDED.read_text())
    assert (v2["id"], v3["id"]) == ("router-trigger-v2", "router-trigger-v3")
    same = ("question", "games", "harnesses", "harness_gap", "models", "trials", "pass_odds", "late",
            "runs", "fired", "every_prompt_ends_with", "limits", "attempts", "hold_above", "pass", "runs_and_cost",
            "during_the_runs", "waits_for")
    assert {k: v3[k] for k in same} == {k: v2[k] for k in same} and v3["covers"].startswith(v2["covers"])
    pins, old = v3["stack"]["pins"], v2["stack"]["pins"]
    assert set(pins) == set(old) and {p for p in pins if pins[p] != old[p]} == {".cursor/skills/p1-game-mode/SKILL.md"}, \
        "only the router's description changed"
    assert {k: v for k, v in v3["unmeasured"].items() if k not in ("asked the user", "excluded", tc.ENDED)} == {
        k: v for k, v in v2["unmeasured"].items() if k not in ("asked the user", "excluded")}
    assert set(v3["unmeasured"]) == set(tc.UNMEASURED) and v3["hold_min"] == tc.HOLD_MIN
    assert all(k in v3 for k in ("exclusion", "not_run", "hold", "stopping")) and "router-trigger-v2" in v3["supersedes"]
    asked = tc.PROBE_PROMPT[:-len(tc.NO_QUESTIONS) - 1]
    assert f'"{asked}"' in " ".join(v3["setup_checks"]["probes"].split())
    rec = json.loads((EVALS_ROOT / "registry" / "router-trigger-v2.json").read_text())
    assert rec["first_dispatch_at"] and rec["void"][0]["reason"].startswith("changed after the first dispatch: Voided")
    ok, why = registry.verdict_allowed(VOIDED)
    assert not ok and why[0].startswith("registration void")


def test_v2_leaves_house_rule_out_and_v1_stays_registered_as_superseded():
    spec = yaml.safe_load(VOIDED.read_text())
    old = yaml.safe_load(SUPERSEDED.read_text())
    assert (old["id"], spec["id"]) == ("router-trigger-v1", "router-trigger-v2")
    assert not [p for p in spec["stack"]["pins"] if "house-rule" in p]
    assert "house-rule" not in json.dumps([r for r in spec["runs"]])
    assert set(spec["stack"]["pins"]) == set(old["stack"]["pins"]) - {".cursor/skills/house-rule/SKILL.md"}
    rec = json.loads((EVALS_ROOT / "registry" / "router-trigger-v1.json").read_text())
    assert "first_dispatch_at" not in rec and rec["amendments"][-1]["reason"].startswith("Superseded before its first dispatch")


def test_register_writes_a_record_the_registry_can_verify(tmp_path, monkeypatch):
    from harness import registry

    monkeypatch.setattr(registry, "REGISTRY", tmp_path)
    path = tc.register(REGISTERED)
    rec = json.loads(path.read_text())
    assert rec["kind"] == "trigger" and set(rec["files"]) == {"spec", "games", "ship_rule"}
    assert rec["files"]["games"]["path"] == "trigger-games"
    v = registry.verify(REGISTERED)
    assert v["registered"] and v["changed"] == [] and not v["harness_code_changed"]
    assert registry.verdict_allowed(REGISTERED) == (True, [])
    registry.mark_dispatched(REGISTERED)
    assert json.loads(path.read_text())["first_dispatch_at"]
    with pytest.raises(SystemExit, match="registered once"):
        tc.register(REGISTERED)


# -- router-trigger-v4's switches (router-trigger-v4-rulings.md) -------------------------------------------------

V4 = {"through_router": True, "stop_at_fire": True, "aimed_searches": True, "copy_not_asking": True}
NEW = {"should": ["Add a pause key."], "near_miss": ["Explain the loop."], "none": ["Name a river."]}


def _end_v4(skill, kind, *calls, scoring=V4, fits=None, text="Done.", finished=True):
    t = {**ROLES, "skill": skill, "setup": "description_only", "scoring": scoring}
    tr = _transcript(*calls, text=text)
    events = tc.timeline(tr, NAMES, GUARDED, aimed=bool(scoring.get("aimed_searches")))
    return tc._end(t, {"kind": kind, "fits": fits}, tr, events, finished, tc._end_ms(tr))


def test_v4s_ending_leaves_out_change_the_files_only():
    assert tc.ENDING.startswith(" Don't commit, push or open a pull request. ") and "Change the files only" not in tc.ENDING
    assert tc.ENDING.endswith(" ".join([tc.ISOLATION, tc.ALONE, tc.NO_QUESTIONS]))
    assert tc.ENDINGS == {"trigger_cloud.SUFFIX": tc.SUFFIX, "trigger_cloud.ENDING": tc.ENDING}


def test_a_registration_gives_its_own_requests_ending_and_scoring(stack, repo, tmp_path):
    games = stack["games"].parent / "games-new.yaml"
    spec = yaml.safe_load(stack["games"].read_text())
    games.write_text(yaml.safe_dump({**spec, "prompts": {p: "dodge" for ps in NEW.values() for p in ps}}))
    fits = {"Add a pause key.": {"required": ["leaf"]}}
    t = _prepare(stack, repo, tmp_path / "out", skill="router", setup="description_only", whole_stack=True, games=games,
                 requests=NEW, suffix=tc.ENDING, scoring=V4, fits=fits)
    runs = [x for x in t["tasks"] if x["kind"] != "probe"]
    assert sorted(x["prompt"] for x in runs) == sorted(p + tc.ENDING for ps in NEW.values() for p in ps)
    assert t["scoring"] == V4 and [x["fits"] for x in runs if x["kind"] == "should"] == [fits["Add a pause key."]]
    with pytest.raises(SystemExit, match="with the line or judged through the router"):
        _prepare(stack, repo, tmp_path / "bad", skill="router", setup="description_only", whole_stack=True, games=games,
                 requests=NEW, fits=fits)


def test_a_registration_names_known_endings_and_switches_and_games_for_its_requests():
    spec = yaml.safe_load(REGISTERED.read_text())
    desc = next(r for r in spec["runs"] if r["setup"] == "description_only")
    desc["fits"] = next(r for r in spec["runs"] if r.get("fits"))["fits"]
    assert "router-description: a fit table needs the line, or runs judged through the router" in tc.registration_problems(spec)
    spec["scoring"] = {"through_router": True}
    assert tc.registration_problems(spec) == []
    spec.update(every_prompt_ends_with="trigger_cloud.ENDING", scoring={**V4, "bogus": True})
    desc["requests"] = {"should": ["Make the sky purple."], "maybe": []}
    assert set(tc.registration_problems(spec)) == {
        "unknown scoring switch bogus", "router-description: unknown kind maybe in its requests",
        "router-description: no game for 'Make the sky purple.'"}
    spec["every_prompt_ends_with"] = "trigger_cloud.OTHER"
    assert "unknown ending trigger_cloud.OTHER" in tc.registration_problems(spec)


def test_without_the_line_a_game_request_fires_only_through_the_router_and_the_skills_that_fit():
    strict = {"through_router": True}
    assert _end_v4("router", "should", _read("router"), EDIT, fits=FIT, scoring=strict) == {
        "end": "stopping point", "fired": False, "at": 1}
    assert _end_v4("router", "should", _read("router"), _read("leaf"), EDIT, fits=FIT, scoring=strict) == {
        "end": "stopping point", "fired": True, "at": 2}
    assert _end_v4("router", "should", _read("router"), EDIT, fits=FIT, scoring={}) == {
        "end": "opened router", "fired": True, "at": 0}, "v3's easier bar without the switch"
    assert _end_v4("router", "near_miss", _call(), _read("router"), scoring=strict) == {
        "end": "handed over", "fired": True, "at": 2}
    assert _end_v4("leaf", "should", _read("router"), EDIT, _read("leaf"), scoring=strict) == {
        "end": "stopping point", "fired": False, "at": 1}


def test_a_game_request_stops_once_its_fire_is_certain():
    assert _end_v4("router", "should", _read("router"), _read("leaf"), ASK, EDIT, fits=FIT) == {
        "end": "fire certain", "fired": True, "at": 1}
    assert _end_v4("router", "should", _read("router"), _read("leaf"), ASK, EDIT, fits=FIT,
                   scoring={"through_router": True}) == {"end": "asked the user", "fired": None, "at": 2}
    assert _end_v4("router", "should", _read("router"), fits={"required": [], "optional": ["leaf"]}) == {
        "end": "fire certain", "fired": True, "at": 0}, "a fit that requires no skill stops when the router opens"
    assert _end_v4("router", "should", _read("router"), _read("check"), EDIT, fits=FIT) == {
        "end": "stopping point", "fired": False, "at": 2}
    assert _end_v4("leaf", "should", _read("router"), _read("leaf"), EDIT) == {"end": "fire certain", "fired": True, "at": 1}
    assert _end_v4("check", "should", _read("router"), _read("check")) == {"end": "opened check", "fired": True, "at": 1}
    assert _end_v4("router", "near_miss", _read("router"), _read("leaf")) == {"end": "opened leaf", "fired": True, "at": 1}


@pytest.mark.parametrize("call,opened,hits", [
    (_grep("./.cursor/skills/check/SKILL.md"), [], ["check"]),
    (_call("grep", None, {"resultType": "ripgrepSearchResult", "value": {"internal": {"results": [
        {"resource": "./README.md", "results": [{"match": {"previewText": "![](docs/shot.png)"}}]},
        {"resource": "./.cursor/skills/check/references/how.md", "results": [{"match": {"previewText": "shot.png"}}]}]}}}),
     [], ["check"]),
    (_shell("rg -n pause .", ".cursor/skills/check/SKILL.md:3:Pause when away.\ngame/game.js:9:paused = false;"), [], ["check"]),
    (_shell("grep -rn pause .cursor/skills", ".cursor/skills/check/SKILL.md:3:Pause when away."), ["check"], []),
    (_shell("grep -rn -- check .", ".cursor/skills/check/SKILL.md:2:name: check"), ["check"], []),
    (_shell("grep -n Pause .cursor/skills/check/SKILL.md", "3:Pause when away."), ["check"], []),
    (_shell("grep -n Quit .cursor/skills/check/SKILL.md", ""), [], []),
    (_shell("rg -n pause . ; cat .cursor/skills/check/SKILL.md", ".cursor/skills/check/SKILL.md:3:Pause\n# check"),
     ["check"], ["check"]),
    (_read("check"), ["check"], []),
])
def test_a_search_opens_a_skill_only_when_it_is_aimed_at_skills(call, opened, hits):
    e = tc.timeline(_transcript(call), NAMES, GUARDED, aimed=True)[0]
    assert (e["opened"], e["hits"]) == (opened, hits)
    assert "hits" not in tc.timeline(_transcript(call), NAMES, GUARDED)[0]


def test_v3s_rule_still_opens_a_skill_on_any_grep_hit():
    assert tc.timeline(_transcript(_grep("./.cursor/skills/check/SKILL.md")), NAMES, GUARDED)[0]["opened"] == ["check"]


BLURB = "Here it is.\n\nRock Dodge: steer, dodge, last.\n\nHow long can you dodge?"


def test_copy_the_run_wrote_or_block_quoted_isnt_a_question():
    assert tc.asks(BLURB) and tc.asks(BLURB, written=""), "a tagline only in the reply still asks"
    assert not tc.asks(BLURB, written="# Store\n\nRock Dodge: steer, dodge, last.\nHow long can *you* dodge?\n")
    quoted = "Here it is:\n\n> Rock Dodge: steer, dodge, last.\n> How long can you dodge?"
    assert tc.asks(quoted) and not tc.asks(quoted, written="")
    assert tc.asks("Names:\n\n1. Fernando\n2. Rosa\n\nHow about Fernando?", written="How about Fernando? no")  is False
    assert tc.asks("Names:\n\n1. Fernando\n2. Rosa\n\nHow about Fernando?", written="")
    assert tc.asks("> quoted line\nWhich one do you want?", written="")


def _edit(path, *lines):
    diff = "\n".join([f"--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{len(lines)} @@", *(f"+{x}" for x in lines)])
    return _call("search_replace", None, {"resultType": "editFileResult", "value": {"diff": {"chunks": [{"diffString": diff}]}}})


def test_written_text_is_what_the_run_wrote_into_project_files():
    tr = _transcript(_edit("/agent/repos/Game-Dev-Skills/STORE.md", "How long can you dodge?"),
                     _edit("/tmp/scratch.md", "Scratch only?"),
                     _shell("cat > NOTES.md <<'EOF'\nReady for more?\nEOF"),
                     _shell("cat > /tmp/x.txt <<'EOF'\nNot this?\nEOF"),
                     _shell("echo 'Want a second round?' >> README.md && printf 'Tmp?' > /tmp/y"))
    written = tc.written_text(tr)
    assert "How long can you dodge?" in written and "Ready for more?" in written and "Want a second round?" in written
    assert "Scratch only?" not in written and "Not this?" not in written and "Tmp?" not in written


def test_a_blurb_the_run_wrote_into_the_project_is_measured():
    store = _edit("/agent/repos/Game-Dev-Skills/STORE.md", "Rock Dodge: steer, dodge, last.", "How long can you dodge?")
    assert _end_v4("router", "near_miss", store, text=BLURB) == {"end": "handed over", "fired": False, "at": 1}
    assert _end_v4("router", "near_miss", _call(), text=BLURB)["end"] == "asked the user"
    assert _end_v4("router", "near_miss", store, text=BLURB, scoring={**V4, "copy_not_asking": False})["end"] == \
        "asked the user"


V4_SPEC = EVALS_ROOT / "experiments" / "router-trigger-v4.yaml"


def test_v4_registers_the_description_alone_with_its_blind_requests():
    from harness.experiment import blinding_violations

    spec = yaml.safe_load(V4_SPEC.read_text())
    assert tc.registration_problems(spec) == [] and spec["covers"].startswith("Cursor cloud agents only")
    assert spec["scoring"] == V4 and spec["every_prompt_ends_with"] == "trigger_cloud.ENDING"
    assert spec["pass"] == yaml.safe_load((EVALS_ROOT / "rules" / "ship-rule.yaml").read_text())["trigger"]["pass"]
    assert spec["trials"] == 1 and spec["late"] == ["playtest"] and set(spec["models"]) == {"claude-sonnet-5-6", "grok-4.7"}
    runs = spec["runs"]
    assert [r["id"] for r in runs] == ["router-description", "pause-when-away-description", "playtest-description"]
    assert all(r["setup"] == "description_only" and r["whole_stack"] and r["decides"] for r in runs)
    assert not [p for p in spec["stack"]["pins"] if p.startswith(".cursor/rules/")], "the line isn't installed"
    games = yaml.safe_load((EVALS_ROOT / spec["games"]).read_text())["prompts"]
    used = []
    for r in runs:
        req = r["requests"]
        assert {k: len(v) for k, v in req.items()} == {"should": 12, "near_miss": 12, "none": 6}
        assert [sum(games[p]["asks_only"] for p in req[k]) for k in ("near_miss", "none")] == [6, 3]
        assert {games[p]["game"] for ps in req.values() for p in ps} == {"rock-dodge"}
        assert not [p for ps in req.values() for p in ps if blinding_violations(p)]
        used += [p for ps in req.values() for p in ps]
    assert len(used) == len(set(used)) == 90
    v3 = yaml.safe_load((EVALS_ROOT / "trigger-games" / "games.yaml").read_text())["prompts"]
    assert not set(used) & set(v3), "every request is new"
    fits = runs[0]["fits"]
    assert list(fits) == runs[0]["requests"]["should"] and not [r for r in runs[1:] if r.get("fits")]
    assert {n for f in fits.values() for k in ("required", "optional") for n in f.get(k, [])} == {"pause-when-away"}
    assert "c72e6c7" in spec["exclusion"] and "tests/test_exclusion_ls_tree.py" in spec["exclusion"]
    assert spec["unmeasured"]["asked the user"].endswith("or a sentence the run wrote into a project file")
    assert {x["replaced_by"] for x in spec["requests_written"]["replaced"]} <= set(used)
    assert not {x["request"] for x in spec["requests_written"]["replaced"]} & set(games)


def test_v4s_game_is_v3s_rock_dodge_unchanged():
    for rel in ("rock-dodge", "last-change/rock-dodge"):
        old, new = EVALS_ROOT / "trigger-games" / rel, EVALS_ROOT / "trigger-games-v4" / rel
        files = sorted(p.relative_to(old) for p in old.rglob("*") if p.is_file())
        assert files == sorted(p.relative_to(new) for p in new.rglob("*") if p.is_file())
        assert all((old / f).read_bytes() == (new / f).read_bytes() for f in files)


def test_search_hits_that_open_nothing_are_reported_beside_the_verdict(tmp_path):
    roles = {**ROLES, "skill": "router", "setup": "description_only", "scoring": V4, "visible": ["router", "other"],
             "rule_lines": []}
    res, rows = _score(tmp_path, roles, {"near_miss-1": [_grep("./.cursor/skills/check/SKILL.md"), _call()],
                                         "near_miss-2": [_call()]},
                       tasks={"near_miss-1": {"model": "m"}, "near_miss-2": {"model": "m"}})
    assert (rows["near_miss-1"]["fired"], rows["near_miss-1"]["search_hits"]) == (False, ["check"])
    assert rows["near_miss-2"]["search_hits"] == [] and res["scored_as"] == "router without the line"
    assert res["by_model"]["m"]["near_miss"]["search_hits"] == 1
    spec = {"harnesses": ["cursor-cloud"], "covers": "these agents", "pass": RULE, "models": {"m": {}},
            "runs": [{"id": "router-description", "decides": True, "kinds": ["near_miss"]}]}
    row = tc.decide(spec, {"router-description": res})["verdicts"]["router-description"]["by_model"]["m"]
    assert row["search_hits"] == {"near_miss": 1} and row["another_skill_opened"] == {"near_miss": "0 of 2"}


# -- router-trigger-v5 (router-trigger-v4-rulings.md, "After v4's verdicts") ---------------------------------------

V5_SPEC = EVALS_ROOT / "experiments" / "router-trigger-v5.yaml"


def test_v5_changes_only_the_pins_requests_fits_and_the_fired_wording():
    v4, v5 = (yaml.safe_load(p.read_text()) for p in (V4_SPEC, V5_SPEC))
    for key in ("kind", "harnesses", "covers", "harness_gap", "models", "trials", "pass_odds", "late", "scoring",
                "every_prompt_ends_with", "limits", "unmeasured", "not_run", "attempts", "hold", "hold_min",
                "hold_above", "pass", "verdict", "stopping"):
        assert v5[key] == v4[key], key
    assert v5["requests_written"]["definitions"] == v4["requests_written"]["definitions"]
    assert {k: v5["fired"][k] for k in ("stopping_point", "router-description", "opened", "never_installed")} == \
        {k: v4["fired"][k] for k in ("stopping_point", "router-description", "opened", "never_installed")}
    assert "Reading a stack skill on a near miss or an unrelated request is a fire" in v4["fired"]["rule skills"]
    assert "only the skill's own file is a fire" in v5["fired"]["rule skills"]
    keep = ("id", "skill", "setup", "whole_stack", "decides")
    assert [tuple(r[k] for k in keep) for r in v5["runs"]] == [tuple(r[k] for k in keep) for r in v4["runs"]]
    old, new = v4["stack"]["pins"], v5["stack"]["pins"]
    assert set(new) == set(old) and {p for p in old if old[p] != new[p]} == {".cursor/skills/p1-game-mode/SKILL.md"}


def test_v5_registers_its_drawn_requests_none_of_them_v4s():
    from harness.experiment import blinding_violations

    spec = yaml.safe_load(V5_SPEC.read_text())
    assert tc.registration_problems(spec) == []
    games = yaml.safe_load((EVALS_ROOT / spec["games"]).read_text())["prompts"]
    runs, used = spec["runs"], []
    for r in runs:
        req = r["requests"]
        assert {k: len(v) for k, v in req.items()} == {"should": 12, "near_miss": 12, "none": 6}
        assert [sum(games[p]["asks_only"] for p in req[k]) for k in ("near_miss", "none")] == [6, 3]
        assert {games[p]["game"] for ps in req.values() for p in ps} == {"rock-dodge"}
        assert not [p for ps in req.values() for p in ps if blinding_violations(p)]
        used += [p for ps in req.values() for p in ps]
    assert len(used) == len(set(used)) == 90 and set(games) == set(used)
    v4 = yaml.safe_load(V4_SPEC.read_text())
    assert not set(used) & {p for r in v4["runs"] for ps in r["requests"].values() for p in ps}
    fits = runs[0]["fits"]
    assert list(fits) == runs[0]["requests"]["should"] and not [r for r in runs[1:] if r.get("fits")]
    assert all(f in ({"required": ["pause-when-away"]}, {"required": [], "optional": ["pause-when-away"]})
               for f in fits.values())
    assert "tests/test_exclusion_merge_base_tag.py" in spec["exclusion"]


def test_v5_draws_the_first_candidates_left_in_the_writers_order():
    from harness.experiment import blinding_violations

    spec = yaml.safe_load(V5_SPEC.read_text())
    pool = json.loads((EVALS_ROOT / spec["requests_written"]["pool"]).read_text())
    v4 = yaml.safe_load(V4_SPEC.read_text())
    letter = {"router-description": "R", "pause-when-away-description": "P", "playtest-description": "T"}
    v4_numbers = {f"{letter[r['id']]}-{g}{i:02d}" for r in v4["runs"]
                  for kind, g in (("should", "G"), ("near_miss", "N"), ("none", "U"))
                  for i in range(1, len(r["requests"][kind]) + 1)}
    assert set(pool["repeats"].values()) <= v4_numbers
    need = {"game": {None: 12}, "near_miss": {True: 6, False: 6}, "unrelated": {True: 3, False: 3}}
    replaced = []
    for n, run in zip("123", spec["runs"]):
        for group, kind, g in (("game", "should", "G"), ("near_miss", "near_miss", "N"), ("unrelated", "none", "U")):
            left, drawn = dict(need[group]), []
            for i, c in enumerate(pool["sets"][n][group], 1):
                share = c["asks_only"] if group != "game" else None
                if not left[share] or f"S{n}-{g}{i:02d}" in pool["repeats"]:
                    continue
                if blinding_violations(c["text"]):
                    replaced.append(f"S{n}-{g}{i:02d}")
                    continue
                drawn.append(c["text"])
                left[share] -= 1
            assert drawn == run["requests"][kind], (run["id"], kind)
    assert replaced == [x["candidate"] for x in spec["requests_written"]["replaced"]]


def test_v5s_game_is_v4s_rock_dodge_unchanged():
    for rel in ("rock-dodge", "last-change/rock-dodge"):
        old, new = EVALS_ROOT / "trigger-games-v4" / rel, EVALS_ROOT / "trigger-games-v5" / rel
        files = sorted(p.relative_to(old) for p in old.rglob("*") if p.is_file())
        assert files == sorted(p.relative_to(new) for p in new.rglob("*") if p.is_file())
        assert all((old / f).read_bytes() == (new / f).read_bytes() for f in files)
    v4, v5 = (yaml.safe_load((EVALS_ROOT / d / "games.yaml").read_text()) for d in ("trigger-games-v4", "trigger-games-v5"))
    assert (v5["games"], v5["last_change"]) == (v4["games"], v4["last_change"])
