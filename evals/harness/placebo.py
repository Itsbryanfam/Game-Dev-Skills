"""Same-length placebo: generic good advice matched to a skill's length and shape.

The placebo arm exists so that a skill is compared against the same amount of
extra context, not against nothing. It mirrors the skill's markdown shape
(sections and bullets), draws generic advice from placebo/generic-advice.yaml
(excluding topics that overlap the skill), and is trimmed to the skill's token
count.
"""

import re

from .skills import Skill
from .tokens import count_tokens
from .util import EVALS_ROOT, read_yaml, seeded_rng

POOL_PATH = EVALS_ROOT / "placebo" / "generic-advice.yaml"

GENERIC_DESCRIPTIONS = [
    "General advice for building small games carefully.",
    "Use when building a game. Covers planning, code, testing and finishing.",
    "Good working habits for game projects of any size.",
]


def _shape(body: str):
    sections = len(re.findall(r"^##\s", body, flags=re.M))
    bullets = len(re.findall(r"^\s*[-*]\s", body, flags=re.M))
    return max(sections, 1), max(bullets, 1)


def _eligible(pool, exclude_tags):
    exclude = set(exclude_tags or [])
    return [it["text"] for it in pool["items"] if not exclude.intersection(it.get("tags", []))]


def make_placebo(skill: Skill, exclude_tags=None, frontmatter="generic", seed="placebo", pool=None) -> tuple[Skill, dict]:
    pool = pool or read_yaml(POOL_PATH)
    rng = seeded_rng(seed, skill.name)
    if frontmatter == "same":
        name, desc = skill.name, skill.description
    else:
        name = "general-practice"
        desc = rng.choice(GENERIC_DESCRIPTIONS)
    # Match what enters the context: the whole rendered skill, frontmatter included.
    head = count_tokens(Skill(name=name, description=desc, body="").render())
    target = count_tokens(skill.render()) - head
    n_sections, n_bullets = _shape(skill.body)
    items = _eligible(pool, exclude_tags)
    if not items:
        raise ValueError("placebo pool is empty after exclusions")
    rng.shuffle(items)
    title = "# General practice"
    headings = [h for h in pool["headings"] if h.lower() != title[2:].lower()]
    rng.shuffle(headings)
    per_section = max(1, round(n_bullets / n_sections))

    # Whole bullets only: a sentence cut mid-way reads as junk and would make
    # the placebo a worse control than generic advice.
    sections = []
    unused = list(items)
    text = lambda secs: "\n".join(
        [title, "", "Keep these points in mind while you work.", ""]
        + [line for h, bs in secs for line in ([f"## {h}", ""] + [f"- {b}" for b in bs] + [""])]
    ).strip()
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
    sections = [(h, bs) for h, bs in sections if bs]
    body = text(sections)
    placebo = Skill(name=name, description=desc, body=body)
    info = {
        "skill_tokens": count_tokens(skill.body),
        "placebo_tokens": count_tokens(body),
        "skill_render_tokens": count_tokens(skill.render()),
        "placebo_render_tokens": count_tokens(placebo.render()),
        "frontmatter": frontmatter,
        "exclude_tags": list(exclude_tags or []),
    }
    info["ratio"] = round(info["placebo_render_tokens"] / max(1, info["skill_render_tokens"]), 3)
    return placebo, info
