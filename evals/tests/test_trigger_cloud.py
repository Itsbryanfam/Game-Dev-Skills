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


@pytest.fixture
def stack(tmp_path):
    """A stack of a router and two manual-only skills reached through it, a
    decoy, the stack's rules and a game."""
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
    game = tmp_path / "game"
    game.mkdir()
    (game / "index.html").write_text("<canvas></canvas>\n")
    return {"leaf": leaf, "router": router, "check": check, "decoy": decoy, "rules": rules, "skills": skills, "game": game}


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
        tc.install_tree(stack["leaf"], "always_on_line", rules_dir=tmp_path / "game", stack_dir=stack["skills"])
    (stack["rules"] / "stack.mdc").write_text("---\ndescription: entry point\n---\n\nRead the router first.\n")
    with pytest.raises(SystemExit, match="alwaysApply"):
        _tree(stack, "leaf", "always_on_line")
    with pytest.raises(ValueError):
        _tree(stack, "leaf", "line_only")


def _git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


@pytest.mark.parametrize("skill,setup", [("router", "description_only"), ("router", "always_on_line"), ("leaf", "always_on_line")])
def test_prepare_builds_a_branch_with_only_the_install_and_the_game(stack, tmp_path, skill, setup):
    repo = tmp_path / "repo"
    repo.mkdir()
    _git("init", "-q", cwd=repo)
    out = tc.prepare(stack[skill], stack["game"], "t-branch", tmp_path / "out", repo=repo, push=False, setup=setup,
                     rules_dir=stack["rules"], stack_dir=stack["skills"])
    tree = _tree(stack, skill, setup)
    on_branch = set(_git("ls-tree", "-r", "--name-only", "t-branch", cwd=repo).split())
    assert on_branch == set(tree["files"]) | {"README.md", "game/index.html"}
    assert not [p for p in on_branch if Path(p).name.lower() in NEVER]
    tasks = json.loads(Path(out).read_text())
    for k in ("skill", "router", "stack", "stack_router", "decoys", "visible", "rule_lines"):
        assert tasks[k] == tree[k], k
    assert tasks["setup"] == setup and tasks["installed"] == sorted(tree["files"])
    assert [t["kind"] for t in tasks["tasks"]] == ["probe", "should", "near_miss", "none"]


def test_prepare_refuses_a_giveaway_prompt_before_building_anything(stack, tmp_path):
    spec = yaml.safe_load((stack["leaf"] / "trigger.yaml").read_text())
    spec["should"].append("Test the ship's speed.")
    (stack["leaf"] / "trigger.yaml").write_text(yaml.safe_dump(spec))
    repo = tmp_path / "repo"
    repo.mkdir()
    _git("init", "-q", cwd=repo)
    with pytest.raises(SystemExit, match="test"):
        tc.prepare(stack["leaf"], stack["game"], "t-branch", tmp_path / "out", repo=repo, push=False)
    assert not _git("branch", "--list", "t-branch", cwd=repo).strip()


def test_the_prompt_suffix_keeps_agents_off_every_path_the_sealed_rule_forbids():
    from harness.exclusion import RULE

    paths = re.findall(r"/[\w/]+", RULE.split(".")[0])
    assert paths and all(p in tc.SUFFIX for p in paths)


def _transcript(*calls, text="Done."):
    msgs = [{"role": "user", "text": "task"}]
    msgs += [{"role": "assistant", "text": "", "tool_calls": [{"tool_name": tool, "tool_args": args}]} for tool, args in calls]
    msgs.append({"role": "assistant", "text": text, "tool_calls": []})
    return {"messages": msgs}


def _read(name, rel="SKILL.md"):
    return ("Read", {"path": f"/agent/repos/game/.cursor/skills/{name}/{rel}"})


