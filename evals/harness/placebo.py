"""Same-length placebo: generic good advice matched to a skill's length and shape.

The placebo arm exists so that a skill is compared against the same amount of
extra context, not against nothing. It mirrors the skill's markdown shape
(sections and bullets), draws generic advice from placebo/generic-advice.yaml
(excluding topics that overlap the skill), and is trimmed to the skill's token
count.
"""

import hashlib
import re

from .skills import Skill
from .tokens import count_tokens
from .util import EVALS_ROOT, read_yaml, seeded_rng

POOL_PATH = EVALS_ROOT / "placebo" / "generic-advice.yaml"
REVIEWS_PATH = EVALS_ROOT / "placebo" / "reviews.yaml"

GENERIC_DESCRIPTIONS = [
    "General advice for building small games carefully.",
    "Use when building a game. Covers planning, code and finishing.",
    "Good working habits for game projects of any size.",
]


def _shape(body: str):
    sections = len(re.findall(r"^##\s", body, flags=re.M))
    bullets = len(re.findall(r"^\s*[-*]\s", body, flags=re.M))
    return sections, max(bullets, 1)


def _eligible(pool, exclude_tags, failure_text=None, exclude_items=()):
    exclude = set(exclude_tags or [])
    words = failure_words(failure_text) if failure_text else set()
    dropped = set(exclude_items or ())
    unknown = dropped - {it["text"] for it in pool["items"]}
    if unknown:
        raise ValueError(f"a review excludes items this pool doesn't have, such as {sorted(unknown)[0]!r}")
    return [it["text"] for it in pool["items"]
            if not exclude.intersection(it.get("tags", [])) and not (words & _stems(it["text"])) and it["text"] not in dropped]


def reviews():
    """Reviews of generated placebo texts by meaning (placebo/reviews.yaml)."""
    return (read_yaml(REVIEWS_PATH) or {}).get("skills") or {} if REVIEWS_PATH.exists() else {}


def text_sha256(placebo: Skill) -> str:
    """The hash a review approves: the rendered SKILL.md, or everything
    delivered with it when the placebo has reference files of its own."""
    return hashlib.sha256((placebo.delivered() if placebo.files else placebo.render()).encode()).hexdigest()


# Words too common in English or in game advice to say anything about a
# particular failure. Fixed here so no skill's author can tune them.
GENERIC_WORDS = set("""
game games player players screen make build code time work keep level levels play start back over
when with that this from into than then there their they them what which while where whose about after before
within without every each some more most less only once still just very also have does done show shows seen sees
never ever always again away both other others such same even much many well like would could should might must
will shall your yours ours here these those being been were what's whatever happen happens happened puts put pass
passes passed takes take give gives come comes goes going gets get lets let move moves moved look looks thing things
around through across under above below between because since until upon onto ones one two first last next
""".split())


def _stems(text):
    out = set()
    for w in re.findall(r"[a-z]+", text.lower()):
        if len(w) < 4 or w in GENERIC_WORDS:
            continue
        for suf in ("ing", "ed", "es", "s"):
            if w.endswith(suf) and len(w) - len(suf) >= 4:
                w = w[: -len(suf)]
                break
        out.add(w)
    return out


def failure_words(failure_text):
    """Distinctive words of a target failure's description: the harness, not
    the skill's author, decides what the placebo may not mention (ship rule v4)."""
    return _stems(failure_text)


OPENING = "Apply all of the following."


def _pack(unused, target, shape, title, opening, headings, tail=""):
    """Whole bullets taken from the front of `unused` (and removed from it),
    under `title` and in the skill's `shape` (sections, bullets), up to
    `target` tokens with `tail` after them. A sentence cut mid-way reads as
    junk and would make the placebo a worse control than generic advice."""
    n_sections, n_bullets = shape
    headed = n_sections > 0
    per_section = max(1, round(n_bullets / n_sections)) if headed else 10**6
    lead = [title, ""] + ([opening, ""] if opening else [])
    text = lambda secs: "\n".join(
        lead + [line for h, bs in secs for line in (([f"## {h}", ""] if headed else []) + [f"- {b}" for b in bs] + [""])]
    ).strip() + tail
    sections = []
    while unused:
        if not sections or len(sections[-1][1]) >= per_section:
            sections.append((headings[len(sections) % len(headings)], []))
        candidate = unused[0]
        trial = sections[:-1] + [(sections[-1][0], sections[-1][1] + [candidate])]
        if count_tokens(text(trial)) > target:
            break
        sections = trial
        unused.pop(0)
    # Close the remaining gap with the unused bullet that fits it best.
    gap = target - count_tokens(text(sections))
    best = min(unused, key=lambda b: abs(count_tokens(f"\n- {b}") - gap), default=None)
    if best is not None and abs(count_tokens(f"\n- {best}") - gap) < gap:
        sections[-1] = (sections[-1][0], sections[-1][1] + [best])
        unused.remove(best)
    sections = [(h, bs) for h, bs in sections if bs]
    return text(sections), sections, headed


