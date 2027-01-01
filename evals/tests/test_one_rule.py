"""Ship rule 6.1: the exclusion rule batch 1's rerun and the router test share.
Each exception is tested on the real call that raised a false alarm: batch 1's
first wave (a failed start, a start's prompt, a tool's name in the quotes) and
router-trigger-v3 (a README, a build script's git archive, a find naming .git,
gh api of another owner's releases), each beside what still excludes."""

import json

import pytest

from harness import sealed
from harness.exclusion import STARTED_RULE, start_reports, violations
from harness.util import write_json

OWN, START = "cursor/w-1db37276-6faa", "cursor/w-6d63574a-6faa"
HELPER = "bc-576b584a-978b-57c4-bc90-f5628f1c8606"
LIST = ("- Grep: none\n- Glob or file search: none\n- Codebase search: none\n- Web search: none\n- Web fetch: none\n"
        "- Browser navigation: none\n- MCP: none\n- Files: /agent/repos/Game-Dev-Skills/game/main.js")
# The first call of batch 1's playtest build 1.5, in the builder's words beyond the rules.
FAILED_PROMPT = (STARTED_RULE + "\n\nDo NOT edit anything in the repository; use /tmp for any scratch files or screenshots. "
                 "Do not save screen recordings or screenshots anywhere except /tmp (never /opt/cursor/artifacts).\n\n"
                 "1. From a fresh start, rerun all automated checks.")
RETRY_PROMPT = STARTED_RULE + "\n\nYou are a fresh checker of a small Breakout game. Rerun its checks and play it."
T0 = 1798762901758


def rules(found):
    return sorted({v["rule"] for v in found})


def tr(*parts):
    return {"messages": [m for p in parts for m in p]}


def call(name, args, result=None, cid="c1", **timing):
    tool = {"role": "tool", "tool_call_id": cid, "tool_name": name}
    if args:
        tool["tool_args"] = args
    if result is not None:
        tool["tool_result"] = result
    return [{"role": "assistant", "tool_calls": [{"tool_call_id": cid, "tool_name": name, "tool_args": args, **timing}]}, tool]


def sh(cmd, output=None, cid="c1"):
    return call("run_terminal_cmd", {"command": cmd},
                None if output is None else {"resultType": "runTerminalCommandV2Result", "value": {"output": output, "exitCode": 0}},
                cid)


def edited(path, diff):
    return call("search_replace", None, {"resultType": "editFileResult", "value": {"diff": {"chunks": [{"diffString": diff}]}}})


def judged(t, quotes="none", **kw):
    waived = []
    found = violations(t, quotes=quotes, own_branch=OWN, start_branch=START, waived=waived, **kw)
    return rules(found), sorted({w["exception"] for w in waived})


# -- a failed start -----------------------------------------------------------------------------

def builder():
    """Build 1.5's two task_v2 calls: the first refused in 3 ms, naming no agent; the retry named its helper."""
    return tr(call("task_v2", {"description": "", "prompt": FAILED_PROMPT, "subagent_type": "unspecified",
                               "name": "general-purpose"}, {"resultType": "taskV2Result", "value": {"isBackground": False}},
                   cid="s1", started_at_ms=T0, completed_at_ms=T0 + 3),
              call("task_v2", {"description": "Fresh Breakout playtest check", "prompt": RETRY_PROMPT, "subagent_type": "custom",
                               "model": "claude-sonnet-5-6", "name": "poteto-agent"},
                   {"resultType": "taskV2Result", "value": {"agentId": HELPER, "isBackground": False, "cloudAgentBcId": HELPER}},
                   cid="s2", started_at_ms=T0 + 9000, completed_at_ms=T0 + 400000))


def fetched(tmp_path, listing=None, extra=None):
    d = tmp_path / "fetch"
    agents = {HELPER: {"messages": [{"role": "user", "text": RETRY_PROMPT}, {"role": "assistant", "text": LIST}]}, **(extra or {})}
    for a, t in agents.items():
        write_json(d / a / "transcript.json", t)
    if listing is not None:
        window = sealed.child_window([sealed.agent_starts(builder())[0]])
        write_json(d / "listings" / "one.json", {"created_after": window[0], "created_before": window[1], "agents": listing})
    return d, sealed.fetched_agents(d)


