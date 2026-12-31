"""Pre-registration. Freezes everything that defines an experiment before it runs:
the spec (arms, comparisons, run counts), briefs, skills and their predicted
effects and validated checks, check labels, the placebo pool, the ship rule
and the harness code. `verify` recomputes the hashes.

Ship rule v4: any change after the first dispatch voids the verdict. `amend`
still records the change and its reason, but once a build has been dispatched
the registration is marked void and only a fresh batch can give a verdict.
While a batch runs, only this record (hashes) is published; the plain files
stay on the orchestrator's machine until every build, play and verdict is in
(`sealed_files` lists them), and `verify` then proves they are the ones
registered.
"""

import hashlib
from pathlib import Path

from .util import EVALS_ROOT, git_commit, now_iso, read_json, read_yaml, resolve, sha256_file, sha256_tree, write_json

REGISTRY = EVALS_ROOT / "registry"
CODE_GLOBS = ("**/*.py", "**/*.js", "**/*.gd", "**/*.html", "**/*.css")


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
    for c in spec.get("checks", []):
        d = resolve(c["failure"])
        files.setdefault(f"check:{c['failure']}:prediction.yaml", d / "prediction.yaml")
    for i, lab in enumerate(spec.get("check_labels", [])):
        files[f"labels:{i}"] = resolve(lab)
    files["placebo_pool"] = EVALS_ROOT / "placebo" / "generic-advice.yaml"
    files["ship_rule"] = EVALS_ROOT / "rules" / "ship-rule.yaml"
    return files


def code_hash():
    return sha256_tree(EVALS_ROOT / "harness", CODE_GLOBS)


def register(spec_path):
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    if path.exists():
        raise SystemExit(f"{path} exists: an experiment is registered once. Bump the id to change it.")
    files = frozen_files(spec_path)
    entries = {k: {"path": str(Path(v).relative_to(EVALS_ROOT)), "sha256": sha256_file(v)} for k, v in files.items()}
    bundle = hashlib.sha256("".join(f"{k}={e['sha256']}\n" for k, e in sorted(entries.items())).encode()).hexdigest()
    rec = {
        "id": spec["id"],
        "registered_at": now_iso(),
        "git_commit": git_commit(),
        "replicates": spec.get("replicates"),
        "comparisons": [c["id"] for c in spec.get("comparisons", [])],
        "files": entries,
        "bundle_sha256": bundle,
        "harness_code_sha256": code_hash(),
        "ship_rule_version": read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml").get("version"),
    }
    if spec.get("publish") == "hash_until_done":
        rec["sealed_files"] = sorted(e["path"] for k, e in entries.items() if k not in ("placebo_pool", "ship_rule")
                                     and not k.startswith("brief:"))
    write_json(path, rec)
    return path


def mark_dispatched(spec_path):
    """Record the first dispatch; from then on any amendment voids the verdict."""
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    if not path.exists():
        raise SystemExit(f"{spec['id']} is not registered: register before the first dispatch")
    rec = read_json(path)
    if "first_dispatch_at" not in rec:
        rec["first_dispatch_at"] = now_iso()
        write_json(path, rec)
    return rec["first_dispatch_at"]


def amend(spec_path, reason, file_key=None, dispatched_at=None):
    """Record a deviation after registration, with its reason. The original
    hash stays; a changed file is accepted only at the hash recorded here.
    After the first dispatch (or when dispatched_at says when it happened, for
    records made before this field existed) the registration becomes void."""
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    rec = read_json(path)
    if dispatched_at and "first_dispatch_at" not in rec:
        rec["first_dispatch_at"] = dispatched_at
    entry = {"at": now_iso(), "reason": reason}
    if file_key:
        entry["file"] = file_key
        entry["sha256"] = sha256_file(EVALS_ROOT / rec["files"][file_key]["path"])
    rec.setdefault("amendments", []).append(entry)
    if rec.get("first_dispatch_at"):
        rec.setdefault("void", []).append({"at": entry["at"], "reason": f"changed after the first dispatch: {reason}"})
    write_json(path, rec)
    return entry


def verify(spec_path):
    spec = read_yaml(spec_path)
    path = REGISTRY / f"{spec['id']}.json"
    if not path.exists():
        return {"registered": False, "changed": []}
    rec = read_json(path)
    declared = {(a["file"], a["sha256"]) for a in rec.get("amendments", []) if a.get("file")}
    changed, amended, sealed_missing = [], [], []
    for k, v in rec["files"].items():
        p = EVALS_ROOT / v["path"]
        now = sha256_file(p) if p.exists() else None
        if now is None and v["path"] in rec.get("sealed_files", []):
            sealed_missing.append(k)
        elif now != v["sha256"]:
            (amended if (k, now) in declared else changed).append(k)
    return {
        "registered": True,
        "registered_at": rec["registered_at"],
        "first_dispatch_at": rec.get("first_dispatch_at"),
        "changed": changed,
        "amended": amended,
        "amendments": rec.get("amendments", []),
        "void": rec.get("void", []),
        "sealed_not_present": sealed_missing,
        "harness_code_changed": code_hash() != rec["harness_code_sha256"],
    }


def verdict_allowed(spec_path):
    """Ship rule v4: a verdict needs an untouched registration, the plain files
    present at their registered hashes, and the harness code it was registered with."""
    v = verify(spec_path)
    why = []
    if not v["registered"]:
        why.append("not registered")
    else:
        if v["void"]:
            why.append("registration void: " + "; ".join(x["reason"] for x in v["void"]))
        if v["changed"]:
            why.append(f"frozen files changed: {', '.join(v['changed'])}")
        if v["sealed_not_present"]:
            why.append(f"registered files not yet published here: {', '.join(v['sealed_not_present'])}")
        if v["harness_code_changed"]:
            why.append("harness code differs from the code registered with the batch")
    return (not why), why
