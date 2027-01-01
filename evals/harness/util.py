import hashlib
import json
import os
import random
import secrets
import subprocess
import time
from pathlib import Path

import yaml

EVALS_ROOT = Path(__file__).resolve().parent.parent


def read_json(path):
    with open(path) as f:
        return json.load(f)


def write_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2, sort_keys=False)
        f.write("\n")
    os.replace(tmp, path)


def append_jsonl(path, record):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a") as f:
        f.write(json.dumps(record) + "\n")


def read_jsonl(path):
    path = Path(path)
    if not path.exists():
        return []
    out = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


def read_yaml(path):
    with open(path) as f:
        return yaml.safe_load(f)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path) -> str:
    return sha256_bytes(Path(path).read_bytes())


def sha256_tree(root, patterns=("**/*",), skip_dirs=()) -> str:
    """Stable hash of every file under root (path + content)."""
    root = Path(root)
    h = hashlib.sha256()
    files = set()
    for pat in patterns:
        files.update(p for p in root.glob(pat) if p.is_file())
    for p in sorted(files):
        rel = p.relative_to(root).as_posix()
        if "__pycache__" in rel or set(p.relative_to(root).parts[:-1]) & set(skip_dirs):
            continue
        h.update(rel.encode())
        h.update(b"\0")
        h.update(p.read_bytes())
        h.update(b"\0")
    return h.hexdigest()


def opaque_id(n=8) -> str:
    return secrets.token_hex(n // 2 if n > 1 else 1)


def seeded_rng(*parts) -> random.Random:
    key = "|".join(str(p) for p in parts)
    seed = int(hashlib.sha256(key.encode()).hexdigest()[:16], 16)
    return random.Random(seed)


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def git_commit(cwd=None) -> str:
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=cwd or EVALS_ROOT, text=True, stderr=subprocess.DEVNULL
        ).strip()
    except Exception:
        return "unknown"


def git_dirty(paths, cwd=None) -> bool:
    try:
        out = subprocess.check_output(
            ["git", "status", "--porcelain", "--", *[str(p) for p in paths]],
            cwd=cwd or EVALS_ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
        )
        return bool(out.strip())
    except Exception:
        return True


def resolve(path, base=None) -> Path:
    p = Path(path)
    if p.is_absolute():
        return p
    return (Path(base) if base else EVALS_ROOT) / p


def run_group(cmd, timeout):
    """subprocess.run in a process group of its own, killed whole on timeout:
    a timeout otherwise kills only the direct child (xvfb-run's shell) and
    leaves the game and its display running for good. Returns (stdout,
    stderr, returncode), with "timeout" as the code when it ran out."""
    import os
    import signal
    import subprocess

    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True) as p:
        try:
            out, err = p.communicate(timeout=timeout)
            return out, err, p.returncode
        except subprocess.TimeoutExpired:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            out, err = p.communicate()
            return out or "", err or "", "timeout"
