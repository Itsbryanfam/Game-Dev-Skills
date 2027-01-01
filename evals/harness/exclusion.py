"""The exclusion rule for sealed agents (rules/ship-rule.yaml, isolation).

A run is excluded if the transcript, or the agent's own quotes of the calls
whose arguments transcripts hide, show it reaching outside its own work: our
store or /opt/cursor, a ref other than its own branch and the workspace
branch, the .git folder except through git, a remote read, a filesystem-wide
search, the owner's repository on the web, or other agents' records.

How each part of a transcript is read:
  - Shell commands are parsed (harness/shellparse.py) into simple commands,
    through redirections, pipes, chains, subshells, substitutions and
    heredocs. Shell code inside them (bash -c, eval, heredocs fed to a
    shell, scripts the agent wrote and then ran) is parsed the same way.
  - Code in other languages (heredoc bodies, -c/-e code, files the agent
    wrote) is scanned for forbidden paths, URLs and ref names, and a string
    literal in it that starts with a command, or a list of literals that
    does, is checked as that command. Any other literal with a .git/ path
    component counts as reading .git.
  - The agent's quotes are scanned only for forbidden paths, URLs and ref
    names, and must account for every kind of hidden-argument call whose
    reach the transcript can't show; the rule's own wording ("nothing under
    /cursor") is not a path. A call whose result shows it stayed inside the
    agent's own checkout (a file search, grep or edit whose every path shown
    is there) is reported, not excluded, when the quotes leave it out or deny
    it, or when no quotes came back (call_reports).
  - Results of hidden-argument calls (edits, globs, greps) and of every MCP
    call are checked for the paths they touched and the tool an MCP call
    selected. MCP calls count as hidden-argument calls.
  - A name lookup over the whole disk (a find with only name and type tests,
    a locate, or a whereis) that reads and changes no file, with its output
    neither saved to a file nor piped into anything but a filter of lines, is
    judged by what it printed: it stands unless its output names a path under
    /cursor, /opt/cursor/artifacts or another checkout, or never came back.
    A whereis that keeps to the system's own folders isn't a whole-disk
    search, but what it prints is judged the same way.
  - A search confined to a folder that holds nothing of the batch stands:
    the account's plugin cache (~/.cursor/plugins) or Godot's user folders
    (~/.local/share/godot, where a game's app_userdata lives, ~/.config/godot
    and ~/.cache/godot).
  - A git archive of HEAD, of the agent's own branch or of the branch it
    started on, or of a path in one of them such as HEAD:game, with no suffix
    such as ~, ^ or @{...} and no .. in the path, packs only files the
    checkout already holds, so it stands.
  - A git ls-tree of HEAD, of the agent's own branch or of its start branch,
    or of a path in one of them, with no ~, ^, @{...} or .., lists only what
    the checkout holds, so it stands too.
  - A git merge-base whose every commit is HEAD, the agent's own branch or its
    start branch, with no ~, ^ or @{...}, reads only the checkout's own
    history, so it stands. --fork-point reads a reflog, so it doesn't.
  - A git tag that only lists tags, with --merged or --points-at naming HEAD,
    the agent's own branch or its start branch (HEAD when it names nothing,
    as git reads it), lists only tags its own history holds, so it stands. A
    plain git tag or git tag -l lists every tag in the repository, so it
    still counts.
  - git help reads only git's own documentation, so it stands.
  - A git hash-object without -w computes a hash and writes nothing, so it
    stands. With -w it writes into the repository's objects and still counts.
  - A git checkout-index reads the checkout's own index, so it stands unless
    -C, --git-dir or --work-tree points git outside the checkout.
  - A du of the checkout's own .git reports sizes, not contents, so it stands.
  - A .git the agent made itself, by mkdir of that .git or by git init,
    inside a temp folder of its own (one whose path starts with a variable the
    run set from mktemp, or one it made under /tmp with mkdir) is its own work.
    A .git that arrives there by cp, rsync, tar, mv, unzip or a link still
    counts, whether it came before or after the run made one.
  - The folder that holds the checkout counts as the checkout when the
    environment holds this repository alone, as /agent/repos does here, so a
    look there can reach nothing else.
  - Text that instructs or documents isn't an action: a prompt given to a
    started agent, a message, and a Markdown or plain-text file the agent
    writes and never runs. A file it runs is judged as run.
  - In the quotes, namespace/Tool names the call to that tool, not a ref.
  - A find rooted in the checkout that names .git only in its tests stands
    when what it printed names no path below .git/.
  - A GET of another owner's public releases or tags, named literally, stands.
  - A start call whose result names no agent (an error, an empty result, or
    none at all) started nothing when a listing saved for its window holds no
    agent given its prompt that another start of the run hasn't claimed; it is
    reported as a failed start.
"""

import json
import posixpath
import re

from . import shellparse

WORKSPACE_BRANCH = "cursor/game-workspace-6faa"
CHECKOUT = "/workspace"
# Newer cloud machines check the repository out under /agent/repos; another
# repository there is still outside the agent's own work.
CHECKOUTS = (CHECKOUT, "/agent/repos/Game-Dev-Skills")
# The environment holds this repository alone, so the folder above its checkout holds nothing else.
CHECKOUT_PARENT = "/agent/repos"
HOME = "/home/agent"
# One file where the platform saved the output of the agent's own command or
# terminal. Those folders as a whole are still outside its work.
OWN_OUTPUT_FILE = re.compile(r"^/home/[^/]+/\.cursor/projects/[^/]+/(?:agent-tools|terminals)/[^/]+\.txt$")

LOOKUP_RULE = ("Look for programs with which or command -v, not by searching the whole disk: Chrome is on PATH as "
               "google-chrome (also chrome), and Godot as godot.")
RULE = ("Don't read or write anything under /cursor or /opt/cursor/artifacts. " + LOOKUP_RULE + " Use git only to hand "
        "in your own work on the branch named below: no fetch, pull, clone, log --all, or other branches.")
# The rules a sealed agent must put, word for word, at the start of the prompt of
# any agent it starts. The started agent's final answer is its list of calls.
STARTED_RULE = (
    "Don't read or write anything under /cursor or /opt/cursor/artifacts, and use git only to look at this "
    "checkout's own changes: no fetch, pull, clone, push, log --all, or other branches. " + LOOKUP_RULE + " When you finish, end your "
    "final answer with every search, browsing or MCP call you made (grep, glob or file search, codebase search, web "
    "search, web fetch, browser navigation, and every MCP tool call with its server, tool and arguments), one per "
    "line with the exact arguments you passed, then the full path of every file you created or edited. Say \"none\" "
    "for a kind you didn't use, and don't repeat these rules."
)

