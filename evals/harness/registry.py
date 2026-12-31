"""Pre-registration. Freezes everything that defines an experiment before it runs:
the spec (arms, comparisons, run counts), briefs, the fixtures scripted builds
copy, skills and their predicted effects and validated checks, check labels,
the placebo pool, the ship rule and the harness code. `verify` recomputes the
hashes.

Ship rule v4: any change after the first dispatch voids the verdict. `amend`
still records the change and its reason, but once a build has been dispatched
the registration is marked void and only a fresh batch can give a verdict.
A batch registered with `publish: hash_until_done` publishes only its id,
time, bundle hash and harness code hash; the full record (paths and per-file
hashes) and the plain files stay on the orchestrator's machine, in the
git-ignored registry/sealed/, until every build, play and verdict is in.
`publish_sealed` then publishes the full record and proves it matches.
"""

import hashlib
from pathlib import Path

from .util import EVALS_ROOT, git_commit, now_iso, read_json, read_yaml, resolve, sha256_file, sha256_tree, write_json

REGISTRY = EVALS_ROOT / "registry"
CODE_GLOBS = ("**/*.py", "**/*.js", "**/*.gd", "**/*.html", "**/*.css", "**/*.json")
PUBLIC_WHILE_SEALED = ("id", "registered_at", "bundle_sha256", "harness_code_sha256")


def _public(spec_id):
    return REGISTRY / f"{spec_id}.json"


def _sealed(spec_id):
    """The full record of a batch that publishes hashes only; git-ignored until published."""
    return REGISTRY / "sealed" / f"{spec_id}.json"


def _load(spec_id):
    p = _sealed(spec_id) if _sealed(spec_id).exists() else _public(spec_id)
    return (read_json(p), p) if p.exists() else (None, p)


def bundle_of(entries):
    return hashlib.sha256("".join(f"{k}={e['sha256']}\n" for k, e in sorted(entries.items())).encode()).hexdigest()


def _hash(path):
    """A file's sha256, or a fixture folder's over every file a scripted build
    copies from it (the runner skips Godot's .godot import cache)."""
    p = Path(path)
    return sha256_tree(p, skip_dirs=(".godot",)) if p.is_dir() else sha256_file(p)


def frozen_files(spec_path):
    spec = read_yaml(spec_path)
    files = {"spec": resolve(spec_path)}
    for c in spec["cells"]:
        b = resolve(c["brief"])
        files[f"brief:{c['brief']}"] = b / "brief.yaml" if b.is_dir() else b
        if c.get("fixture"):
            files[f"fixture:{c['fixture']}"] = resolve(c["fixture"])
    from .skills import delivered_files

    for a in spec["arms"]:
        for k in ("skill", "placebo_of"):
            if a.get(k):
                d = resolve(a[k])
                files[f"{k}:{a[k]}:SKILL.md"] = d / "SKILL.md"
                for rel, p in delivered_files(d).items():
                    files[f"{k}:{a[k]}:{rel}"] = p
                if (d / "prediction.yaml").exists():
                    files[f"{k}:{a[k]}:prediction.yaml"] = d / "prediction.yaml"
        for s in a.get("stack", []):
            d = resolve(s)
            files[f"stack:{s}:SKILL.md"] = d / "SKILL.md"
            for rel, p in delivered_files(d).items():
                files[f"stack:{s}:{rel}"] = p
    for c in spec.get("checks", []):
        d = resolve(c["failure"])
        files.setdefault(f"check:{c['failure']}:prediction.yaml", d / "prediction.yaml")
    for i, lab in enumerate(spec.get("check_labels", [])):
        files[f"labels:{i}"] = resolve(lab)
    # A skill verdict's check (verdicts.<arm>.check): its folder whole, question
    # and labels included, and its validation labels, which pin each stored
    # capture by hash (labelcheck.hook_answer_problems).
    for v in (spec.get("verdicts") or {}).values():
        if isinstance(v, dict) and v.get("check"):
            files.setdefault(f"check:{v['check']}", resolve(v["check"]))
            lab = (v.get("validation") or {}).get("labels")
            if lab:
                files.setdefault(f"labels:{lab}", resolve(lab))
    files["placebo_pool"] = resolve(spec.get("placebo_pool") or "placebo/generic-advice.yaml")
    if (EVALS_ROOT / "placebo" / "reviews.yaml").exists():
        files["placebo_reviews"] = EVALS_ROOT / "placebo" / "reviews.yaml"
    files["ship_rule"] = EVALS_ROOT / "rules" / "ship-rule.yaml"
    return files


def generated(spec_path):
    """Texts the harness generates for an experiment, hashed so that the exact
    placebo each arm gets is registered: {key: {"sha256", "review", "author"}}."""
    from .arms import build_arms

    spec = read_yaml(spec_path)
    out = {}
    for aid, arm in build_arms(spec, EVALS_ROOT).items():
        if arm.kind == "placebo" and "text_sha256" in arm.info and "twin_of" not in arm.info:
            out[f"placebo_text:{aid}"] = {"sha256": arm.info["text_sha256"], "review": arm.info.get("review"),
                                          "of": arm.info.get("placebo_of")}
    return out


def _entries_now(spec_path):
    entries = {k: {"sha256": _hash(v)} for k, v in frozen_files(spec_path).items()}
    entries.update({k: {"sha256": v["sha256"]} for k, v in generated(spec_path).items()})
    return entries


