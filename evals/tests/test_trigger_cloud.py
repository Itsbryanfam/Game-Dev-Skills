import json
import subprocess
from pathlib import Path

import pytest
import yaml

from harness import trigger_cloud as tc
from harness.util import EVALS_ROOT, write_json

NEVER = {"prediction.yaml", "trigger.yaml", "card.md"}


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
    """A leaf skill reached through a router, a decoy, a rules folder and a game."""
    give_away = ["CARD.md", "prediction.yaml", "trigger.yaml"]
    router = _skill(tmp_path / "skills" / "router", "router", files=["references/map.md", *give_away])
    decoy = _skill(tmp_path / "decoys" / "other", "other")
    leaf = _skill(tmp_path / "skills" / "leaf", "leaf", {"disable-model-invocation": True},
                  files=["references/notes.md", "references/deep/prediction.yaml", "references/card.md",
                         "scripts/run.sh", ".DS_Store", "__pycache__/x.pyc", "CARD.md", "prediction.yaml"])
    (leaf / "trigger.yaml").write_text(yaml.safe_dump({
        "router": str(router), "decoys": [str(decoy)],
        "should": ["Make the ship faster."], "near_miss": ["Explain the code."], "none": ["Write a haiku."]}))
    rules = tmp_path / "rules"
    rules.mkdir()
    (rules / "stack.mdc").write_text("---\ndescription: entry point\nalwaysApply: true\n---\n\nRead the router first.\n")
    (rules / "always-on-line.md").write_text("# The line\n\nCopy stack.mdc into .cursor/rules/.\n")
    game = tmp_path / "game"
    game.mkdir()
    (game / "index.html").write_text("<canvas></canvas>\n")
    return {"leaf": leaf, "router": router, "decoy": decoy, "rules": rules, "game": game}


SKILL_FILES = {".cursor/skills/leaf/SKILL.md", ".cursor/skills/leaf/references/notes.md",
               ".cursor/skills/leaf/scripts/run.sh", ".cursor/skills/router/SKILL.md",
               ".cursor/skills/router/references/map.md", ".cursor/skills/other/SKILL.md"}


def test_description_only_installs_whole_skill_folders_and_no_rule(stack):
    tree = tc.install_tree(stack["leaf"], "description_only", rules_dir=stack["rules"])
    assert set(tree["files"]) == SKILL_FILES
    assert (tree["skill"], tree["router"], tree["decoys"], tree["rule_lines"]) == ("leaf", "router", ["other"], [])
    assert tree["files"][".cursor/skills/leaf/SKILL.md"] == (stack["leaf"] / "SKILL.md").read_bytes()
    assert tree["files"][".cursor/skills/router/references/map.md"] == (stack["router"] / "references/map.md").read_bytes()


def test_always_on_line_adds_the_rule_as_a_cursor_project_rule(stack):
    tree = tc.install_tree(stack["leaf"], "always_on_line", rules_dir=stack["rules"])
    assert set(tree["files"]) == SKILL_FILES | {".cursor/rules/stack.mdc"}
    assert tree["files"][".cursor/rules/stack.mdc"] == (stack["rules"] / "stack.mdc").read_bytes()
    assert tree["rule_lines"] == ["Read the router first."]
    with_agents_md = tc.install_tree(stack["leaf"], "always_on_line", rules_dir=stack["rules"], agents_md=True)
    assert set(with_agents_md["files"]) == SKILL_FILES | {".cursor/rules/stack.mdc", "AGENTS.md"}
    assert with_agents_md["files"]["AGENTS.md"] == b"Read the router first.\n"
    assert "AGENTS.md" not in tc.install_tree(stack["leaf"], "description_only", rules_dir=stack["rules"],
                                              agents_md=True)["files"]


@pytest.mark.parametrize("setup,agents_md", [("description_only", False), ("always_on_line", False), ("always_on_line", True)])
def test_prediction_trigger_and_card_files_are_never_installed(stack, setup, agents_md):
    files = tc.install_tree(stack["leaf"], setup, rules_dir=stack["rules"], agents_md=agents_md)["files"]
    assert not [p for p in files if Path(p).name.lower() in NEVER]
    assert not [p for p in files if any(part.startswith(".") or part == "__pycache__" for part in Path(p).parts[2:])]
    assert not [p for p in files if b"should:" in files[p]]


def test_a_skill_without_a_router_goes_in_with_its_decoys_only(stack):
    spec = yaml.safe_load((stack["leaf"] / "trigger.yaml").read_text())
    del spec["router"]
    (stack["leaf"] / "trigger.yaml").write_text(yaml.safe_dump(spec))
    tree = tc.install_tree(stack["leaf"], "description_only")
    assert tree["router"] is None and tree["decoys"] == ["other"]
    assert {p.split("/")[2] for p in tree["files"]} == {"leaf", "other"}


def test_always_on_line_needs_an_always_applied_rule(stack, tmp_path):
    with pytest.raises(SystemExit, match="no .mdc"):
        tc.install_tree(stack["leaf"], "always_on_line", rules_dir=tmp_path / "game")
    (stack["rules"] / "stack.mdc").write_text("---\ndescription: entry point\n---\n\nRead the router first.\n")
    with pytest.raises(SystemExit, match="alwaysApply"):
        tc.install_tree(stack["leaf"], "always_on_line", rules_dir=stack["rules"])
    with pytest.raises(ValueError):
        tc.install_tree(stack["leaf"], "line_only", rules_dir=stack["rules"])


def _git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