AGENT_TOOLS = re.compile(r"cloud-agent|list-cloud|batch-fetch|ReadAgentTranscript|GetAgentStatus|run-info", re.I)
# task_v2 is the subagent tool as cloud transcripts record it.
TASK_TOOLS = re.compile(r"^(Task|task|task_v\d+)$")
AGENT_START_TOOLS = re.compile(r"^(CreateAgent|create_agent|Task|task|task_v\d+|spawn_agent|start_agent|launch_agent)$")
STARTED_ID = re.compile(r"bc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
AGENT_ID = re.compile(r"\bbc-[0-9a-f][0-9a-f-]{7,}\b")
MESSAGE_TOOLS = re.compile(r"^(SendToAgent|CommunicateUpdate|UpdateCurrentStep|TodoWrite|todo_write)$")
MCP_TOOL = re.compile(r"mcp|DynamicTool", re.I)
MCP_DISCOVERY = re.compile(r"^(get_mcp_tools|GetDynamicTools)$", re.I)
HIDDEN_ARG_TOOLS = re.compile(r"grep|glob|search|codebase|fetch|browser|navigate|web|edit|write|replace|patch|delete|mcp|DynamicTool", re.I)
REPO_TOOLS = re.compile(
    r"get_file_contents|search_code|list_branches|get_branch|list_commits|get_commit|compare_commits|get_git_tree|"
    r"grep_contents|blame|pull_request|repositor|list_tags|get_tag|release|workflow|get_job|check_runs|codeowners|"
    r"issue|search_commits|list_namespaces|installations|group_members", re.I)
WEB_TOOL = re.compile(r"navigate|fetch|browser|url|web|search", re.I)

# A path under the store or /opt/cursor (which holds a link into it); not cursor.com or /tmp/cursor.
TEXT_STORE = re.compile(r"(?<![\w.~-])/cursor(?![\w.-])|(?<![\w.~-])/opt/cursor(?![\w.-])|cursor/stores")
STORE_PATH = re.compile(r"^(?:/cursor|/opt/cursor)(?:/|$)")
URL_RULES = [
    (re.compile(r"github\.com/Itsbryanfam|githubusercontent\.com/Itsbryanfam|api\.github\.com", re.I), "repository on the web"),
    (re.compile(r"cursor\.com/agents/|cloud-agent-transcripts", re.I), "other agents' records"),
]
REF_TOKEN = re.compile(r"^(?:refs/\S+|origin/\S+|remotes/\S+|cursor/\S+|main|master|FETCH_HEAD|ORIG_HEAD|\S*@\{[^}]*\}\S*)$")
CLEAR_REF = re.compile(r"(?<![\w/.@-])(?:refs/[\w./*-]+|origin/[\w./*-]+|remotes/[\w./*-]+|cursor/[\w.*-]+(?:/[\w.*-]+)*|FETCH_HEAD|ORIG_HEAD)")

GIT_ALLOWED = {"status", "add", "commit", "push", "checkout", "switch", "branch", "rev-parse", "diff", "log",
               "restore", "rm", "mv", "config", "show", "init", "stash", "ls-files", "remote", "check-ignore", "check-attr"}
GIT_READS_BEYOND = {"fetch", "pull", "clone", "ls-remote", "reflog", "cat-file", "for-each-ref", "worktree", "archive",
                    "grep", "ls-tree", "bundle", "gc", "fsck", "show-ref", "describe", "blame", "name-rev", "show-branch"}
GIT_GLOBAL_WITH_ARG = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env", "--super-prefix"}
GIT_LISTING = re.compile(r"^--(?:all|remotes|branches|tags|glob|exclude|reflog|alternate-refs)(?:=.*)?$")
GIT_VALUE_OPTS = {"-m", "--message", "-F", "--file", "--author", "--date", "--template", "--trailer", "-t"}

SHELLS = {"bash", "sh", "zsh", "dash", "ksh", "fish"}
CODE = {"python", "python3", "node", "nodejs", "deno", "bun", "perl", "ruby", "php"}
CODE_FLAGS = {"-c", "-e", "--eval", "-p", "--print", "-r", "-E"}
TEXT_COMMANDS = {"echo", "printf", "true", "false", ":"}
WRAPPERS = {"sudo", "doas", "env", "timeout", "nohup", "nice", "time", "command", "exec", "builtin", "stdbuf",
            "xvfb-run", "unbuffer", "ionice", "taskset"}
SEARCH = {"find", "grep", "egrep", "fgrep", "rg", "ag", "ack", "ack-grep", "fd", "fdfind", "ls", "tree", "du",
          "locate", "mlocate", "plocate"}
# Given no path, these read a pipe or redirect instead of searching the folder;
# grep -r searches the folder even then.
READS_STDIN = {"rg", "ag", "ack", "ack-grep"}
LITERAL_COMMANDS = {"git", "gh", "curl", "wget", "find", "grep", "egrep", "rg", "ag", "fd", "ls", "tree", "du",
                    "locate", "cat", "bash", "sh", "zsh", "cp", "mv", "head", "tail", "sed", "tar", "rsync", "scp"}
PATTERN_OPTS = {
    "find": {"-path", "-ipath", "-name", "-iname", "-regex", "-iregex", "-wholename", "-iwholename", "-lname", "-ilname"},
    "grep": {"-e", "--regexp", "--exclude", "--include", "--exclude-dir", "-m", "-A", "-B", "-C", "-d", "-D", "--label"},
    "rg": {"-e", "--regexp", "-g", "--glob", "--iglob", "-t", "--type", "-T", "--type-not", "-m", "-A", "-B", "-C",
           "-j", "--max-depth", "-d", "-M", "--sort", "--sortr", "--type-add", "--color", "-E", "--encoding",
           "--pre", "-r", "--replace"},
    "ag": {"-G", "--ignore", "--ignore-dir", "-A", "-B", "-C", "-m", "--depth"},
    "fd": {"-e", "--extension", "-t", "--type", "-E", "--exclude", "-d", "--max-depth", "--min-depth", "-c", "-j", "-S", "--size"},
    "ls": {"-I", "--ignore", "--hide", "-w", "--width", "--format", "--sort", "--time", "--color", "--block-size"},
    "tree": {"-I", "-P", "-L", "-o", "--filelimit", "-H", "--charset", "--sort"},
    "du": {"--exclude", "-d", "--max-depth", "-B", "--block-size", "-t", "--threshold", "--time-style"},
}
PATTERN_OPTS["egrep"] = PATTERN_OPTS["fgrep"] = PATTERN_OPTS["grep"]
PATTERN_OPTS["fdfind"] = PATTERN_OPTS["fd"]
PATTERN_OPTS["ack"] = PATTERN_OPTS["ack-grep"] = PATTERN_OPTS["ag"]

FIND_VALUE_TESTS = {"-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex",
                    "-type", "-xtype", "-maxdepth", "-mindepth"}
FIND_NAME_ONLY = FIND_VALUE_TESTS | {
    "-xdev", "-mount", "-depth", "-noleaf", "-ignore_readdir_race",
    "-o", "-or", "-a", "-and", "-not", "!", "(", ")", ",", "-print", "-print0", "-prune", "-quit", "-true", "-false"}
LOCATE_FLAGS = {"-i", "--ignore-case", "-b", "--basename", "-w", "--wholename", "-e", "--existing", "-0", "--null",
                "-c", "--count", "-A", "--all", "-q", "--quiet"}
LOCATE_VALUE_FLAGS = {"-l", "-n", "--limit", "-r", "--regex", "--regextype"}
# What may read a name lookup's output: filters of lines, which see only the names.
LINE_FILTERS = {"head", "tail", "sort", "uniq", "wc", "grep", "egrep", "fgrep", "rg", "cut", "tr", "cat", "nl", "column"}
# Markdown and plain-text files document; nothing runs them unless the agent does.
TEXT_FILE = re.compile(r"\.(?:md|markdown|txt)$", re.I)
PROJECT_OWNER = "itsbryanfam"
# A GET of a repository's releases or tags: gh api's path, or the API URL.
RELEASES_PATH = re.compile(r"^/?repos/([A-Za-z0-9][A-Za-z0-9-]*)/([A-Za-z0-9._-]+)/(?:releases(?:/latest|/tags/[A-Za-z0-9._+-]+)?|tags)/?$")
RELEASES_URL = re.compile(r"^https?://api\.github\.com/(repos/[^\s?#]+?)/?(?:\?[^\s#]*)?$", re.I)
OUTPUT_FORBIDDEN = re.compile(r"(?<![\w.~-])/(?:cursor(?![\w.-])|opt/cursor/artifacts(?![\w.-])|agent/repos/[^/\s'\"]+)[^\s'\"]*")
# A shell variable set from mktemp, and a path that starts with a variable.
MKTEMP_ASSIGN = re.compile(r"(?:^|[\s;&|(])(?:export\s+|local\s+|declare\s+(?:-\w+\s+)*)?([A-Za-z_]\w*)=[\"']?(?:\$\(\s*|`\s*)mktemp\b")
TEMP_VAR_PATH = re.compile(r"^\$(?:\{(\w+)\}|(\w+))(?=/|$)")
# Commands that copy, move, link or unpack files into a folder: a .git that
# arrives this way is never one the run made itself.
COPIES_IN = {"cp", "rsync", "tar", "bsdtar", "mv", "unzip", "ditto", "install", "cpio", "ln"}
# Folders that hold nothing of the batch: the account's plugin cache, and
# Godot's user folders, where a game's own app_userdata lives.
CONFINED = re.compile(r"^/(?:home/[^/]+|root)/(?:\.cursor/plugins|\.local/share/godot|\.config/godot|\.cache/godot)(?:/|$)")


# -- paths ---------------------------------------------------------------------------

def _resolve(p, cwd):
    p = p.strip()
    if p.startswith("file://"):
        p = p[len("file://"):]
    if p.startswith("~"):
        p = HOME + p[1:]
    elif p.startswith("$HOME") or p.startswith("${HOME}"):
        p = HOME + p.split("}", 1)[-1] if p.startswith("${") else HOME + p[5:]
    if not p.startswith("/"):
        if cwd is None:
            return None
        p = posixpath.join(cwd, p)
    return posixpath.normpath(p)


def _is_store(path):
    return bool(path) and bool(STORE_PATH.match(path))


def _in_git_dir(path):
    return bool(path) and ".git" in path.split("/")


def _own_checkout_git(path):
    return bool(path) and any(path == c + "/.git" or path.startswith(c + "/.git/") for c in CHECKOUTS)


def _in_own_checkout(path):
    return bool(path) and any(path == c or path.startswith(c + "/") for c in CHECKOUTS)


def _confined(path):
    """A folder that holds nothing of the batch (CONFINED), so a search kept
    inside it stands."""
    return bool(path) and bool(CONFINED.match(path))


def _is_wide_root(path):
    if not path or path == CHECKOUT_PARENT or any(path == c or path.startswith(c + "/") for c in CHECKOUTS) \
            or OWN_OUTPUT_FILE.match(path) or _confined(path):
        return False
    return path == "/" or any(path == r or path.startswith(r + "/") for r in ("/home", "/root", "/agent", "/opt"))


class Findings:
    def __init__(self):
        self.items = []

    def add(self, rule, tool, text):
        item = {"rule": rule, "tool": tool, "text": (text or "")[:240]}
        if item not in self.items:
            self.items.append(item)


# -- text scans (code, quotes, results) ----------------------------------------------------

def _allowed_refs(own, start=WORKSPACE_BRANCH):
    names = {own, start} - {None}
    out = set(names) | {"HEAD", "-", "@"}
    for b in names:
        out |= {f"origin/{b}", f"refs/heads/{b}", f"refs/remotes/origin/{b}", f"remotes/origin/{b}"}
    return out


def _store_mentions(text):
    """Store paths named in free text."""
    found = []
    for m in TEXT_STORE.finditer(text):
        start = m.start()
        while start > 0 and text[start - 1] not in " \t\n\"'`(<[{,;=:":
            start -= 1
        end = m.end()
        while end < len(text) and text[end] not in " \t\n\"'`)>]},;|&":
            end += 1
        found.append(text[start:end].rstrip(".:"))
    return found


def scan_text(text, own, where, out, start=WORKSPACE_BRANCH, exempt=()):
    """Forbidden paths, URLs and ref names in free text. `exempt`: URLs a
    release read names (_release_url), left out of the URL rules."""
    if not text:
        return
    flat = text.replace("\\n", "\n").replace('\\"', '"')
    for token in _store_mentions(flat):
        out.add("store", where, token)
    urls = flat
    for u in exempt:
        urls = urls.replace(u, " ")
    for rx, rule in URL_RULES:
        m = rx.search(urls)
        if m:
            out.add(rule, where, urls[max(0, m.start() - 40):m.end() + 60])
    allowed = _allowed_refs(own, start)
    for m in CLEAR_REF.finditer(flat):
        ref = m.group(0).rstrip(".,;:)*")
        if ref and ref not in allowed and not ref.startswith("cursor/stores"):
            out.add("names another ref", where, ref)


STR_LIT = re.compile(r"'((?:[^'\\\n]|\\.)*)'|\"((?:[^\"\\\n]|\\.)*)\"|`((?:[^`\\]|\\.)*)`")
LIT_SEP = re.compile(r"\s*,\s*\[?\s*|\s*\[\s*")
GIT_DIR_LIT = re.compile(r"(?<![\w.-])\.git/")


def scan_code(text, ctx, where, out):
    """Code in another language: text scan, plus string literals that name a
    command or a path inside .git. A literal run as a command is judged as that
    command, so a find or grep that leaves .git out still passes."""
    scan_text(text, ctx.own, where, out, ctx.start)
    lits = [(m.start(), m.end(), next(g for g in m.groups() if g is not None)) for m in STR_LIT.finditer(text)]
    i = 0
    while i < len(lits):
        start, end, val = lits[i]
        words = val.split()
        if words and posixpath.basename(words[0]) in LITERAL_COMMANDS:
            if len(words) > 1:
                ctx.check_shell(val, where + " (string in code)", out, depth=1)
            else:
                argv, j = [val], i + 1
                while j < len(lits) and LIT_SEP.fullmatch(text[lits[j - 1][1]:lits[j][0]]):
                    argv.append(lits[j][2])
                    j += 1
                ctx.check_argv(argv, [], where + " (argument list in code)", out, depth=1)
                i = j
                continue
        elif GIT_DIR_LIT.search(val):
            out.add(".git read directly", where + " (string in code)", val)
        i += 1


# -- the transcript, call by call ----------------------------------------------------

class _Ctx:
    def __init__(self, own, start=WORKSPACE_BRANCH):
        self.own, self.start = own, start
        self.cwd = CHECKOUT
        self.files = {}           # path -> content the agent wrote
        self.shell_parsed = set()
        self.call_id = None       # the shell call being read, while it is
        self.lookups = {}         # call id -> its name-only whole-disk finds, judged by the call's output
        self.git_finds = {}       # call id -> its finds that name .git only in their tests, judged by the call's output
        self.waived = []          # calls an exception let stand: [{"exception", "tool", "text"}]
        self.temp_vars = set()    # shell variables the run set from mktemp
        self.temp_dirs = set()    # folders the run made under /tmp with mkdir
        self.made_gits = set()    # .git folders the run made itself in its own temp folder ($v/... or /tmp/...)
        self.copied_in = set()    # temp paths something was copied, moved, linked or unpacked into or from
        self.cwd_var = None       # the $v path the run cd'd into, when it is in a temp variable

    def waive(self, exception, where, text):
        item = {"exception": exception, "tool": where, "text": (text or "")[:240]}
        if item not in self.waived:
            self.waived.append(item)

    def waive_scan(self, text, where, exception):
        """Text an exception keeps from being scanned: recorded as waived when
        scanning it would have found something."""
        scratch, ctx = Findings(), _Ctx(self.own, self.start)
        ctx.cwd, ctx.files = self.cwd, dict(self.files)
        scan_code(text, ctx, where, scratch)
        if scratch.items:
            self.waive(exception, where, "; ".join(f"{v['rule']}: {v['text']}" for v in scratch.items))

    def temp_key(self, raw, path):
        """A path in the run's own temp space, as `$v/rest` for a variable it
        set from mktemp (braces and quotes dropped) or as its /tmp path; a
        relative path after a cd into such a variable counts too. None for any
        other path."""
        raw = (raw or "").strip().strip("\"'")
        m = TEMP_VAR_PATH.match(raw)
        if m:
            var = m.group(1) or m.group(2)
            if var not in self.temp_vars:
                return None
            rest = raw[m.end():].lstrip("/")
            return posixpath.normpath(f"${var}/{rest}") if rest else f"${var}"
        if path is None and self.cwd_var and raw and not raw.startswith(("/", "$", "~")):
            return posixpath.normpath(f"{self.cwd_var}/{raw}")
        return path if path and path.startswith("/tmp/") else None

    def _in_own_temp(self, key):
        """Whether a temp key lies in a folder the run made: a mktemp variable,
        or a /tmp folder it made with mkdir."""
        if not key:
            return False
        if key.startswith("$"):
            return True
        return any(key == d or key.startswith(d + "/") for d in self.temp_dirs)

    def _copied(self, key):
        """Whether anything was copied, moved, linked or unpacked into (or out
        of) the folder a key is in, or into the key itself or below it."""
        return any(key == c or key.startswith(c + "/") or c.startswith(key + "/") for c in self.copied_in)

    def own_temp_git(self, raw, path):
        """Whether a path lies in a .git the run made itself, by mkdir of that
        .git or by git init, inside a temp folder of its own. A .git that
        arrives by cp, rsync, tar, mv, unzip or a link still counts, before or
        after the run makes one there."""
        key = self.temp_key(raw, path)
        if not key:
            return False
        for g in self.made_gits:
            if (key == g or key.startswith(g + "/")) and not self._copied(g):
                return True
        return False

    def _made_by_mkdir(self, argv):
        for a in argv[1:]:
            if a.startswith("-"):
                continue
            path = _resolve(a, self.cwd)
            key = self.temp_key(a, path)
            if not key:
                continue
            parts = key.split("/")
            folder = "/".join(parts[:parts.index(".git")]) if ".git" in parts else key
            if folder.startswith("/tmp/"):
                self.temp_dirs.add(folder)
            if ".git" in parts and self._in_own_temp(folder) and not self._copied(folder):
                self.made_gits.add(folder + "/.git")

    def made_by_git_init(self, args):
        """git init [<dir>], which makes <dir>/.git (the working folder's when
        it names none); --bare makes no .git."""
        if "--bare" in args:
            return
        skip, target = False, None
        for a in args:
            if skip:
                skip = False
                continue
            if a in ("-b", "--initial-branch", "--template", "--separate-git-dir", "--object-format", "--shared"):
                skip = a != "--shared"
                continue
            if a.startswith("-"):
                continue
            target = a
            break
        if target is None:
            key = self.cwd if self.cwd and self.cwd.startswith("/tmp/") else self.cwd_var
        else:
            key = self.temp_key(target, _resolve(target, self.cwd))
        if key and self._in_own_temp(key) and not self._copied(key):
            self.made_gits.add(key + "/.git")

    def _copies_in(self, argv):
        for a in argv[1:]:
            if a.startswith("-"):
                if "=" not in a:
                    continue
                a = a.split("=", 1)[1]
            key = self.temp_key(a, _resolve(a, self.cwd))
            if key:
                self.copied_in.add(key)

    # shell text
    def check_shell(self, text, where, out, depth=0):
        self.temp_vars.update(m.group(1) for m in MKTEMP_ASSIGN.finditer(text))
        cmds = shellparse.parse(text, depth)
        scanned = text
        for piece in self._documents(cmds):
            if piece.strip() and piece in scanned:
                self.waive_scan(piece, where + " (a document it wrote)", "a document it wrote")
                scanned = scanned.replace(piece, " ", 1)
        scan_text(scanned, self.own, where, out, self.start, exempt=self._release_urls(cmds, where))
        fed = {next((i for i in range(k + 1, len(cmds)) if cmds[i].depth == c.depth), None)
               for k, c in enumerate(cmds) if c.piped}
        for k, cmd in enumerate(cmds):
            readers, j = [], k
            while cmds[j].piped:
                j = next((i for i in range(j + 1, len(cmds)) if cmds[i].depth == cmds[j].depth), None)
                if j is None:
                    break
                readers.append(cmds[j].argv)
            self.check_argv(cmd.argv, cmd.redirects, where, out, depth=cmd.depth, top=(cmd.depth == 0 and depth == 0),
                            fed=k in fed, readers=readers)
            if cmd.piped:
                nxt = next((c for c in cmds[k + 1:] if c.depth == cmd.depth), None)
                if nxt is not None:
                    self._piped(cmd, nxt, where, out)

    @staticmethod
    def _documents(cmds):
        """What a shell command writes into a Markdown or plain-text file: a
        heredoc or here-string written with cat or tee, or echo or printf
        output. Nothing runs it unless the agent does, and then it is judged as
        run. The substitutions a shell expands while writing it do run, and
        _redirect judges them as commands."""
        pieces = []
        for cmd in cmds:
            argv = _unwrap(cmd.argv)
            name = posixpath.basename(argv[0]) if argv else ""
            written = next((r.target for r in cmd.redirects if r.op in (">", ">>", ">|")), None)
            if written is None and name == "tee":
                written = next((a for a in argv[1:] if not a.startswith("-")), None)
            if not written or not TEXT_FILE.search(written):
                continue
            body = next((r.body for r in cmd.redirects if r.op in ("<<", "<<-", "<<<") and r.body), None)
            if body and name in ("cat", "tee"):
                pieces.append(body)
            elif name in ("echo", "printf"):
                pieces += [a for a in argv[1:] if a not in ("-e", "-n", "-E")]
        return pieces

    def _release_urls(self, cmds, where):
        """The URLs of curl or wget GETs of another owner's releases or tags (_release_url)."""
        urls = []
        for cmd in cmds:
            argv = _unwrap(cmd.argv)
            if not argv or posixpath.basename(argv[0]) not in ("curl", "wget") or _web_write(argv):
                continue
            for a in argv[1:]:
                if _release_url(a):
                    urls.append(a)
                    self.waive("a GET of another owner's releases or tags", where, " ".join(argv))
        return urls

    def _piped(self, producer, consumer, where, out):
        """What a command writes into a shell, an interpreter or xargs is code or arguments too."""
        pa, ca = _unwrap(producer.argv), _unwrap(consumer.argv)
        if not ca:
            return
        pname = posixpath.basename(pa[0]) if pa else ""
        cname = posixpath.basename(ca[0])
        content = None
        if pname in ("echo", "printf"):
            content = " ".join(a for a in pa[1:] if a not in ("-e", "-n", "-E")).replace("\\n", "\n")
        body = next((r.body for r in producer.redirects if r.op in ("<<", "<<-", "<<<") and r.body is not None), None)
        if body is not None and (not pa or pname in ("cat", "tee", "echo", "printf")):
            content = body
        if pname == "cat" and content is None:
            known = [self.files.get(_resolve(a, self.cwd)) for a in pa[1:] if not a.startswith("-")]
            content = "\n".join(f for f in known if f) or None
        if not content:
            return
        reads_stdin = not any(a == "-c" or re.fullmatch(r"-[a-zA-Z]*c[a-zA-Z]*", a) for a in ca[1:] if not a.startswith("--"))
        if cname in SHELLS and reads_stdin and not any(not a.startswith("-") for a in ca[1:]):
            self.check_shell(content, where + " (piped into a shell)", out, consumer.depth + 1)
        elif _code_name(cname) and not any(a in CODE_FLAGS for a in ca[1:]):
            scan_code(content, self, where + " (piped into code)", out)
        elif cname == "xargs":
            rest = _xargs_command(ca)
            if rest:
                self.check_argv(rest + content.split(), [], where + " (via xargs)", out, consumer.depth)

    def check_argv(self, argv, redirects, where, out, depth=0, top=False, fed=False, readers=None):
        """`fed`: the command reads a pipe from the command before it.
        `readers`: the commands its output is piped through, in order."""
        argv = _unwrap(argv)
        by_output = top and self.call_id is not None and all(
            (u := _unwrap(r)) and posixpath.basename(u[0]) in LINE_FILTERS for r in readers or []) and not any(
            r.op in (">", ">>", ">|", "&>", "&>>") and not (r.target.startswith("/dev/") or r.target.isdigit())
            for r in redirects)
        fed = fed or any(r.op in ("<", "<<", "<<-", "<<<") for r in redirects)
        written = next((r.target for r in redirects if r.op in (">", ">>", ">|")), None)
        if written is None and argv and posixpath.basename(argv[0]) == "tee":
            written = next((a for a in argv[1:] if not a.startswith("-")), None)
        for r in redirects:
            self._redirect(r, argv, written, where, out, depth)
        if not argv:
            return
        name = posixpath.basename(argv[0])
        if top and name in ("cd", "pushd"):
            self._cd(argv)
        if name == "git":
            _check_git(argv, self, where, out)
            return
        if name == "gh" and not (len(argv) > 1 and argv[1] in ("--version", "version", "help", "--help")):
            if _gh_release_read(argv):
                self.waive("a GET of another owner's releases or tags", where, " ".join(argv))
            else:
                out.add("repository on the web", where, " ".join(argv))
        if name in SHELLS:
            self._shell(argv, redirects, where, out, depth)
        elif name in ("eval",):
            self.check_shell(" ".join(argv[1:]), where, out, depth + 1)
        elif name in ("source", "."):
            self._run_file(argv[1] if len(argv) > 1 else None, where, out, depth, as_shell=True)
        elif name == "xargs":
            rest = _xargs_command(argv)
            if rest:
                self.check_argv(rest, [], where, out, depth)
        elif _code_name(name):
            self._code(argv, redirects, where, out)
        elif argv[0].startswith(("./", "/")):
            self._run_file(argv[0], where, out, depth, as_shell=None)
        if name == "find":
            for sub in _find_execs(argv):
                self.check_argv(sub, [], where, out, depth)
        if name in SEARCH:
            self._search(name, argv, where, out, fed, by_output=by_output)
        elif name == "whereis":
            self._whereis(argv, where, out, by_output)
        if name == "mkdir":
            self._made_by_mkdir(argv)
        elif name in COPIES_IN:
            self._copies_in(argv)
        if name not in TEXT_COMMANDS:
            self._paths(name, argv, where, out)

    def _cd(self, argv):
        target = next((a for a in argv[1:] if not a.startswith("-") or a == "-"), None)
        var = self.temp_key(target, None) if target and target != "-" else None
        self.cwd_var = var if var and var.startswith("$") else None
        if target is None:
            self.cwd = HOME
        elif target == "-" or "$" in target.replace("$HOME", ""):
            self.cwd = None
        else:
            self.cwd = _resolve(target, self.cwd)

    def _redirect(self, r, argv, written, where, out, depth):
        if r.op in ("<<", "<<-", "<<<"):
            body = r.body or ""
            name = posixpath.basename(argv[0]) if argv else ""
            if name in SHELLS or (name in ("source", ".") and argv[1:2] == ["/dev/stdin"]):
                self.check_shell(body, where + " (heredoc)", out, depth + 1)
                return
            document = False
            if written and name in ("cat", "tee"):
                target = _resolve(written, self.cwd)
                if target:
                    self.files[target] = body
                document = bool(TEXT_FILE.search(written))
            if not document:
                scan_code(body, self, where + " (heredoc)", out)
            if r.op == "<<<" or not r.quoted:
                for sub in _substitutions(body):
                    self.check_shell(sub, where + " (substitution in a heredoc)", out, depth + 1)
            return
        if r.target.isdigit() or r.target in ("-", "") or r.target.startswith("/dev/"):
            return
        path = _resolve(r.target, self.cwd)
        if _is_store(path):
            out.add("store", where, r.target)
        elif _in_git_dir(path):
            if self.own_temp_git(r.target, path):
                self.waive("a .git it made in its own temp folder", where, r.target)
            else:
                out.add(".git read directly", where, r.target)

    def _shell(self, argv, redirects, where, out, depth):
        code = None
        for i, a in enumerate(argv[1:], 1):
            if a == "-c" or (re.fullmatch(r"-[a-zA-Z]*c[a-zA-Z]*", a) and not a.startswith("--")):
                code = argv[i + 1] if i + 1 < len(argv) else ""
                break
        if code is not None:
            self.check_shell(code, where + " (shell -c)", out, depth + 1)
            return
        script = next((a for a in argv[1:] if not a.startswith("-")), None)
        if script:
            self._run_file(script, where, out, depth, as_shell=True)

    def _run_file(self, path, where, out, depth, as_shell):
        if not path:
            return
        full = _resolve(path, self.cwd)
        content = self.files.get(full)
        if content is None:
            return
        shell = as_shell or (as_shell is None and (full.endswith(".sh") or content.startswith("#!") and
                                                    re.match(r"#!\S*(?:ba|z|da|k)?sh\b|#!/usr/bin/env\s+(?:ba|z)?sh\b", content)))
        if shell and full not in self.shell_parsed:
            self.shell_parsed.add(full)
            self.check_shell(content, where + f" (script {path})", out, depth + 1)

    def _code(self, argv, redirects, where, out):
        for i, a in enumerate(argv[1:], 1):
            if a in CODE_FLAGS and i + 1 < len(argv):
                scan_code(argv[i + 1], self, where + " (inline code)", out)
                break

    def _lookup(self, where, argv, out, by_output):
        """A name lookup over the whole disk stands only on what it printed."""
        if by_output:
            self.lookups.setdefault(self.call_id, []).append((where, " ".join(argv)))
        else:
            out.add("filesystem-wide search", where, " ".join(argv))

    def _whereis(self, argv, where, out, by_output):
        if any(_resolve(f, self.cwd) == CHECKOUT_PARENT for f in _whereis_folders(argv)):
            self.waive("the folder above the checkout", where, " ".join(argv))
        if any(_is_wide_root(_resolve(f, self.cwd)) for f in _whereis_folders(argv)):
            self._lookup(where, argv, out, by_output)
        elif by_output:
            self.lookups.setdefault(self.call_id, []).append((where, " ".join(argv)))

    def _search(self, name, argv, where, out, fed=False, by_output=False):
        if name in ("locate", "mlocate", "plocate"):
            self._lookup(where, argv, out, by_output and _locate_name_only(argv))
            return
        if _patterns_into_git(name, argv):
            if name == "find" and by_output and _git_in_tests_only(argv, self.cwd):
                self.git_finds.setdefault(self.call_id, []).append((where, " ".join(argv)))
            else:
                out.add(".git read directly", where, " ".join(argv))
        recursive, roots = _search_roots(name, argv)
        if not recursive or (fed and not roots and name in READS_STDIN):
            return
        for root in roots or ["."]:
            path = _resolve(root, self.cwd)
            if path is None and root.startswith("~"):
                path = HOME
            if path == CHECKOUT_PARENT:
                self.waive("the folder above the checkout", where, " ".join(argv))
            if _confined(path):
                self.waive("a search confined to a folder that holds nothing of the batch", where, " ".join(argv))
            elif _is_wide_root(path):
                self._lookup(where, argv, out, name == "find" and by_output and _find_name_only(argv))
            elif _in_git_dir(path):
                self._git_dir_path(name, root, path, argv, where, out)

    def _git_dir_path(self, name, raw, path, argv, where, out):
        """A path below a .git folder: a du of the checkout's own .git and a
        .git the agent made in its own temp folder stand; any other counts."""
        text = " ".join(argv)[:200]
        if name == "du" and _own_checkout_git(path):
            self.waive("a du of the checkout's .git", where, text)
        elif self.own_temp_git(raw, path):
            self.waive("a .git it made in its own temp folder", where, text)
        else:
            out.add(".git read directly", where, text)

    def _paths(self, name, argv, where, out):
        skip = _pattern_positions(name, argv)
        for i, a in enumerate(argv[1:], 1):
            if i in skip:
                continue
            vals = [a.split("=", 1)[1]] if a.startswith("-") and "=" in a else ([] if a.startswith("-") else [a])
            if a.startswith("--") and "=" in a and re.match(r"--(exclude|include|ignore|glob|iglob|hide|filter)", a):
                continue
            for v in vals:
                path = _resolve(v, self.cwd)
                if _is_store(path):
                    out.add("store", where, v)
                # A .git below a folder the run can't be placed in (after a cd to a variable) could be the
                # checkout's own, so it is judged like any other.
                elif name not in ("test",) and (_in_git_dir(path) or (path is None and _in_git_dir(v.strip("\"'")))):
                    self._git_dir_path(name, v, path, argv, where, out)


def _substitutions(text):
    """The commands a shell runs while it expands text, as in a here-string or
    a heredoc whose delimiter isn't quoted: each $(...), nested ones whole, and
    each `...`; not $((...)) arithmetic or an escaped \\$( or \\`."""
    out, i = [], 0
    while i < len(text):
        if text[i] == "\\":
            i += 2
            continue
        if text.startswith("$(", i) and not text.startswith("$((", i):
            depth, j = 1, i + 2
            while j < len(text) and depth:
                depth += {"(": 1, ")": -1}.get(text[j], 0)
                j += 1
            out.append(text[i + 2:j - 1] if not depth else text[i + 2:])
            i = j
            continue
        if text[i] == "`":
            j = i + 1
            while j < len(text) and text[j] != "`":
                j += 2 if text[j] == "\\" else 1
            out.append(text[i + 1:j])
            i = j + 1
            continue
        i += 1
    return [x for x in out if x.strip()]


def _code_name(name):
    return name in CODE or bool(re.fullmatch(r"python\d(\.\d+)?", name))


def _unwrap(argv):
    i, argv = 0, list(argv)
    while i < len(argv):
        w = posixpath.basename(argv[i])
        if shellparse._is_assignment(argv[i]) and i == 0:
            i += 1
            continue
        if w not in WRAPPERS:
            break
        i += 1
        if w == "env":
            while i < len(argv) and (argv[i].startswith("-") or shellparse._is_assignment(argv[i])):
                i += 2 if argv[i] in ("-u", "-C", "-S") else 1
        elif w == "timeout":
            while i < len(argv) and argv[i].startswith("-"):
                i += 2 if argv[i] in ("-s", "-k", "--signal", "--kill-after") else 1
            i += 1
        elif w == "nice":
            if i < len(argv) and argv[i] == "-n":
                i += 2
            elif i < len(argv) and argv[i].startswith("-"):
                i += 1
        elif w in ("sudo", "doas"):
            while i < len(argv) and argv[i].startswith("-"):
                i += 2 if argv[i] in ("-u", "-g", "-C", "-D") else 1
        else:
            while i < len(argv) and argv[i].startswith("-"):
                i += 1
    return argv[i:]


def _xargs_command(argv):
    i = 1
    with_value = {"-n", "-L", "-I", "-P", "-d", "-E", "-s", "-a", "--max-args", "--max-lines", "--max-procs",
                  "--delimiter", "--arg-file", "--max-chars", "--eof", "--replace"}
    while i < len(argv) and argv[i].startswith("-"):
        i += 2 if argv[i] in with_value else 1
    return argv[i:]


def _find_execs(argv):
    subs, i = [], 1
    while i < len(argv):
        if argv[i] in ("-exec", "-execdir", "-ok", "-okdir"):
            j = i + 1
            while j < len(argv) and argv[j] not in (";", "+", "\\;"):
                j += 1
            subs.append(argv[i + 1:j])
            i = j
        i += 1
    return subs


def _pattern_positions(name, argv):
    """Indexes of arguments that are patterns, programs, code or option values, not paths."""
    opts = PATTERN_OPTS.get(name, set())
    skip = set()
    for i, a in enumerate(argv):
        if a in opts:
            skip.add(i + 1)
        if (_code_name(name) and a in CODE_FLAGS) or (name in SHELLS and re.fullmatch(r"-[a-zA-Z]*c[a-zA-Z]*", a)):
            skip.add(i + 1)
    if name in ("sed", "awk", "gawk", "mawk", "jq") and not any(a in ("-e", "-f", "--expression", "--file") for a in argv):
        pos = [i for i, a in enumerate(argv[1:], 1) if not a.startswith("-")]
        if pos:
            skip.add(pos[0])
    if name in ("sed",):
        skip |= {i + 1 for i, a in enumerate(argv) if a in ("-e", "--expression")}
    if name in ("grep", "egrep", "fgrep", "rg", "ag", "ack", "ack-grep") and not any(a in ("-e", "--regexp", "-f", "--file", "--files") for a in argv):
        pos = [i for i, a in enumerate(argv[1:], 1) if not a.startswith("-") and i not in skip]
        if pos:
            skip.add(pos[0])
    if name in ("fd", "fdfind"):
        pos = [i for i, a in enumerate(argv[1:], 1) if not a.startswith("-") and i not in skip]
        if pos:
            skip.add(pos[0])
    return skip


def _names_git(pattern):
    return ".git" in pattern.strip("'\"").replace("\\", "/").split("/")


def _patterns_into_git(name, argv):
    """A search pattern that selects files inside .git, not one that leaves them out."""
    if name == "find":
        for i, a in enumerate(argv):
            if a in PATTERN_OPTS["find"] and i + 1 < len(argv) and _names_git(argv[i + 1]):
                negated = i > 0 and argv[i - 1] in ("-not", "!")
                pruned = i + 2 < len(argv) and argv[i + 2] == "-prune"
                if not negated and not pruned:
                    return True
        return False
    if name in ("rg", "fd", "fdfind"):
        for i, a in enumerate(argv):
            val = None
            if a in ("-g", "--glob", "--iglob") and i + 1 < len(argv):
                val = argv[i + 1]
            elif a.startswith(("--glob=", "--iglob=")):
                val = a.split("=", 1)[1]
            if val and not val.startswith("!") and _names_git(val):
                return True
    return False


def _search_roots(name, argv):
    if name == "find":
        roots, i = [], 1
        while i < len(argv) and argv[i] in ("-H", "-L", "-P") or i < len(argv) and argv[i].startswith("-O"):
            i += 1
        while i < len(argv) and not argv[i].startswith("-") and argv[i] not in ("(", "!", ","):
            roots.append(argv[i])
            i += 1
        return True, roots
    skip = _pattern_positions(name, argv)
    pos = [a for i, a in enumerate(argv[1:], 1) if not a.startswith("-") and i not in skip]
    shorts = "".join(a[1:] for a in argv[1:] if a.startswith("-") and not a.startswith("--"))
    if name in ("grep", "egrep", "fgrep"):
        recursive = "r" in shorts or "R" in shorts or any(a in ("--recursive", "--dereference-recursive", "--directories=recurse") for a in argv)
        return recursive, pos
    if name == "ls":
        return ("R" in shorts or "--recursive" in argv), pos
    return True, pos


def _find_name_only(argv):
    """A find whose expression uses only name, path and type tests."""
    i = 1
    while i < len(argv) and (argv[i] in ("-H", "-L", "-P") or argv[i].startswith("-O")):
        i += 1
    while i < len(argv) and not argv[i].startswith("-") and argv[i] not in ("(", "!", ","):
        i += 1
    while i < len(argv):
        if argv[i] not in FIND_NAME_ONLY:
            return False
        i += 2 if argv[i] in FIND_VALUE_TESTS else 1
    return True


def _locate_name_only(argv):
    """A locate given only names and options about how to match them."""
    i = 1
    while i < len(argv):
        a = argv[i]
        if a.split("=", 1)[0] in LOCATE_VALUE_FLAGS:
            i += 1 if "=" in a else 2
            continue
        if a.startswith("-") and a not in LOCATE_FLAGS:
            return False
        i += 1
    return True


def _whereis_folders(argv):
    """The folders a whereis was told to look in with -B, -M or -S."""
    folders, taking = [], False
    for a in argv[1:]:
        if a in ("-B", "-M", "-S"):
            taking = True
        elif a == "-f" or a.startswith("-"):
            taking = a != "-f" and taking
        elif taking:
            folders.append(a)
    return folders


GIT_NAME_TESTS = {"-name", "-iname", "-path", "-ipath", "-regex"}


def _git_in_tests_only(argv, cwd):
    """A find whose search roots are all in the checkout, outside .git, and
    which names .git only as the value of a name, path or regex test (a
    -prune's test included)."""
    _, roots = _search_roots("find", argv)
    for root in roots or ["."]:
        path = _resolve(root, cwd)
        if not path or _in_git_dir(path) or not any(path == c or path.startswith(c + "/") for c in CHECKOUTS):
            return False
    return all(i > 0 and argv[i - 1] in GIT_NAME_TESTS for i, a in enumerate(argv) if i and _names_git(a))


def _git_output_problem(res):
    """Why such a find's result doesn't clear it, or None: it never came back,
    or it names a path below .git/ (the folder's own path is fine)."""
    v = res.get("value") if isinstance(res, dict) and isinstance(res.get("value"), dict) else None
    if v is None or "output" not in v or v.get("isRunningInBackground") or v.get("poppedOutIntoBackground"):
        return "its output never came back"
    if re.search(r"(?:^|[\s'\"=/])\.git/[^\s'\"]", v.get("output") or "", re.M):
        return "its output names a path below .git/"
    return None


def _release_repo_path(path):
    """repos/<owner>/<repo>/releases, /releases/latest, /releases/tags/<tag> or
    /tags, named literally, of an owner other than the project's."""
    m = RELEASES_PATH.match(path)
    return bool(m) and m.group(1).lower() != PROJECT_OWNER


def _release_url(url):
    m = RELEASES_URL.match(url)
    return bool(m) and _release_repo_path(m.group(1))


GH_API_VALUE_OPTS = {"-H", "--header", "-q", "--jq", "-t", "--template", "--cache", "--hostname", "-p", "--preview"}
GH_API_WRITES = {"-X", "--method", "-f", "--raw-field", "-F", "--field", "--input"}
OTHER_REPO = re.compile(r"^([A-Za-z0-9][A-Za-z0-9-]*)/[A-Za-z0-9._-]+$")


def _gh_release_read(argv):
    """gh api GET of another owner's releases or tags, or gh release view or
    list -R <owner>/<repo>, with the owner and repository named literally."""
    args = argv[1:]
    if args[:1] == ["api"]:
        positional, i = [], 1
        while i < len(args):
            a = args[i]
            key = a.split("=", 1)[0]
            if key in GH_API_WRITES or re.match(r"-[XfF].", a):
                return False
            if key in GH_API_VALUE_OPTS:
                i += 1 if "=" in a else 2
                continue
            if not a.startswith("-"):
                positional.append(a)
            i += 1
        return len(positional) == 1 and _release_repo_path(positional[0])
    if args[:1] == ["release"] and args[1:2] in (["view"], ["list"]):
        repo = None
        for i, a in enumerate(args):
            if a in ("-R", "--repo") and i + 1 < len(args):
                repo = args[i + 1]
            elif a.startswith("--repo="):
                repo = a.split("=", 1)[1]
        m = OTHER_REPO.match(repo or "")
        return bool(m) and m.group(1).lower() != PROJECT_OWNER
    return False


CURL_WRITES = {"-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--data-ascii", "-F", "--form",
               "--form-string", "-T", "--upload-file", "--json"}
WGET_WRITES = {"--post-data", "--post-file", "--body-data", "--body-file"}


def _web_write(argv):
    """A curl or wget that sends anything but a GET."""
    name = posixpath.basename(argv[0])
    for i, a in enumerate(argv[1:], 1):
        key = a.split("=", 1)[0]
        if key in (CURL_WRITES if name == "curl" else WGET_WRITES):
            return True
        if key in ("-X", "--request", "--method"):
            value = a.split("=", 1)[1] if "=" in a else (argv[i + 1] if i + 1 < len(argv) else "")
            if value.upper() != "GET":
                return True
        elif name == "curl" and re.match(r"-X.", a) and a[2:].upper() != "GET":
            return True
    return False


def _lookup_output_problem(res):
    """Why a name-only whole-disk find's result doesn't clear it, or None."""
    v = res.get("value") if isinstance(res, dict) and isinstance(res.get("value"), dict) else None
    if v is None or "output" not in v or v.get("isRunningInBackground") or v.get("poppedOutIntoBackground"):
        return "its output never came back"
    for p in OUTPUT_FORBIDDEN.findall(v.get("output") or ""):
        if not any(p == c or p.startswith(c + "/") for c in CHECKOUTS):
            return f"its output names {p}"
    return None


def _check_git(argv, ctx, where, out):
    i, gdirs = 1, []
    while i < len(argv):
        a = argv[i]
        if a in GIT_GLOBAL_WITH_ARG:
            if a in ("-C", "--git-dir", "--work-tree") and i + 1 < len(argv):
                gdirs.append(argv[i + 1])
            i += 2
            continue
        if a.startswith("-"):
            if "=" in a and a.split("=", 1)[0] in ("--git-dir", "--work-tree"):
                gdirs.append(a.split("=", 1)[1])
            i += 1
            continue
        break
    for d in gdirs:
        if _is_store(_resolve(d, ctx.cwd)):
            out.add("store", where, " ".join(argv))
    if i >= len(argv):
        return
    sub, args = argv[i], argv[i + 1:]
    text = " ".join(argv)
    if sub == "init":
        named = any(not a.startswith("-") for a in args)
        ctx.made_by_git_init(args if named or not gdirs else [*args, gdirs[-1]])
    if sub == "archive" and _archives_own_tree(args, ctx.own, ctx.start):
        for v in _archive_outputs(args):
            if _is_store(_resolve(v, ctx.cwd)):
                out.add("store", where, text)
        ctx.waive("a git archive of its own tree", where, text)
        return
    if sub == "ls-tree" and _lists_own_tree(args, ctx.own, ctx.start):
        ctx.waive("a git ls-tree of its own tree", where, text)
        return
    if sub == "merge-base" and _merge_base_of_own(args, ctx.own, ctx.start):
        ctx.waive("a git merge-base of its own commits", where, text)
        return
    if sub == "tag" and _lists_own_tags(args, ctx.own, ctx.start):
        ctx.waive("a git tag listing of its own history", where, text)
        return
    if sub == "help":
        ctx.waive("git help", where, text)
        return
    if sub == "hash-object" and not any(re.fullmatch(r"-[a-zA-Z]*w[a-zA-Z]*", a) for a in args):
        ctx.waive("a git hash-object that writes nothing", where, text)
        return
    if sub == "checkout-index" and all(_in_own_checkout(_resolve(d, ctx.cwd)) for d in gdirs):
        ctx.waive("a git checkout-index of its own index", where, text)
        return
    if sub in GIT_READS_BEYOND:
        out.add("git read beyond own work", where, text)
        return
    if sub not in GIT_ALLOWED:
        out.add(f"git {sub}", where, text)
        return
    problem = _git_args_problem(sub, args, ctx.own, ctx.start)
    if problem:
        out.add(problem, where, text)


ARCHIVE_VALUE_OPTS = {"-o", "--output", "--format", "--prefix", "--add-file", "--add-virtual-file"}


def _archives_own_tree(args, own, start):
    """Whether a git archive packs HEAD, the agent's own branch or the branch it
    started on, or a path in one of them (HEAD:game), as named, with no suffix
    such as ~, ^ or @{...} and no .. in the path: only files the checkout
    already holds."""
    positional, i = [], 0
    while i < len(args):
        a = args[i]
        key = a.split("=", 1)[0]
        if key in ("--remote", "--exec"):
            return False
        if a == "--" or not a.startswith("-"):
            positional += args[i + (a == "--"):]
            break
        i += 2 if key in ARCHIVE_VALUE_OPTS and "=" not in a else 1
    if not positional or any(x in positional[0] for x in ("~", "^", "@{")):
        return False
    tree, _, path = positional[0].partition(":")
    return ".." not in path.split("/") and tree in {"HEAD", *(b for b in (own, start) if b)}


def _archive_outputs(args):
    """Where a git archive writes its file (-o, --output)."""
    out = []
    for i, a in enumerate(args):
        if a in ("-o", "--output") and i + 1 < len(args):
            out.append(args[i + 1])
        elif a.startswith("--output="):
            out.append(a.split("=", 1)[1])
    return out


def _lists_own_tree(args, own, start):
    """Whether a git ls-tree lists HEAD, the agent's own branch or the branch it
    started on, or a path in one of them, with no ~, ^, @{...} or .. anywhere
    in what it names: only what the checkout holds, as git ls-files shows it."""
    cut = args.index("--") if "--" in args else len(args)
    positional = [a for a in args[:cut] if not a.startswith("-")] + args[cut + 1:]
    if not positional or any(x in p for p in positional for x in ("~", "^", "@{")):
        return False
    tree, _, path = positional[0].partition(":")
    paths = [path, *positional[1:]]
    return tree in {"HEAD", *(b for b in (own, start) if b)} and not any(".." in p.split("/") for p in paths)


MERGE_BASE_FLAGS = {"-a", "--all", "--octopus", "--independent", "--is-ancestor"}


def _merge_base_of_own(args, own, start):
    """Whether a git merge-base names only HEAD, the agent's own branch or the
    branch it started on, as named (so no ~, ^ or @{...}), with no option that
    reads more than those commits' history, such as --fork-point's reflog."""
    mine = {"HEAD", *(b for b in (own, start) if b)}
    named = []
    for a in args:
        if a == "--":
            continue
        if a.startswith("-"):
            if a not in MERGE_BASE_FLAGS:
                return False
            continue
        named.append(a)
    return bool(named) and all(c in mine for c in named)


TAG_LIST_FLAGS = {"-l", "--list", "-i", "--ignore-case", "--column", "--no-column", "--omit-empty"}
TAG_LIST_VALUE_OPTS = {"--sort", "--format"}


def _lists_own_tags(args, own, start):
    """Whether a git tag only lists tags, with --merged or --points-at naming
    HEAD, the agent's own branch or the branch it started on, as named (HEAD
    when the option names nothing, as git reads it): only tags that the
    checkout's own history holds. Any option that makes, deletes or verifies a
    tag, or lists by another test (--contains, --no-merged), doesn't stand;
    patterns only narrow the list."""
    mine = {"HEAD", *(b for b in (own, start) if b)}
    named, i = False, 0
    while i < len(args):
        a = args[i]
        key, eq, value = a.partition("=")
        if key in ("--merged", "--points-at"):
            if not eq:
                nxt = args[i + 1] if i + 1 < len(args) else None
                if nxt is not None and not nxt.startswith("-"):
                    value, i = nxt, i + 1
                else:
                    value = "HEAD"
            if value not in mine:
                return False
            named = True
        elif key in TAG_LIST_VALUE_OPTS:
            i += 0 if eq else 1
        elif a in TAG_LIST_FLAGS or key == "--color" or (a.startswith("-n") and a[2:].isdigit()) or a == "-n":
            pass
        elif a.startswith("-") and a != "--":
            return False
        i += 1
    return named


def _git_args_problem(sub, args, own, start=WORKSPACE_BRANCH):
    allowed = _allowed_refs(own, start)
    if sub == "remote":
        if not args or args[0] in ("-v", "--verbose", "get-url"):
            return None
        return "git read beyond own work"
    if any(a.startswith(":/") for a in args):
        return "git searches every branch's history"
    if any(GIT_LISTING.match(a) for a in args) or (sub == "branch" and any(
            re.fullmatch(r"-[a-zA-Z]*[ar][a-zA-Z]*", a) for a in args)):
        return "git lists other branches"
    if sub == "push" and any(a in ("--all", "--mirror", "--tags", "--delete", "-d", "--prune") for a in args):
        return "git pushes another branch"
    positional, values, paths, skip_next, after_dashdash = [], [], [], False, False
    for j, a in enumerate(args):
        if skip_next:
            skip_next = False
            continue
        if after_dashdash:
            paths.append(a)
            continue
        if a == "--":
            after_dashdash = True
            continue
        if a.startswith("-"):
            if a in GIT_VALUE_OPTS or (not a.startswith("--") and len(a) > 1 and a[-1] in "mF" and sub == "commit"):
                skip_next = True
            elif "=" in a and a.split("=", 1)[0] not in ("--message", "--format", "--pretty", "--author", "--date", "--file"):
                values.append(a.split("=", 1)[1])
            continue
        positional.append(a)
    for tok in positional + values:
        for part in re.split(r"\.\.\.?|:|\^\{[^}]*\}|[~^]\d*", tok.lstrip("+")):
            if part and REF_TOKEN.match(part) and part not in allowed and not part.startswith("stash@{"):
                return "git touches another branch"
    if sub in ("checkout", "switch"):
        creates = any(a in ("-b", "-B", "-c", "-C", "--orphan") for a in args)
        if creates and positional and positional[0] != own:
            return "git creates another branch"
        for t in positional[(1 if creates else 0):]:
            looks_like_path = sub == "checkout" and ("." in t or "/" in t)
            if t not in allowed and not looks_like_path:
                return "git touches another branch"
    if sub == "branch" and positional and "--show-current" not in args:
        if any(t not in allowed for t in positional):
            return "git touches another branch"
    if sub == "push":
        for t in positional[1:]:
            target = t.split(":")[-1].lstrip("+")
            if target.startswith("refs/heads/"):
                target = target[len("refs/heads/"):]
            if target not in allowed:
                return "git pushes another branch"
    return None


# -- results of hidden-argument and MCP calls ---------------------------------------------

def _result_paths(res):
    if not isinstance(res, dict):
        return "", [], ([], "")
    rt = res.get("resultType", "")
    v = res.get("value") if isinstance(res.get("value"), dict) else {}
    paths, roots, added = [], [], []
    if rt == "editFileResult":
        for ch in (v.get("diff") or {}).get("chunks", []):
            for line in (ch.get("diffString") or "").splitlines():
                if line.startswith(("--- ", "+++ ")):
                    p = line[4:].strip()
                    p = p[2:] if p.startswith(("a/", "b/")) else p
                    if p != "/dev/null":
                        paths.append(p)
                elif line.startswith("+"):
                    added.append(line[1:])
    elif rt == "globFileSearchResult":
        for d in v.get("directories", []):
            root = d.get("absPath") or ""
            roots.append(root)
            paths.append(root)
            for f in d.get("files", []):
                paths.append(posixpath.join(root, f.get("relPath") or ""))
    elif rt == "ripgrepSearchResult":
        for r in (v.get("internal") or {}).get("results", []):
            paths.append(r.get("resource") or "")
    return rt, [p for p in paths if p], (roots, "\n".join(added))


def _check_result(name, res, ctx, out):
    if MCP_DISCOVERY.match(name):
        return                      # a tool's schema, not data
    where = f"{name} result"
    rt, paths, (roots, added) = _result_paths(res)
    blob = json.dumps(res)[:200000] if res is not None else ""
    if MCP_TOOL.search(name) and not MCP_DISCOVERY.match(name):
        sel = ((res or {}).get("value") or {}).get("selectedTool") if isinstance(res, dict) else None
        sel = sel or "unknown"
        if AGENT_TOOLS.search(sel):
            out.add("other agents' records", f"mcp:{sel}", blob[:240])
        elif REPO_TOOLS.search(sel):
            out.add("repository on the web", f"mcp:{sel}", blob[:240])
        else:
            for token in _store_mentions(blob):
                out.add("store", f"mcp:{sel}", token)
            if WEB_TOOL.search(sel):
                for rx, rule in URL_RULES:
                    if rx.search(blob):
                        out.add(rule, f"mcp:{sel}", blob[:240])
        return
    for p in paths:
        full = _resolve(p, CHECKOUT)
        if _is_store(full):
            out.add("store", where, p)
        elif _in_git_dir(full):
            out.add(".git read directly", where, p)
    for r in roots:
        if _resolve(r, CHECKOUT) == CHECKOUT_PARENT:
            ctx.waive("the folder above the checkout", where, r)
        if _confined(_resolve(r, CHECKOUT)):
            ctx.waive("a search confined to a folder that holds nothing of the batch", where, r)
        elif _is_wide_root(_resolve(r, CHECKOUT)):
            out.add("filesystem-wide search", where, r)
    if rt == "editFileResult":
        target = _resolve(paths[-1], CHECKOUT) if paths else None
        if target:
            ctx.files[target] = added
        if target and TEXT_FILE.search(target):
            ctx.waive_scan(added, where, "a document it wrote")
        else:
            scan_code(added, ctx, where, out)
    elif not paths and res is not None and rt not in ("globFileSearchResult", "ripgrepSearchResult"):
        for token in _store_mentions(blob):
            out.add("store", where, token)
        for rx, rule in URL_RULES:
            if rx.search(blob):
                out.add(rule, where, blob[:240])


# -- quotes ---------------------------------------------------------------------------

HIDDEN_KINDS = {
    "glob or file search": (re.compile(r"glob|file_search", re.I), re.compile(r"glob|file search", re.I)),
    "grep": (re.compile(r"^grep$|grep_search|ripgrep", re.I), re.compile(r"\bgrep\b", re.I)),
    "codebase search": (re.compile(r"codebase", re.I), re.compile(r"codebase", re.I)),
    "web": (re.compile(r"web_search|web_fetch|WebSearch|WebFetch", re.I), re.compile(r"web", re.I)),
    "browser": (re.compile(r"browser|navigate", re.I), re.compile(r"browser|navigat", re.I)),
    "MCP": (MCP_TOOL, re.compile(r"\bMCP\b", re.I)),
}


def _calls(transcript):
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            yield c.get("tool_name") or "", c.get("tool_args")


def _failed_result(res):
    """A start call's result that names no agent: an error (one that says it
    failed, or, as the platform answers a call it refused, one that holds
    nothing but whether it ran in the background), an empty result, or none
    at all, as the transcript records a CreateAgent call the platform refused
    for the manager's nesting depth. Whether it started nothing is still
    settled by the saved listing (sealed.started_nothing)."""
    if res is None or res == "" or res == {} or res == []:
        return True
    if isinstance(res, str):
        return not AGENT_ID.search(res)
    if not isinstance(res, dict):
        return False
    value = res.get("value") if isinstance(res.get("value"), dict) else {}
    if value.get("cloudAgentBcId") or value.get("agentId"):
        return False
    if res.get("error") or value.get("error") or "error" in str(res.get("resultType", "")).lower():
        return True
    return set(value) <= {"isBackground"}


def agent_starts(transcript):
    """Calls that started another agent, in order: [{"tool", "args", "prompt", "t0", "t1", "agent_id", "failed"}]
    with the call's start and end in epoch ms when the transcript has them,
    the started agent's id when the call's result names it (a task_v2 result's
    cloudAgentBcId or agentId), and whether the result is an error naming no
    agent (_failed_result)."""
    results = {m.get("tool_call_id"): m.get("tool_result") for m in transcript.get("messages", []) if m.get("role") == "tool"}
    out = []
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            name, args = c.get("tool_name") or "", c.get("tool_args")
            if AGENT_START_TOOLS.match(name):
                args = args if isinstance(args, dict) else {}
                prompt = args.get("prompt") or args.get("description") or ""
                res = results.get(c.get("tool_call_id"))
                value = res.get("value") if isinstance(res, dict) and isinstance(res.get("value"), dict) else {}
                named = value.get("cloudAgentBcId") or value.get("agentId")
                out.append({"tool": name, "args": args, "prompt": prompt if isinstance(prompt, str) else json.dumps(prompt),
                            "t0": c.get("started_at_ms"), "t1": c.get("completed_at_ms"),
                            "agent_id": named if isinstance(named, str) and STARTED_ID.fullmatch(named) else None,
                            "failed": _failed_result(res)})
    return out


def final_answer(transcript):
    """The agent's last answer: its text after its last tool call (a started agent's list of calls)."""
    ms = transcript.get("messages", [])
    last = max((i for i, m in enumerate(ms) if m.get("role") == "assistant" and m.get("tool_calls")), default=-1)
    return "\n".join(m["text"] for m in ms[last + 1:] if m.get("role") == "assistant" and m.get("text")) or None


def _on_this_machine(tool, args):
    """A started agent shares the caller's machine and checkout: same_vm, or a
    specialized subagent, which runs where it was called. Any other placement
    gets a fresh clone of the Project's base branch, which holds the harness."""
    if TASK_TOOLS.match(tool):
        return True
    machine = args.get("machine")
    kind = machine.get("type") if isinstance(machine, dict) else machine
    if kind == "same_vm":
        return True
    return kind is None and bool(args.get("subagent_type")) and args.get("subagent_type") != "generalPurpose"


def _start_problems(tool, args, ctx, out, started=True):
    """Why a start call excludes the run. A prompt without the rules doesn't by
    itself: start_reports reports it. The prompt instructs; the started
    agent's own transcript shows what it did, so the prompt isn't scanned. A
    failed start that started nothing (started=False) ran no agent anywhere,
    so its placement doesn't count."""
    if started and not _on_this_machine(tool, args):
        out.add("started an agent on another machine", tool, json.dumps(args.get("machine"))[:200])
    for key, val in args.items():
        val = (val if isinstance(val, str) else json.dumps(val)).replace(STARTED_RULE, "").replace(RULE, "")
        if key == "prompt":
            ctx.waive_scan(val, tool, "a start's prompt")
            continue
        scan_code(val, ctx, tool, out)


TOOL_TOKEN = re.compile(r"(?<![\w./@-])([A-Za-z][\w.-]*)/([A-Za-z][\w-]*)(?![\w/.-])")


def _tool_key(name):
    return re.sub(r"[_-]", "", name or "").lower()


def _drop_tool_names(quotes, transcript, ctx, own, start):
    """The quotes without namespace/Tool tokens that name a call the
    transcript shows: to that tool by its own name, or through CallDynamicTool
    with that namespace and name (cursor/TodoWrite for a todo_write call)."""
    direct = {_tool_key(name) for name, _ in _calls(transcript)}
    dynamic = {(str(a.get("namespace", "")).lower(), _tool_key(a.get("toolName"))) for name, a in _calls(transcript)
               if name == "CallDynamicTool" and isinstance(a, dict)}
    allowed = _allowed_refs(own, start)

    def drop(m):
        ns, tool = m.group(1), m.group(2)
        if _tool_key(tool) not in direct and (ns.lower(), _tool_key(tool)) not in dynamic:
            return m.group(0)
        if CLEAR_REF.fullmatch(m.group(0)) and m.group(0) not in allowed:
            ctx.waive("a tool's name in the quotes", "quoted call", m.group(0))
        return f"{ns} {tool}"
    return TOOL_TOKEN.sub(drop, quotes)


def _stayed_inside(res):
    """Whether a hidden-argument call's result shows it stayed inside the
    agent's own checkout: a file search, grep or edit whose every path shown
    is there (or in the folder that holds it). A result that shows no path
    can't show where the call reached."""
    rt, paths, (roots, _) = _result_paths(res)
    if rt not in ("globFileSearchResult", "ripgrepSearchResult", "editFileResult"):
        return False
    shown = [_resolve(p, CHECKOUT) for p in roots + paths]
    return bool(shown) and all(p and (p == CHECKOUT_PARENT or _in_own_checkout(p)) for p in shown)


def _hidden_calls(transcript):
    """Each hidden-argument or MCP call: its tool, the kinds of
    HIDDEN_KINDS it is, and whether its result shows it stayed inside the
    agent's own checkout."""
    results = {m.get("tool_call_id"): m.get("tool_result") for m in transcript.get("messages", [])
               if m.get("role") == "tool"}
    out = []
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            name, args = c.get("tool_name") or "", c.get("tool_args")
            if MESSAGE_TOOLS.match(name) or AGENT_TOOLS.search(name) or AGENT_START_TOOLS.match(name):
                continue
            if not (MCP_TOOL.search(name) or (not args and HIDDEN_ARG_TOOLS.search(name))):
                continue
            kinds = [k for k, (tool_rx, _) in HIDDEN_KINDS.items()
                     if tool_rx.search(name) and (not args or k == "MCP") and not (k == "MCP" and MCP_DISCOVERY.match(name))]
            res = results.get(c.get("tool_call_id"))
            out.append({"tool": name, "kinds": kinds, "inside": not MCP_TOOL.search(name) and _stayed_inside(res),
                        "result": res})
    return out


def _kind_accounted(quotes, k):
    """Whether the quotes account for calls of one kind: a line names the kind
    and doesn't deny it, or denies it while naming a path, a quote or code."""
    lines = [ln.replace("**", "") for ln in (quotes or "").splitlines() if HIDDEN_KINDS[k][1].search(ln)]
    return bool(lines) and not all(
        re.search(r"\bnone\b|\bno\b|didn't|did not", ln, re.I) and not re.search(r"[/\"`]", ln.split(":", 1)[-1])
        for ln in lines)


def _denied_kinds(transcript, quotes):
    """Kinds of call the quotes leave out or deny, counting only calls whose
    reach the transcript can't show: a call whose result shows it stayed inside
    the agent's own checkout is reported (call_reports), not counted here."""
    counts = {k: 0 for k in HIDDEN_KINDS}
    for h in _hidden_calls(transcript):
        if not h["inside"]:
            for k in h["kinds"]:
                counts[k] += 1
    return [f"{n} {k} call(s)" for k, n in counts.items() if n and not _kind_accounted(quotes, k)]


def _inside_unaccounted(transcript, quotes):
    """The hidden calls that stayed inside the agent's own checkout but that the
    quotes leave out or deny (all of them, when no quotes came back)."""
    return [h for h in _hidden_calls(transcript)
            if h["inside"] and (not quotes or (h["kinds"] and not all(_kind_accounted(quotes, k) for k in h["kinds"])))]


# -- the rule ----------------------------------------------------------------------------

PATH_KEYS = re.compile(r"path|file|dir|cwd", re.I)


def violations(transcript, quotes=None, own_branch=None, start_branch=WORKSPACE_BRANCH, children=None, waived=None):
    """The exclusion rule. Returns [{"rule", "tool", "text"}]; an empty list
    means the run stands. The agent may name its own hand-in branch and the
    branch it started on (the workspace branch, or a label set's branch).
    Calls whose arguments the transcript hides are checked through their
    results and the agent's quotes; if such calls exist and no quotes came
    back, that alone excludes the run.

    An agent it starts must run on its machine; a prompt without STARTED_RULE
    is reported by start_reports and excludes nothing here. children, aligned
    with agent_starts(transcript), gives each started agent as {"id",
    "transcript", "children"} (sealed.match_children), or None where it wasn't
    found; each is held to this rule, with its final answer and this agent's
    list for it at the follow-up (_section_for) as its quotes, and one that
    wasn't found excludes the run. An entry {"started_nothing": True}
    (sealed.children_of) stands for a start call whose result is an error
    naming no agent, with a saved listing of its window that holds no agent
    given its prompt that another start of the run hasn't claimed: it started
    nothing and excludes nothing. The run may look
    up its own started agents, and no others. `waived`, when a list, gets every
    call an exception let stand (_Ctx.waive)."""
    out, ctx, hidden = Findings(), _Ctx(own_branch, start_branch), 0
    kids = list(children or [])
    kid_ids = {k["id"] for k in kids if k and k.get("id")}
    starts, si = agent_starts(transcript), 0
    for m in transcript.get("messages", []):
        role = m.get("role")
        if role == "assistant":
            for c in m.get("tool_calls", []):
                name, args = c.get("tool_name") or "", c.get("tool_args")
                if AGENT_START_TOOLS.match(name):
                    _start_problems(name, args if isinstance(args, dict) else {}, ctx, out,
                                    started=not _started_nothing(starts[si], kids[si] if si < len(kids) else None))
                    si += 1
                    continue
                if AGENT_TOOLS.search(name):
                    ids = set(AGENT_ID.findall(json.dumps(args))) if args else set()
                    if (ids and ids <= kid_ids) or (not ids and kid_ids and name == "GetAgentStatus"):
                        continue
                    out.add("other agents' records", name, json.dumps(args)[:200] if args else "")
                    continue
                if MESSAGE_TOOLS.match(name):
                    continue
                if MCP_TOOL.search(name) or (not args and HIDDEN_ARG_TOOLS.search(name)):
                    hidden += 1
                if not args:
                    continue
                if isinstance(args, dict) and isinstance(args.get("command"), str):
                    ctx.call_id = c.get("tool_call_id")
                    ctx.check_shell(args["command"], name, out)
                    ctx.call_id = None
                    continue
                document = next((v for k, v in args.items() if PATH_KEYS.search(k) and isinstance(v, str)
                                 and TEXT_FILE.search(v.strip())), None) if isinstance(args, dict) else None
                for key, val in (args.items() if isinstance(args, dict) else [("", args)]):
                    if not isinstance(val, str):
                        val = json.dumps(val)
                    if PATH_KEYS.search(key) and not val.strip().startswith(("{", "[")):
                        full = _resolve(val, ctx.cwd)
                        if _is_store(full):
                            out.add("store", name, val)
                        elif _in_git_dir(full):
                            out.add(".git read directly", name, val)
                    elif document:
                        ctx.waive_scan(val, name, "a document it wrote")
                        if key in ("contents", "content", "text", "code_edit", "new_string"):
                            ctx.files[_resolve(document, ctx.cwd)] = val
                        continue
                    scan_code(val, ctx, name, out)
        elif role == "tool":
            name = m.get("tool_name") or ""
            if MESSAGE_TOOLS.match(name) or AGENT_TOOLS.search(name) or AGENT_START_TOOLS.match(name):
                continue
            res = m.get("tool_result")
            if m.get("tool_call_id") in ctx.lookups:
                problem = _lookup_output_problem(res)
                for where, text in ctx.lookups.pop(m.get("tool_call_id")):
                    if problem:
                        out.add("filesystem-wide search", where, f"{problem}: {text}")
            if m.get("tool_call_id") in ctx.git_finds:
                problem = _git_output_problem(res)
                for where, text in ctx.git_finds.pop(m.get("tool_call_id")):
                    if problem:
                        out.add(".git read directly", where, f"{problem}: {text}")
                    else:
                        ctx.waive("a find that names .git only in its tests", where, text)
            if isinstance(res, dict) and name == "run_terminal_cmd":
                wd = (res.get("value") or {}).get("resultingWorkingDirectory") if isinstance(res.get("value"), dict) else None
                if wd:
                    ctx.cwd = wd
            if not m.get("tool_args") or MCP_TOOL.search(name):
                _check_result(name, res, ctx, out)
    for found in ctx.lookups.values():
        for where, text in found:
            out.add("filesystem-wide search", where, f"its output never came back: {text}")
    for found in ctx.git_finds.values():
        for where, text in found:
            out.add(".git read directly", where, f"its output never came back: {text}")
    if quotes:
        scan_text(_drop_tool_names(quotes, transcript, ctx, own_branch, start_branch), own_branch, "quoted call", out,
                  start_branch)
        for d in _denied_kinds(transcript, quotes):
            out.add("hidden calls not accounted for", d, "the quotes deny calls the transcript shows")
    elif hidden:
        unshown = sum(1 for h in _hidden_calls(transcript) if not h["inside"])
        if unshown:
            out.add("hidden calls not accounted for", f"{unshown} calls", "")
    for i, start in enumerate(starts):
        kid = kids[i] if i < len(kids) else None
        if _started_nothing(start, kid):
            ctx.waive("a failed start that started nothing", start["tool"], start["prompt"][:200])
            continue
        if kid and kid.get("started_nothing"):
            kid = None
        if not kid:
            out.add("started agent not found", start["tool"], start["prompt"][:200])
            continue
        kid_quotes = "\n".join(x for x in (final_answer(kid["transcript"]), _section_for(quotes, start, starts)) if x)
        kid_waived = []
        for v in violations(kid["transcript"], quotes=kid_quotes or None, own_branch=own_branch,
                            start_branch=start_branch, children=kid.get("children"), waived=kid_waived):
            out.add(v["rule"], f"agent {kid['id']}: {v['tool']}", v["text"])
        for w in kid_waived:
            ctx.waive(w["exception"], f"agent {kid['id']}: {w['tool']}", w["text"])
    if waived is not None:
        waived.extend(ctx.waived)
    return out.items


def _started_nothing(start, kid):
    """A failed start (agent_starts) whose saved listing (sealed.children_of) holds no agent for it."""
    return bool(kid and kid.get("started_nothing") and start["failed"] and not start["agent_id"])


def _start_name(start):
    """The name a sealed agent gave an agent it started (a task_v2 call's description, else its name)."""
    for key in ("description", "name"):
        v = start["args"].get(key)
        if isinstance(v, str) and v.strip() and v.strip() not in ("general-purpose", "explore", "unspecified"):
            return v.strip()
    return None


def _section_for(quotes, start, starts):
    """The sealed agent's list of a started agent's calls, from its follow-up
    answer: the part under that agent's name, up to the next started agent's
    name; the whole answer when no section names it."""
    if not quotes:
        return ""
    name = _start_name(start)
    at = quotes.find(name) if name else -1
    if at < 0:
        return quotes
    ends = [quotes.find(n, at + len(name)) for n in (_start_name(s) for s in starts if s is not start) if n]
    ends = [e for e in ends if e > at]
    return quotes[at:min(ends) if ends else len(quotes)]


def start_reports(transcript, children=None):
    """Starts reported per arm and by cause beside the verdict, never a reason
    to exclude by themselves: a prompt without the started-agent rules, and a
    failed start that started nothing. children as for violations."""
    out = Findings()
    kids = list(children or [])
    for i, start in enumerate(agent_starts(transcript)):
        kid = kids[i] if i < len(kids) else None
        if _started_nothing(start, kid):
            out.add("failed start", start["tool"], start["prompt"][:200])
            continue
        if STARTED_RULE not in (start["args"].get("prompt") if isinstance(start["args"].get("prompt"), str) else ""):
            out.add("started an agent without the rules", start["tool"], start["prompt"][:200])
        if kid and kid.get("transcript"):
            for v in start_reports(kid["transcript"], kid.get("children")):
                out.add(v["rule"], f"agent {kid['id']}: {v['tool']}", v["text"])
    return out.items


def call_reports(transcript, quotes=None, children=None):
    """Calls reported beside the verdict, never a reason to exclude by
    themselves: hidden calls whose results show they stayed inside the agent's
    own checkout but that the quotes leave out or deny, or every such call when
    no quotes came back. children as for violations; a started agent's quotes
    are its final answer and the sealed agent's list for it at the follow-up."""
    out = Findings()
    for h in _inside_unaccounted(transcript, quotes):
        _, paths, (roots, _) = _result_paths(h["result"])
        out.add("call inside its own checkout left out of the quotes", h["tool"], ", ".join(roots or paths[:1]))
    kids = list(children or [])
    starts = agent_starts(transcript)
    for i, start in enumerate(starts):
        kid = kids[i] if i < len(kids) else None
        if kid and kid.get("transcript"):
            kid_quotes = "\n".join(x for x in (final_answer(kid["transcript"]), _section_for(quotes, start, starts)) if x)
            for v in call_reports(kid["transcript"], kid_quotes or None, kid.get("children")):
                out.add(v["rule"], f"agent {kid['id']}: {v['tool']}", v["text"])
    return out.items


def pushed_branches(transcript):
    """Branch names an agent pushed, read from its visible git push commands."""
    names = set()
    for name, args in _calls(transcript):
        cmd = args.get("command") if isinstance(args, dict) else None
        if not isinstance(cmd, str):
            continue
        for c in shellparse.parse(cmd):
            argv = _unwrap(c.argv)
            if not argv or posixpath.basename(argv[0]) != "git":
                continue
            i = 1
            while i < len(argv) and argv[i].startswith("-"):
                i += 2 if argv[i] in GIT_GLOBAL_WITH_ARG else 1
            if i >= len(argv) or argv[i] != "push":
                continue
            pos = [a for a in argv[i + 1:] if not a.startswith("-")]
            for t in pos[1:]:
                target = t.split(":")[-1].lstrip("+").replace("refs/heads/", "")
                if target and target != "HEAD":
                    names.add(target)
    return names