def code_hash():
    return sha256_tree(EVALS_ROOT / "harness", CODE_GLOBS)


def _author_of(spec_path, skill_name):
    from .arms import build_arms

    for arm in build_arms(read_yaml(spec_path), EVALS_ROOT).values():
        for sk in arm.skills:
            if sk.name == skill_name:
                return ((sk.prediction or {}).get("target_failure") or {}).get("validation", {}).get("author")
    spec = read_yaml(spec_path)
    for a in spec["arms"]:
        if a.get("placebo_of") and resolve(a["placebo_of"]).name == skill_name:
            from .skills import load_skill
            sk = load_skill(resolve(a["placebo_of"]))
            return ((sk.prediction or {}).get("target_failure") or {}).get("validation", {}).get("author")
    return None


def register(spec_path):
    spec = read_yaml(spec_path)
    path = _public(spec["id"])
    if path.exists() or _sealed(spec["id"]).exists():
        raise SystemExit(f"{path} exists: an experiment is registered once. Bump the id to change it.")
    files = frozen_files(spec_path)
    entries = {k: {"path": str(Path(v).relative_to(EVALS_ROOT)), "sha256": _hash(v)} for k, v in files.items()}
    for k, g in generated(spec_path).items():
        author = _author_of(spec_path, g["of"])
        if not g["review"] or not g["review"].get("reviewed_by") or g["review"].get("reviewed_by") == author:
            raise SystemExit(f"{k} (sha256 {g['sha256']}) has no review by meaning from someone other than the skill's "
                             f"author; record one in placebo/reviews.yaml before registering")
        entries[k] = {"path": "(generated)", "sha256": g["sha256"]}
    bundle = bundle_of(entries)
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
        # Until the batch is in, the published record names nothing: no paths, no per-file hashes.
        rec["sealed"] = True
        _sealed(spec["id"]).parent.mkdir(parents=True, exist_ok=True)
        write_json(_sealed(spec["id"]), rec)
        write_json(path, {k: rec[k] for k in PUBLIC_WHILE_SEALED})
        return path
    write_json(path, rec)
    return path


def publish_sealed(spec_path):
    """Once every build, play and verdict is in: publish the full record and
    check it against the hashes published at registration."""
    spec = read_yaml(spec_path)
    full = read_json(_sealed(spec["id"]))
    public = read_json(_public(spec["id"]))
    if bundle_of(full["files"]) != public["bundle_sha256"] or full["harness_code_sha256"] != public["harness_code_sha256"]:
        raise SystemExit("the full record does not match the hashes published at registration")
    full.pop("sealed", None)
    full["published_at"] = now_iso()
    write_json(_public(spec["id"]), full)
    _sealed(spec["id"]).unlink()
    return _public(spec["id"])


def mark_dispatched(spec_path):
    """Record the first dispatch; from then on any amendment voids the verdict."""
    spec = read_yaml(spec_path)
    rec, path = _load(spec["id"])
    if rec is None:
        raise SystemExit(f"{spec['id']} is not registered: register before the first dispatch")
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
    rec, path = _load(spec["id"])
    if dispatched_at and "first_dispatch_at" not in rec:
        rec["first_dispatch_at"] = dispatched_at
    entry = {"at": now_iso(), "reason": reason}
    if file_key:
        entry["file"] = file_key
        entry["sha256"] = _hash(EVALS_ROOT / rec["files"][file_key]["path"])
    rec.setdefault("amendments", []).append(entry)
    if rec.get("first_dispatch_at"):
        rec.setdefault("void", []).append({"at": entry["at"], "reason": f"changed after the first dispatch: {reason}"})
    write_json(path, rec)
    return entry


def verify(spec_path):
    spec = read_yaml(spec_path)
    rec, path = _load(spec["id"])
    if rec is None:
        return {"registered": False, "changed": []}
    if "files" not in rec:
        # Only the hashes are published here: check the bundle from the files themselves.
        try:
            entries = _entries_now(spec_path)
            same = bundle_of(entries) == rec["bundle_sha256"]
            if not same:
                entries = {k: {"sha256": _hash(v)} for k, v in frozen_files(spec_path).items()
                           if k != "placebo_reviews"}
                same = bundle_of(entries) == rec["bundle_sha256"]
        except (FileNotFoundError, OSError):
            same = None
        return {"registered": True, "registered_at": rec["registered_at"], "first_dispatch_at": None,
                "changed": [] if same else (["bundle"] if same is False else []), "amended": [], "amendments": [],
                "void": [], "sealed_not_present": [] if same is not None else ["bundle"],
                "harness_code_changed": code_hash() != rec["harness_code_sha256"]}
    declared = {(a["file"], a["sha256"]) for a in rec.get("amendments", []) if a.get("file")}
    changed, amended, sealed_missing = [], [], []
    gen = None
    for k, v in rec["files"].items():
        if v["path"] == "(generated)":
            gen = gen if gen is not None else generated(spec_path)
            if gen.get(k, {}).get("sha256") != v["sha256"]:
                changed.append(k)
            continue
        p = EVALS_ROOT / v["path"]
        now = _hash(p) if p.exists() else None
        if now is None and rec.get("sealed"):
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
