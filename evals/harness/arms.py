"""Arms of an experiment.

Kinds:
  none     no skill
  skill    one skill (or a control instruction written as a skill)
  placebo  same-length generic advice matched to a skill (placebo.py)
  stack    several skills; `minus` drops one for leave-one-out ablation
An arm with `same_as` copies another arm exactly; that is how A/A twins are made.
"""

from dataclasses import dataclass, field

from .placebo import OPENING, make_placebo, reviews
from .skills import Skill, load_skill
from .util import read_yaml, resolve


@dataclass
class Arm:
    id: str
    kind: str
    skills: list[Skill] = field(default_factory=list)
    info: dict = field(default_factory=dict)

    def describe(self) -> dict:
        return {
            "id": self.id,
            "kind": self.kind,
            "skills": [s.name for s in self.skills],
            **self.info,
        }


def build_arms(spec: dict, base=None) -> dict[str, Arm]:
    arms: dict[str, Arm] = {}
    pending = list(spec["arms"])
    # A batch may name its own pool (`placebo_pool`, a path under evals/); the default is placebo/generic-advice.yaml.
    pool = read_yaml(resolve(spec["placebo_pool"])) if spec.get("placebo_pool") else None
    # `same_as` may refer to an arm defined later, so resolve in passes.
    for _ in range(len(pending) + 1):
        if not pending:
            break
        rest = []
        for a in pending:
            if "same_as" in a and a["same_as"] not in arms:
                rest.append(a)
                continue
            arms[a["id"]] = _build_arm(a, arms, base, pool)
        pending = rest
    if pending:
        raise ValueError(f"unresolved same_as in arms: {[a['id'] for a in pending]}")
    return arms


def _build_arm(a: dict, built: dict, base, pool=None) -> Arm:
    aid = a["id"]
    if "same_as" in a:
        src = built[a["same_as"]]
        return Arm(id=aid, kind=src.kind, skills=list(src.skills), info={**src.info, "twin_of": src.id})
    if a.get("skill"):
        return Arm(id=aid, kind="skill", skills=[load_skill(resolve(a["skill"], base))])
    if a.get("placebo_of"):
        target = load_skill(resolve(a["placebo_of"], base))
        pred = target.prediction or {}
        frontmatter = a.get("frontmatter", "generic")
        if a.get("placebo_policy", "v4") == "v3":
            # Registrations made before ship rule v4: the skill's author chose the exclusions.
            exclude = a.get("exclude_tags", pred.get("placebo", {}).get("exclude_tags", []))
            placebo, info = make_placebo(target, exclude_tags=exclude, frontmatter=frontmatter, seed=a.get("seed", "placebo"),
                                         pool=pool)
        else:
            failure = pred.get("target_failure", {}).get("description")
            if not failure:
                raise ValueError(f"arm {aid}: {target.name} has no target_failure, so the harness can't set its placebo")
            review = reviews().get(target.name, {})
            placebo, info = make_placebo(target, frontmatter=frontmatter, seed=a.get("seed", "placebo"), failure_text=failure,
                                         opening=OPENING, exclude_items=review.get("exclude_items", []), pool=pool,
                                         references=a.get("placebo_references"))
            info["review"] = next((r for r in review.get("approved", []) if r.get("text_sha256") == info["text_sha256"]), None)
        return Arm(id=aid, kind="placebo", skills=[placebo], info={"placebo_of": target.name, **info})
    if a.get("stack"):
        skills = [load_skill(resolve(p, base)) for p in a["stack"]]
        minus = a.get("minus")
        if minus:
            kept = [s for s in skills if s.name != minus]
            if len(kept) == len(skills):
                raise ValueError(f"arm {aid}: minus={minus} is not in the stack")
            skills = kept
        return Arm(id=aid, kind="stack", skills=skills, info={"minus": minus} if minus else {})
    return Arm(id=aid, kind="none")


def stack_ablation_arms(stack_dirs: list[str], base=None) -> list[dict]:
    """Arm specs for: everything, and everything minus each skill."""
    names = [load_skill(resolve(d, base)).name for d in stack_dirs]
    specs = [{"id": "stack_all", "stack": stack_dirs}]
    for n in names:
        specs.append({"id": f"stack_minus_{n}", "stack": stack_dirs, "minus": n})
    return specs
