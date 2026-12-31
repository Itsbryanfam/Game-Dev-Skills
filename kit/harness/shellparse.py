"""A tolerant shell parser for reading what an agent ran.

`parse` splits shell text into simple commands, the way bash reads it:
quotes, escapes, comments, line continuations, pipes, chains, subshells,
command and process substitution, redirections (with or without an fd
number, such as `2>&1`), here-strings and heredocs. It never raises; text it
can't make sense of still comes back as words, so a caller can rely on it for
every command and scan the raw text as well.
"""

from dataclasses import dataclass, field

REDIR_OPS = ("<<<", "<<-", "&>>", "<<", "&>", ">>", ">&", "<&", "<>", ">|", ">", "<")
SEPARATORS = ("&&", "||", ";;", "|&", ";", "|", "&")
RESERVED = {"if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "time", "coproc"}


@dataclass
class Redirect:
    op: str
    target: str
    body: str | None = None      # heredoc body, or here-string text for <<<
    quoted: bool = False         # heredoc delimiter was quoted (no expansion)


@dataclass
class Command:
    argv: list[str]
    redirects: list[Redirect] = field(default_factory=list)
    assigns: list[str] = field(default_factory=list)
    depth: int = 0               # 0 at top level, more inside $(...), `...`, <(...)
    piped: bool = False          # its output goes to the next command at the same depth


def parse(text, depth=0):
    p = _Parser(text or "", depth)
    p.run()
    return p.out


def _match_close(s, i, open_ch="(", close_ch=")"):
    """Index of the bracket closing s[i] (which is open_ch), skipping quotes and escapes."""
    level, j, n = 0, i, len(s)
    while j < n:
        c = s[j]
        if c == "\\":
            j += 2
            continue
        if c == "'":
            k = s.find("'", j + 1)
            j = n if k < 0 else k + 1
            continue
        if c == '"':
            j = _skip_dquote(s, j)
            continue
        if c == open_ch:
            level += 1
        elif c == close_ch:
            level -= 1
            if level == 0:
                return j
        j += 1
    return n


def _skip_dquote(s, j):
    """Index just past the double-quoted string starting at s[j]."""
    k, n = j + 1, len(s)
    while k < n:
        if s[k] == "\\":
            k += 2
            continue
        if s[k] == '"':
            return k + 1
        if s[k] == "$" and k + 1 < n and s[k + 1] == "(":
            k = _match_close(s, k + 1) + 1
            continue
        k += 1
    return n


class _Parser:
    def __init__(self, s, depth):
        self.s, self.n, self.i, self.depth = s, len(s), 0, depth
        self.out = []
        self.words, self.redirs, self.assigns = [], [], []
        self.word = None
        self.pending = []    # heredoc redirects waiting for their bodies

    # -- words and commands -------------------------------------------------
    def _add(self, text):
        self.word = (self.word or "") + text

    def _end_word(self):
        if self.word is None:
            return
        w, self.word = self.word, None
        if not self.words and _is_assignment(w):
            self.assigns.append(w)
        else:
            self.words.append(w)

    def _end_command(self, piped=False):
        self._end_word()
        argv = list(self.words)
        while argv and argv[0] in RESERVED:
            argv.pop(0)
        if argv and argv[0] in ("for", "case", "select", "function"):
            argv = []
        if argv and argv[0] in ("[[", "["):
            argv = ["test"] + [a for a in argv[1:] if a not in ("]]", "]")]
        if argv or self.redirs or self.assigns:
            self.out.append(Command(argv, list(self.redirs), list(self.assigns), self.depth, piped))
        self.words, self.redirs, self.assigns = [], [], []

    def _nested(self, text):
        self.out.extend(parse(text, self.depth + 1))

    # -- main loop --------------------------------------------------------------
    def run(self):
        s = self.s
        while self.i < self.n:
            c = s[self.i]
            nxt = s[self.i + 1] if self.i + 1 < self.n else ""
            if c == "\\" and nxt == "\n":
                self.i += 2
                continue
            if c in " \t\r":
                self._end_word()
                self.i += 1
                continue
            if self.word is None and c == "#":
                k = s.find("\n", self.i)
                self.i = self.n if k < 0 else k
                continue
            if c == "\n":
                self._end_command()
                self.i += 1
                if self.pending:
                    self._read_heredocs()
                continue
            if c in "<>" and nxt == "(":
                end = _match_close(s, self.i + 1)
                self._nested(s[self.i + 2:end])
                self._add(s[self.i:end + 1])
                self.i = end + 1
                continue
            if c in "<>" or (c == "&" and nxt == ">"):
                if self.word is not None and self.word.isdigit():
                    self.word = None          # an fd number, as in 2>&1
                else:
                    self._end_word()
                self._redirect()
                continue
            if c in ";&|":
                self._end_word()
                op = next(o for o in SEPARATORS if s.startswith(o, self.i))
                self.i += len(op)
                self._end_command(piped=op in ("|", "|&"))
                continue
            if c in "()":
                self._end_word()
                self._end_command()
                self.i += 1
                continue
            if c == "'":
                k = s.find("'", self.i + 1)
                k = self.n if k < 0 else k
                self._add(s[self.i + 1:k])
                self.i = k + 1
                continue
            if c == '"':
                self._dquote()
                continue
            if c == "$" and nxt == "'":
                self._ansi_c()
                continue
            if c == "$" and nxt == "(":
                if self.i + 2 < self.n and s[self.i + 2] == "(":
                    end = _match_close(s, self.i + 1)
                    self._add(s[self.i:end + 1])
                    self.i = end + 1
                    continue
                end = _match_close(s, self.i + 1)
                self._nested(s[self.i + 2:end])
                self._add(s[self.i:end + 1])
                self.i = end + 1
                continue
            if c == "`":
                end = self._backtick_end(self.i)
                self._nested(s[self.i + 1:end].replace("\\`", "`"))
                self._add(s[self.i:end + 1])
                self.i = end + 1
                continue
            if c == "\\":
                self._add(nxt)
                self.i += 2
                continue
            self._add(c)
            self.i += 1
        self._end_command()
        if self.pending:
            for r in self.pending:
                r.body = r.body or ""
            self.pending = []

    # -- pieces -----------------------------------------------------------------
    def _backtick_end(self, i):
        j = i + 1
        while j < self.n:
            if self.s[j] == "\\":
                j += 2
                continue
            if self.s[j] == "`":
                return j
            j += 1
        return self.n

    def _dquote(self):
        s, j = self.s, self.i + 1
        buf = []
        while j < self.n:
            c = s[j]
            if c == "\\" and j + 1 < self.n:
                if s[j + 1] in '"\\$`\n':
                    if s[j + 1] != "\n":
                        buf.append(s[j + 1])
                    j += 2
                    continue
                buf.append(c)
                j += 1
                continue
            if c == '"':
                j += 1
                break
            if c == "$" and j + 1 < self.n and s[j + 1] == "(":
                end = _match_close(s, j + 1)
                if not (j + 2 < self.n and s[j + 2] == "("):
                    self._nested(s[j + 2:end])
                buf.append(s[j:end + 1])
                j = end + 1
                continue
            if c == "`":
                end = self._backtick_end(j)
                self._nested(s[j + 1:end].replace("\\`", "`"))
                buf.append(s[j:end + 1])
                j = end + 1
                continue
            buf.append(c)
            j += 1
        self._add("".join(buf))
        self.i = j

    def _ansi_c(self):
        s, j = self.s, self.i + 2
        buf = []
        esc = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0", "a": "\a", "e": "\x1b"}
        while j < self.n:
            c = s[j]
            if c == "\\" and j + 1 < self.n:
                buf.append(esc.get(s[j + 1], "\\" + s[j + 1]))
                j += 2
                continue
            if c == "'":
                j += 1
                break
            buf.append(c)
            j += 1
        self._add("".join(buf))
        self.i = j

    def _read_word(self):
        """Read one word at self.i (after blanks); returns (text, was_quoted)."""
        s = self.s
        while self.i < self.n and s[self.i] in " \t":
            self.i += 1
        buf, quoted = [], False
        while self.i < self.n:
            c = s[self.i]
            if c in " \t\n;&|()<>":
                break
            if c == "'":
                quoted = True
                k = s.find("'", self.i + 1)
                k = self.n if k < 0 else k
                buf.append(s[self.i + 1:k])
                self.i = k + 1
                continue
            if c == '"':
                quoted = True
                k = _skip_dquote(s, self.i)
                buf.append(s[self.i + 1:k - 1])
                self.i = k
                continue
            if c == "\\" and self.i + 1 < self.n:
                quoted = True
                buf.append(s[self.i + 1])
                self.i += 2
                continue
            buf.append(c)
            self.i += 1
        return "".join(buf), quoted

    def _redirect(self):
        op = next(o for o in REDIR_OPS if self.s.startswith(o, self.i))
        self.i += len(op)
        target, quoted = self._read_word()
        r = Redirect(op, target, quoted=quoted)
        if op in ("<<", "<<-"):
            self.pending.append(r)
        elif op == "<<<":
            r.body = target
        self.redirs.append(r)

    def _read_heredocs(self):
        s = self.s
        for r in self.pending:
            body = []
            while self.i < self.n:
                k = s.find("\n", self.i)
                line = s[self.i:] if k < 0 else s[self.i:k]
                self.i = self.n if k < 0 else k + 1
                cmp = line.lstrip("\t") if r.op == "<<-" else line
                if cmp.rstrip("\r") == r.target:
                    break
                body.append(line)
            r.body = "\n".join(body)
        self.pending = []


def _is_assignment(w):
    if "=" not in w:
        return False
    name = w.split("=", 1)[0]
    return bool(name) and (name[0].isalpha() or name[0] == "_") and all(ch.isalnum() or ch == "_" for ch in name.rstrip("+"))