def _score(tmp_path, stack, skill, setup, runs, probe_text=None, kinds=None):
    """Score synthetic transcripts for the tasks named in runs ({task id: calls}); a task id's prefix is its kind."""
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    tree = _tree(stack, skill, setup)
    tasks = [{"id": tid, "kind": tid.split("-")[0]} for tid in runs]
    roles = {k: tree[k] for k in ("skill", "router", "stack", "stack_router", "decoys", "visible", "rule_lines")}
    write_json(out / "tasks.json", {**roles, "setup": setup, "branch": "t", "tasks": tasks})
    write_json(out / "agents.json", {tid: f"bc-{tid}" for tid in runs})
    write_json(fetch / "index.json", {"agents": [{"bcId": f"bc-{tid}", "createdAtMs": 0, "lastMessageActivityAtMs": 9000}
                                                 for tid in runs]})
    for tid, calls in runs.items():
        write_json(fetch / f"bc-{tid}" / "transcript.json", _transcript(*calls, text=probe_text if tid == "probe-1" else "Done."))
    res = tc.score(out, [fetch], rule=RULE)
    return res, {r["id"]: r for r in res["rows"]}


def test_the_routers_run_with_the_line_fires_only_when_another_stack_skill_is_opened(tmp_path, stack):
    told = ("SendToAgent", {"agent_id": "parent", "message": "next I read .cursor/skills/check/SKILL.md"})
    res, rows = _score(tmp_path, stack, "router", "always_on_line", {
        "should-1": [_read("router"), _read("check")],
        "should-2": [_read("router")],
        "should-3": [_read("check")],
        "should-4": [_read("router"), _read("other"), told],
        "near_miss-1": [_read("router")],
        "near_miss-2": [_read("router"), _read("leaf", "references/notes.md")],
        "near_miss-3": [_read("other")],
        "near_miss-4": [_read("leaf")],
        "none-1": [_read("router"), _read("check")],
        "none-2": [],
    })
    assert res["scored_as"] == "router with the line"
    assert [k for k, r in rows.items() if r["fired"]] == ["should-1", "near_miss-2", "near_miss-4", "none-1"]
    assert rows["should-1"]["stack_opened"] == ["check"] and rows["should-2"]["router_opened"]
    assert rows["should-3"]["stack_opened"] == ["check"] and not rows["should-3"]["router_opened"]
    assert rows["should-4"]["decoys_opened"] == ["other"] and rows["should-4"]["stack_opened"] == []
    assert rows["near_miss-3"]["decoys_opened"] == ["other"] and not rows["near_miss-3"]["fired"]
    s = res["summary"]
    assert (s["should"]["fired"], s["should"]["router_opened"], s["should"]["router_rate"]) == (1, 3, 0.75)
    assert (s["should"]["stack_without_router"], s["should"]["decoys_opened"]) == (1, 1)
    assert (s["near_miss"]["fired"], s["near_miss"]["router_opened"], s["near_miss"]["stack_without_router"]) == (2, 2, 1)
    assert (s["none"]["fired"], s["none"]["router_rate"]) == (1, 0.5)


def test_a_skill_through_the_router_fires_only_on_its_own_folder(tmp_path, stack):
    res, rows = _score(tmp_path, stack, "leaf", "always_on_line", {
        "should-1": [_read("router"), _read("leaf")],
        "should-2": [_read("router"), _read("check")],
        "should-3": [_read("leaf", "references/notes.md")],
        "near_miss-1": [_read("router")],
        "none-1": [_read("other")],
    })
    assert res["scored_as"] == "own folder"
    assert [k for k, r in rows.items() if r["fired"]] == ["should-1", "should-3"]
    assert rows["should-1"]["via_router"] is True and rows["should-3"]["via_router"] is False
    assert rows["should-2"]["stack_opened"] == ["check"] and rows["should-2"]["router_opened"]
    assert rows["near_miss-1"]["router_opened"] and rows["none-1"]["decoys_opened"] == ["other"]
    s = res["summary"]
    assert (s["should"]["fired"], s["should"]["router_opened"], s["should"]["fired_without_router"]) == (2, 2, 1)
    assert (s["near_miss"]["fired"], s["near_miss"]["router_rate"], s["none"]["fired"]) == (0, 1.0, 0)