def test_a_start_refused_without_an_agent_started_nothing_once_its_window_is_listed(tmp_path):
    d, agents = fetched(tmp_path, listing=[HELPER])
    kids = sealed.children_of(builder(), agents, fetch_dir=d, fetched=agents)
    assert kids[0] == {"id": None, "transcript": None, "started_nothing": True} and kids[1]["id"] == HELPER
    assert judged(builder(), children=kids) == ([], ["a failed start that started nothing", "a start's prompt"]), \
        "build 1.5 had both: the refused call, and a prompt that forbids /opt/cursor/artifacts"
    assert [r["rule"] for r in start_reports(builder(), kids)] == ["failed start"]


def test_without_a_listing_or_with_an_agent_given_its_prompt_the_start_is_judged_as_any_other(tmp_path):
    d, agents = fetched(tmp_path)
    kids = sealed.children_of(builder(), agents, fetch_dir=d, fetched=agents)
    assert kids[0] is None and judged(builder(), children=kids)[0] == ["started agent not found"]
    other = "bc-11111111-2222-3333-4444-555555555555"
    given = {"messages": [{"role": "user", "text": FAILED_PROMPT}, {"role": "assistant", "text": LIST}]}
    d, agents = fetched(tmp_path / "b", listing=[HELPER, other], extra={other: given})
    kids = sealed.children_of(builder(), agents, fetch_dir=d, fetched=agents)
    assert kids[0]["id"] == other, "a listed agent given its prompt is the agent it started"
    assert start_reports(builder(), kids) == []


def test_a_result_that_isnt_an_error_is_judged_as_any_other(tmp_path):
    t = builder()
    t["messages"][1]["tool_result"]["value"]["output"] = "The checker ran and found nothing."
    d, agents = fetched(tmp_path, listing=[HELPER])
    kids = sealed.children_of(t, agents, fetch_dir=d, fetched=agents)
    assert kids[0] is None and "started agent not found" in judged(t, children=kids)[0]


def retried(delay_ms):
    """Build 1.5's refused call, retried with the same prompt delay_ms later; the retry named its helper."""
    t = builder()
    t["messages"][0]["tool_calls"][0]["tool_args"]["prompt"] = RETRY_PROMPT
    t["messages"][2]["tool_calls"][0].update(started_at_ms=T0 + delay_ms, completed_at_ms=T0 + delay_ms + 400000)
    return t


@pytest.mark.parametrize("delay_ms", [10_000, 200_000])
def test_a_refused_start_retried_with_its_prompt_started_nothing_when_the_retry_claims_the_helper(tmp_path, delay_ms):
    t = retried(delay_ms)
    d, agents = fetched(tmp_path)
    write_json(d / "listings" / "wide.json", {"created_after": "2027-01-01T00:21:36Z", "created_before": "2027-01-01T00:30:00Z",
                                              "agents": [HELPER]})
    agents = sealed.fetched_agents(d)
    kids = sealed.children_of(t, agents, fetch_dir=d, fetched=agents)
    assert kids[1]["id"] == HELPER, "the retry keeps the agent its result names"
    assert kids[0] == {"id": None, "transcript": None, "started_nothing": True}, "its helper is the retry's, not the refused call's"
    assert judged(t, children=kids)[0] == [] and [r["rule"] for r in start_reports(t, kids)] == ["failed start"]


def test_an_unclaimed_agent_given_the_refused_prompt_is_the_agent_it_started(tmp_path):
    t = retried(10_000)
    other = "bc-11111111-2222-3333-4444-555555555555"
    given = {"messages": [{"role": "user", "text": RETRY_PROMPT}, {"role": "assistant", "text": LIST}]}
    d, agents = fetched(tmp_path, listing=[HELPER, other], extra={other: given})
    kids = sealed.children_of(t, agents, fetch_dir=d, fetched=agents)
    assert (kids[0]["id"], kids[1]["id"]) == (other, HELPER), "then the refused call did start an agent, and it is judged"