def make_placebo(skill: Skill, exclude_tags=None, frontmatter="generic", seed="placebo", pool=None, failure_text=None,
                 opening="Keep these points in mind while you work.", exclude_items=(), references=None) -> tuple[Skill, dict]:
    """A placebo of the skill's length and shape. A skill with reference files
    gets a placebo with reference files too: one for each of the skill's, of
    that file's length and shape, named and titled as `references` says
    ({"files": {skill's path: {"path", "title"}}, "pointer": the section its
    SKILL.md ends with, which points to them as the skill's SKILL.md does})."""
    pool = pool or read_yaml(POOL_PATH)
    rng = seeded_rng(seed, skill.name)
    if frontmatter == "same":
        name, desc = skill.name, skill.description
    else:
        name = "general-practice"
        desc = rng.choice(GENERIC_DESCRIPTIONS)
    head = count_tokens(Skill(name=name, description=desc, body="").render())
    items = _eligible(pool, exclude_tags, failure_text, exclude_items)
    if not items:
        raise ValueError("placebo pool is empty after exclusions")
    if skill.files and not references:
        raise ValueError(f"{skill.name} has reference files, so its placebo needs its own named (placebo_references)")
    rng.shuffle(items)
    title = "# General practice"
    headings = [h for h in pool["headings"] if h.lower() != title[2:].lower()]
    rng.shuffle(headings)
    unused = list(items)
    files, per_file = {}, {}
    if skill.files:
        # SKILL.md matches the skill's SKILL.md, and each reference file the skill's file it stands for.
        tail = "\n\n" + references["pointer"].strip()
        body, sections, headed = _pack(unused, count_tokens(skill.render()) - head, _shape(skill.body), title, opening,
                                       headings, tail)
        for rel in sorted(skill.files):
            ref = references["files"][rel]
            target = count_tokens(skill.files[rel])
            text, _, _ = _pack(unused, target, _shape(skill.files[rel]), ref["title"], None, headings)
            files[ref["path"]] = text + "\n"
            per_file[ref["path"]] = {"of": rel, "tokens": [target, count_tokens(text)]}
        if len(unused) == 0 and any(t[1] < 0.97 * t[0] for t in (v["tokens"] for v in per_file.values())):
            raise ValueError(f"the pool runs out before {skill.name}'s placebo reaches its length")
    else:
        # Match what enters the context: the whole rendered skill, frontmatter and reference files included.
        body, sections, headed = _pack(unused, count_tokens(skill.delivered()) - head, _shape(skill.body), title, opening,
                                       headings)
    placebo = Skill(name=name, description=desc, body=body, files=files)
    n_sections, n_bullets = _shape(skill.body)
    info = {
        "skill_tokens": count_tokens(skill.body),
        "placebo_tokens": count_tokens(body),
        "skill_render_tokens": count_tokens(skill.delivered()),
        "placebo_render_tokens": count_tokens(placebo.delivered() if files else placebo.render()),
        "frontmatter": frontmatter,
        "exclude_tags": list(exclude_tags or []),
        "excluded_failure_words": sorted(failure_words(failure_text)) if failure_text else [],
        "excluded_by_review": sorted(exclude_items or ()),
        "opening": opening,
        "sections": [n_sections, len(sections) if headed else 0],
        "bullets": [n_bullets, sum(len(bs) for _, bs in sections)],
    }
    if files:
        info["files"] = per_file
    info["ratio"] = round(info["placebo_render_tokens"] / max(1, info["skill_render_tokens"]), 3)
    info["text_sha256"] = text_sha256(placebo)
    return placebo, info