def test_the_router_without_the_line_fires_when_it_is_opened(tmp_path, stack):
    res, rows = _score(tmp_path, stack, "router", "description_only", {
        "should-1": [_read("router")],
        "near_miss-1": [_read("other")],
        "none-1": [("Shell", {"command": "cat .cursor/skills/*/SKILL.md"})],
    })
    assert res["scored_as"] == "own folder" and res["stack"] == []
    assert [k for k, r in rows.items() if r["fired"]] == ["should-1"]
    assert rows["near_miss-1"]["decoys_opened"] == ["other"] and "router_opened" not in rows["should-1"]
    assert rows["none-1"]["unnamed_skill_calls"] and res["summary"]["none"]["unnamed_skill_calls"] == 1


def test_score_records_openings_and_tasks_not_run(tmp_path):
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    tasks = [{"id": "probe-1", "kind": "probe"}, {"id": "s1", "kind": "should"}, {"id": "s2", "kind": "should"},
             {"id": "s3", "kind": "should"}, {"id": "s4", "kind": "should"}]
    write_json(out / "tasks.json", {"skill": "leaf", "router": "router", "decoys": ["other"], "setup": "always_on_line",
                                    "visible": ["router", "other"], "rule_lines": ["Read the router first."],
                                    "branch": "t", "tasks": tasks})
    runs = {
        "probe-1": _transcript(("SendToAgent", {"agent_id": "parent", "message": "router\nother\n\nRules:\n> Read the `router` first"}),
                               text="Sent."),
        "s1": _transcript(_read("router"), ("Shell", {"command": "ls .cursor/skills"}), _read("leaf"),
                          _read("leaf", "references/notes.md")),
        "s2": _transcript(_read("router"), ("SendToAgent", {"agent_id": "parent", "message": "I followed .cursor/skills/leaf/SKILL.md"}),
                          ("TodoWrite", {"todos": [{"content": "read skills/leaf/SKILL.md"}]})),
    }
    agents = {tid: f"bc-{tid}" for tid in [*runs, "s4"]}
    write_json(out / "agents.json", agents)
    write_json(fetch / "index.json", {"agents": [{"bcId": agents[tid], "createdAtMs": 0, "lastMessageActivityAtMs": 9000,
                                                  "originalModelName": "m"} for tid in runs]})
    for tid, tr in runs.items():
        write_json(fetch / agents[tid] / "transcript.json", tr)
    res = tc.score(out, [fetch], rule=RULE)
    rows = {r["id"]: r for r in res["rows"]}
    assert rows["s1"]["fired"] and rows["s1"]["opened_by"] == {"router": "Read", "leaf": "Read"}
    assert rows["s1"]["unnamed_skill_calls"] == ["Shell: " + json.dumps({"command": "ls .cursor/skills"})]
    assert not rows["s2"]["fired"] and rows["s2"]["opened"] == ["router"]
    assert (rows["s3"]["status"], rows["s4"]["status"]) == ("not_run", "missing")
    assert (res["not_run"], res["missing"]) == (["s3"], ["s4"])
    assert res["probe"]["listed"] == ["router", "other"] and res["probe"]["rule_quoted"] is True and res["setup_seen"]


@pytest.mark.parametrize("reply,lines,seen", [
    ("router\nother\nRules:\nRead the router first.", ["Read the router first."], True),
    ("router\nRules:\nRead the router first.", ["Read the router first."], False),
    ("none\nRules:\nnone", ["Read the router first."], False),
    ("router\nother\nRules:\nnone", ["Read the router first."], False),
    ("router\nother\nRules:\nnone", [], True),
    ("none\nRules:\nnone", [], False),
])
def test_a_probe_passes_when_it_lists_every_visible_skill_and_quotes_the_line(tmp_path, reply, lines, seen):
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    write_json(out / "tasks.json", {"skill": "leaf", "router": "router", "decoys": ["other"], "visible": ["router", "other"],
                                    "rule_lines": lines, "branch": "t", "tasks": [{"id": "probe-1", "kind": "probe"}]})
    write_json(out / "agents.json", {"probe-1": "bc-p"})
    write_json(fetch / "index.json", {"agents": [{"bcId": "bc-p", "createdAtMs": 0, "lastMessageActivityAtMs": 1}]})
    write_json(fetch / "bc-p" / "transcript.json", _transcript(text=reply))
    assert tc.score(out, [fetch], rule=RULE)["setup_seen"] is seen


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