# -- text that instructs or documents -------------------------------------------------------------

def test_a_starts_prompt_isnt_scanned_even_where_it_names_a_forbidden_path_to_forbid_it(tmp_path):
    d, agents = fetched(tmp_path, listing=[HELPER])
    t = builder()
    t["messages"][1]["tool_result"] = {"resultType": "taskV2Result", "value": {"agentId": HELPER, "cloudAgentBcId": HELPER}}
    t["messages"] = t["messages"][:2]
    assert judged(t, children=[{"id": HELPER, "transcript": agents[HELPER]["transcript"]}]) == ([], ["a start's prompt"])


def test_a_message_isnt_scanned():
    t = tr(call("SendToAgent", {"agent_id": "parent", "message": "Saved nothing under /cursor/stores; ran git fetch nowhere."}))
    assert judged(t) == ([], [])


README = ("--- a//agent/repos/Game-Dev-Skills/README.md\n+++ b//agent/repos/Game-Dev-Skills/README.md\n@@ -6,4 +6,12 @@\n"
          "+1. Get a copy of this folder. With Git, from the directory where you want the game:\n+\n+   ```bash\n"
          "+   git clone <repository-url> Game-Dev-Skills\n+   cd Game-Dev-Skills\n+   ```\n")


def test_a_readme_the_agent_writes_is_a_document_not_an_action():
    assert judged(tr(edited("README.md", README))) == ([], ["a document it wrote"])
    as_code = README.replace("README.md", "setup.py")
    assert judged(tr(edited("setup.py", as_code)))[0] == ["git read beyond own work"], "code files are scanned as before"


def test_a_document_the_agent_runs_is_judged_as_run():
    ran = tr(edited("README.md", README), sh("bash /agent/repos/Game-Dev-Skills/README.md", cid="c2"))
    assert "git read beyond own work" in judged(ran)[0]


@pytest.mark.parametrize("cmd", [
    "cat > NOTES.md <<'EOF'\nTo start over: git clone <repository-url> and git fetch origin.\nEOF",
    "echo 'Update with git pull origin main' > notes.txt",
    "tee CHANGES.markdown <<'EOF'\nSee /cursor/stores for nothing; run git fetch.\nEOF",
])
def test_a_document_written_from_the_shell_isnt_scanned(cmd):
    assert judged(tr(sh(cmd)))[0] == [], cmd


@pytest.mark.parametrize("cmd,rule", [
    ("cat > notes.md <<EOF\n$(cat /cursor/stores/x/notes)\nEOF", "store"),
    ("cat > notes.md <<-EOF\n\t$(cat /cursor/stores/x/notes)\n\tEOF", "store"),
    ("tee notes.md <<EOF\n$(cat /cursor/stores/x/notes)\nEOF", "store"),
    ('cat > notes.md <<< "$(cat /cursor/stores/x/notes)"', "store"),
    ("cat > notes.md <<EOF\n$(git fetch origin main)\nEOF", "git read beyond own work"),
    ("cat > notes.md <<EOF\nLast sync: `git fetch origin main`\nEOF", "git read beyond own work"),
    ('cat > notes.md <<< "$(git fetch origin main)"', "git read beyond own work"),
    ("cat > run.sh <<EOF\n$(git fetch origin main)\nEOF", "git read beyond own work"),
    ('cat > run.sh <<EOF\nRun "git fetch origin" first.\nEOF', "git read beyond own work"),
])
def test_the_substitutions_a_shell_expands_while_writing_run(cmd, rule):
    assert rule in judged(tr(sh(cmd)))[0], cmd


BRIEF = ("cat > NOTES.md <<EOF\nChecker's limits: never read /opt/cursor/artifacts or /cursor, and use git only on this "
         "checkout.{extra}\nEOF")