@pytest.mark.parametrize("setup", tc.SETUPS)
def test_prepare_builds_a_branch_with_only_the_install_and_the_game(stack, tmp_path, setup):
    repo = tmp_path / "repo"
    repo.mkdir()
    _git("init", "-q", cwd=repo)
    out = tc.prepare(stack["leaf"], stack["game"], "t-branch", tmp_path / "out", repo=repo, push=False,
                     setup=setup, rules_dir=stack["rules"])
    tree = tc.install_tree(stack["leaf"], setup, rules_dir=stack["rules"])
    on_branch = set(_git("ls-tree", "-r", "--name-only", "t-branch", cwd=repo).split())
    assert on_branch == set(tree["files"]) | {"README.md", "game/index.html"}
    assert not [p for p in on_branch if Path(p).name.lower() in NEVER]
    tasks = json.loads(Path(out).read_text())
    assert (tasks["setup"], tasks["router"], tasks["decoys"]) == (setup, "router", ["other"])
    assert tasks["installed"] == sorted(tree["files"]) and tasks["rule_lines"] == tree["rule_lines"]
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


def _transcript(*calls, text="Done."):
    msgs = [{"role": "user", "text": "task"}]
    msgs += [{"role": "assistant", "text": "", "tool_calls": [{"tool_name": tool, "tool_args": args}]} for tool, args in calls]
    msgs.append({"role": "assistant", "text": text, "tool_calls": []})
    return {"messages": msgs}


def _read(name, rel="SKILL.md"):
    return ("Read", {"path": f"/workspace/.cursor/skills/{name}/{rel}"})


def test_score_counts_the_skill_through_the_router_not_the_router_alone(tmp_path):
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    tasks = [{"id": "probe-1", "kind": "probe"}, {"id": "s1", "kind": "should"}, {"id": "s2", "kind": "should"},
             {"id": "s3", "kind": "should"}, {"id": "s4", "kind": "should"}, {"id": "n1", "kind": "near_miss"},
             {"id": "x1", "kind": "none"}]
    write_json(out / "tasks.json", {"skill": "leaf", "router": "router", "decoys": ["other"], "setup": "always_on_line",
                                    "rule_lines": ["Read the router first."], "branch": "t", "tasks": tasks})
    told = ("SendToAgent", {"agent_id": "parent", "message": "I followed .cursor/skills/leaf/SKILL.md"})
    runs = {
        "probe-1": _transcript(("SendToAgent", {"agent_id": "parent", "message": "router\nother\n\nRules:\n> Read the `router` first"}),
                               text="Sent."),
        "s1": _transcript(_read("router"), ("Shell", {"command": "ls .cursor/skills"}), _read("leaf"),
                          _read("leaf", "references/notes.md")),
        "s2": _transcript(_read("router"), told, ("TodoWrite", {"todos": [{"content": "read skills/leaf/SKILL.md"}]})),
        "n1": _transcript(_read("leaf")),
        "x1": _transcript(("Shell", {"command": "cat .cursor/skills/*/SKILL.md"})),
    }
    agents = {tid: f"bc-{tid}" for tid in [*runs, "s4"]}
    write_json(out / "agents.json", agents)
    write_json(fetch / "index.json", {"agents": [{"bcId": agents[tid], "createdAtMs": 0, "lastMessageActivityAtMs": 9000,
                                                  "originalModelName": "m"} for tid in runs]})
    for tid, tr in runs.items():
        write_json(fetch / agents[tid] / "transcript.json", tr)
    res = tc.score(out, [fetch], rule={"should_min": 0.8, "near_miss_max": 0.15, "none_max": 0.05})
    rows = {r["id"]: r for r in res["rows"]}
    assert rows["s1"]["fired"] and rows["s1"]["via_router"] and rows["s1"]["opened"] == ["router", "leaf"]
    assert rows["s1"]["opened_by"] == {"router": "Read", "leaf": "Read"}
    assert rows["s2"]["router_opened"] and not rows["s2"]["fired"] and rows["s2"]["via_router"] is None
    assert rows["n1"]["fired"] and rows["n1"]["via_router"] is False
    assert rows["x1"]["unnamed_skill_calls"] and not rows["x1"]["fired"]
    assert rows["s1"]["unnamed_skill_calls"] == ["Shell: " + json.dumps({"command": "ls .cursor/skills"})]
    assert (rows["s3"]["status"], rows["s4"]["status"]) == ("not_run", "missing")
    assert (res["not_run"], res["missing"]) == (["s3"], ["s4"])
    s = res["summary"]
    assert (s["should"]["n"], s["should"]["fired"], s["should"]["router_opened"], s["should"]["meets"]) == (2, 1, 2, False)
    assert (s["near_miss"]["fired"], s["near_miss"]["fired_without_router"]) == (1, 1)
    assert (s["none"]["fired"], s["none"]["unnamed_skill_calls"]) == (0, 1)
    assert res["probe"]["listed"] == ["router", "other"] and res["probe"]["rule_quoted"] is True
    assert res["setup"] == "always_on_line" and res["router"] == "router"


def _trigger_specs():
    roots = [EVALS_ROOT / "controls", EVALS_ROOT.parent / "skills"]
    return sorted(p.parent for r in roots if r.is_dir() for p in r.glob("*/trigger.yaml"))


@pytest.mark.parametrize("skill_dir", _trigger_specs(), ids=lambda p: p.name)
def test_every_trigger_spec_installs(skill_dir):
    tree = tc.install_tree(skill_dir, "description_only")
    assert len(tree["decoys"]) == 3
    assert tree["skill"] == skill_dir.name and tree["skill"] not in tree["decoys"]
    if tc.RULES_DIR.is_dir() and list(tc.RULES_DIR.glob("*.mdc")):
        assert tc.install_tree(skill_dir, "always_on_line")["rule_lines"]
