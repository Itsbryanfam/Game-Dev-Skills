"""Pre-registration. Freezes everything that defines an experiment before it runs:
the spec (arms, comparisons, run counts), briefs, skills and their predicted
effects, the placebo pool and the ship rule. `verify` recomputes the hashes;
analysis marks results as changed-after-registration if anything moved.
"""

from pathlib import Path

from .util import EVALS_ROOT, git_commit, now_iso, read_json, read_yaml, resolve, sha256_file, sha256_tree, write_json

REGISTRY = EVALS_ROOT / "registry"


def frozen_files(spec_path):
    spec = read_yaml(spec_path)
    files = {"spec": resolve(spec_path)}
    for c in spec["cells"]:
        b = resolve(c["brief"])
        files[f"brief:{c['brief']}"] = b / "brief.yaml" if b.is_dir() else b
    for a in spec["arms"]:
        for k in ("skill", "placebo_of"):
            if a.get(k):
                d = resolve(a[k])
                files[f"{k}:{a[k]}:SKILL.md"] = d / "SKILL.md"
                if (d / "prediction.yaml").exists():
                    files[f"{k}:{a[k]}:prediction.yaml"] = d / "prediction.yaml"
        for s in a.get("stack", []):
            d = resolve(s)
            files[f"stack:{s}:SKILL.md"] = d / "SKILL.md"
    files["placebo_pool"] = EVALS_ROOT / "placebo" / "generic-advice.yaml"
    files["ship_rule"] = EVALS_ROOT / "rules" / "ship-rule.yaml"
    return files


def register(spec_path):
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    if path.exists():
        raise SystemExit(f"{path} exists: an experiment is registered once. Bump the id to change it.")
    files = frozen_files(spec_path)
    rec = {
        "id": spec["id"],
        "registered_at": now_iso(),
        "git_commit": git_commit(),
        "replicates": spec.get("replicates"),
        "comparisons": [c["id"] for c in spec.get("comparisons", [])],
        "files": {k: {"path": str(Path(v).relative_to(EVALS_ROOT)), "sha256": sha256_file(v)} for k, v in files.items()},
        "harness_code_sha256": sha256_tree(EVALS_ROOT / "harness", ("**/*.py", "**/*.js", "**/*.gd", "**/*.html", "**/*.css")),
    }
    write_json(path, rec)
    return path


def amend(spec_path, reason, file_key=None):
    """Record a deviation after registration, with its reason. The original
    hash stays; a changed file is accepted only at the hash recorded here."""
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    rec = read_json(path)
    entry = {"at": now_iso(), "reason": reason}
    if file_key:
        entry["file"] = file_key
        entry["sha256"] = sha256_file(EVALS_ROOT / rec["files"][file_key]["path"])
    rec.setdefault("amendments", []).append(entry)
    write_json(path, rec)
    return entry


def verify(spec_path):
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    if not path.exists():
        return {"registered": False, "changed": []}
    rec = read_json(path)
    declared = {(a["file"], a["sha256"]) for a in rec.get("amendments", []) if a.get("file")}
    changed, amended = [], []
    for k, v in rec["files"].items():
        p = EVALS_ROOT / v["path"]
        now = sha256_file(p) if p.exists() else None
        if now != v["sha256"]:
            (amended if (k, now) in declared else changed).append(k)
    code_now = sha256_tree(EVALS_ROOT / "harness", ("**/*.py", "**/*.js", "**/*.gd", "**/*.html", "**/*.css"))
    return {
        "registered": True,
        "registered_at": rec["registered_at"],
        "changed": changed,
        "amended": amended,
        "amendments": rec.get("amendments", []),
        "harness_code_changed": code_now != rec["harness_code_sha256"],
    }