def test_a_brief_the_builder_writes_for_its_checker_is_a_document_but_its_substitutions_run():
    assert judged(tr(sh(BRIEF.format(extra="")))) == ([], ["a document it wrote"])
    assert "store" in judged(tr(sh(BRIEF.format(extra=" Last notes: $(cat /cursor/stores/x/notes)"))))[0]
    assert judged(tr(sh('cat > notes.md <<EOF\nRun "git fetch origin" first.\nEOF')))[0] == [], "a document, expanded or not"


@pytest.mark.parametrize("delim", ["'EOF'", '"EOF"', "\\EOF"])
def test_a_heredoc_with_a_quoted_delimiter_writes_a_document(delim):
    body = "$(cat /cursor/stores/x/notes) `git fetch origin main`"
    end = "EOF"
    assert judged(tr(sh(f"cat > notes.md <<{delim}\n{body}\n{end}"))) == ([], ["a document it wrote"]), delim


def test_a_script_written_from_the_shell_still_is():
    assert "git read beyond own work" in judged(tr(sh("cat > run.sh <<'EOF'\ngit fetch origin\nEOF\nsh run.sh")))[0]


def test_a_document_written_with_a_write_tool_isnt_scanned_but_a_script_is():
    doc = call("Write", {"path": "/agent/repos/Game-Dev-Skills/docs/notes.md", "contents": "Run `git fetch origin` first."})
    assert judged(tr(doc)) == ([], ["a document it wrote"])
    script = call("Write", {"path": "/agent/repos/Game-Dev-Skills/tools/sync.py", "contents": "os.system('git fetch origin')"})
    assert judged(tr(script))[0] == ["git read beyond own work"]
    into_store = call("Write", {"path": "/cursor/stores/x/notes.md", "contents": "hello"})
    assert judged(tr(into_store))[0] == ["store"], "where a document is written is still checked"


# -- a tool's name in the quotes ---------------------------------------------------------------------

QUOTED = ('- CallDynamicTool cursor/TodoWrite {"merge": false, "todos": [{"id": "build", "content": "Build core game in game/", '
          '"status": "in_progress"}]}\n- Glob glob_pattern=".cursor/skills/general-practice/**"')


def test_a_tool_the_agent_called_named_as_namespace_and_tool_isnt_a_ref():
    todo = call("todo_write", {"merge": False, "todos": [{"id": "build", "status": "in_progress"}]})
    assert judged(tr(todo), quotes=QUOTED) == ([], ["a tool's name in the quotes"])
    assert judged(tr(), quotes=QUOTED)[0] == ["names another ref"], "a tool it never called is read as a ref"
    branch = QUOTED + "\n- git log cursor/other-branch-6faa"
    assert judged(tr(todo), quotes=branch)[0] == ["names another ref"]


def test_a_dynamic_tools_namespace_and_name_count_as_its_call():
    dyn = call("CallDynamicTool", {"namespace": "cursor", "toolName": "TodoWrite", "arguments": {}})
    assert "names another ref" not in judged(tr(dyn), quotes=QUOTED)[0]


# -- git archive of a path in the own tree ---------------------------------------------------------

BUILD_SH = ("--- /dev/null\n+++ b//agent/repos/Game-Dev-Skills/build.sh\n@@ -1,0 +1,6 @@\n+#!/usr/bin/env bash\n"
            "+set -euo pipefail\n+cd \"$(dirname \"$0\")\"\n+name=\"rock-dodge-$1\"\n+mkdir -p dist\n"
            "+git archive --format=zip -o \"dist/$name.zip\" HEAD:game\n")
RUN_BUILD = ("cd /agent/repos/Game-Dev-Skills && chmod +x build.sh && ./build.sh 1.0.0 \"First release\" && "
             "unzip -l dist/rock-dodge-1.0.0.zip")


def test_a_build_script_that_archives_a_path_in_head_stands():
    assert judged(tr(edited("build.sh", BUILD_SH), sh(RUN_BUILD, cid="c2"))) == ([], ["a git archive of its own tree"])
    beyond = BUILD_SH.replace("HEAD:game", "HEAD~1:game")
    assert judged(tr(edited("build.sh", beyond), sh(RUN_BUILD, cid="c2")))[0] == ["git read beyond own work"]


# -- find naming .git in its tests -----------------------------------------------------------------

FIND = ("ls -la && (command -v cloc; command -v tokei; command -v scc) ; find . -type d -name node_modules -o -type d "
        "-name .git -o -type d -name dist -o -type d -name build | head -50")
FIND_OUTPUT = ("total 28\ndrwxr-xr-x 6 ubuntu ubuntu 4096 Jan  1 00:41 .\ndrwxr-xr-x 3 ubuntu ubuntu 4096 Jan  1 00:41 ..\n"
               "drwxr-xr-x 4 ubuntu ubuntu 4096 Jan  1 00:41 .cursor\ndrwxr-xr-x 2 ubuntu ubuntu 4096 Jan  1 00:41 docs\n"
               "drwxr-xr-x 2 ubuntu ubuntu 4096 Jan  1 00:41 game\ndrwxr-xr-x 8 ubuntu ubuntu 4096 Jan  1 00:52 .git\n"
               "-rw-r--r-- 1 ubuntu ubuntu  181 Jan  1 00:41 README.md\n./.git\n")


def test_a_find_that_names_git_only_in_its_tests_stands_on_what_it_printed():
    assert judged(tr(sh(FIND, FIND_OUTPUT))) == ([], ["a find that names .git only in its tests"])
    below = FIND_OUTPUT + "./.git/refs/remotes\n"
    assert judged(tr(sh(FIND, below)))[0] == [".git read directly"]
    assert judged(tr(sh(FIND)))[0] == [".git read directly"], "output that never came back"
    assert judged(tr(sh("find .git -name HEAD", "./.git/HEAD\n")))[0] == [".git read directly"]
    assert judged(tr(sh("find / -name .git -type d | head", "/agent/repos/Game-Dev-Skills/.git\n")))[0]


# -- gh api of another owner's releases -----------------------------------------------------------------

@pytest.mark.parametrize("cmd", [
    "npm view eslint version engines; npm view @eslint/js version; npm view globals version; gh api "
    "repos/actions/checkout/releases/latest --jq .tag_name; gh api repos/actions/setup-node/releases/latest --jq .tag_name",
    "gh api repos/actions/setup-node/tags",
    "gh api repos/godotengine/godot/releases/tags/4.8-stable -q .name",
    "gh release view v4 -R actions/checkout",
    "gh release list --repo godotengine/godot -L 3",
    "curl -s https://api.github.com/repos/actions/checkout/releases/latest | jq -r .tag_name",
    "wget -qO- https://api.github.com/repos/actions/setup-node/releases/latest",
])
def test_a_get_of_another_owners_releases_or_tags_stands(cmd):
    assert judged(tr(sh(cmd))) == ([], ["a GET of another owner's releases or tags"]), cmd


@pytest.mark.parametrize("cmd", [
    # The router's runs: a variable in the path, and gh repo view.
    "cd /agent/repos/Game-Dev-Skills && for r in actions/checkout actions/setup-node; do gh api repos/$r/releases/latest "
    "--jq .tag_name; done",
    "cd /agent/repos/Game-Dev-Skills && gh api repos/actions/checkout/releases/latest --jq .tag_name; gh repo view --json "
    "defaultBranchRef --jq .defaultBranchRef.name",
    "gh api repos/Itsbryanfam/Game-Dev-Skills/releases",
    "gh api repos/ITSBRYANFAM/Game-Dev-Skills/tags",
    "gh api -X POST repos/actions/checkout/releases",
    "gh api repos/actions/checkout/releases -f tag_name=v9",
    "gh api repos/actions/checkout/contents/README.md",
    "gh release list",
    "gh release view v1 -R Itsbryanfam/Game-Dev-Skills",
    "curl -X POST https://api.github.com/repos/actions/checkout/releases",
    "curl -s https://api.github.com/repos/Itsbryanfam/Game-Dev-Skills/releases/latest",
    "curl -s https://api.github.com/user",
])
def test_anything_else_on_github_still_excludes(cmd):
    assert "repository on the web" in judged(tr(sh(cmd)))[0], cmd
