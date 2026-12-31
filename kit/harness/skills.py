"""Load skills (SKILL.md with YAML frontmatter) and their pre-registered predictions.

A skill is delivered with its reference files: the text files under
`references/` and `scripts/` in its folder, such as playtest's engine notes.
Its prediction, trigger prompts and card are never delivered: they would give
the test away.
"""

from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .util import read_yaml, sha256_file

DELIVERED_DIRS = ("references", "scripts")


@dataclass
class Skill:
    name: str
    description: str
    body: str
    path: Path | None = None
    extra_frontmatter: dict = field(default_factory=dict)
    prediction: dict | None = None
    files: dict = field(default_factory=dict)  # path relative to the skill folder -> text

    def render(self) -> str:
        fm = {"name": self.name, "description": self.description, **self.extra_frontmatter}
        head = yaml.safe_dump(fm, sort_keys=False, allow_unicode=True, width=1000).strip()
        return f"---\n{head}\n---\n\n{self.body.strip()}\n"

    def delivered(self) -> str:
        """Everything that enters a builder's context with this skill: SKILL.md, then each reference file."""
        parts = [self.render().strip()] + [f'<file path="{rel}">\n{text.strip()}\n</file>' for rel, text in sorted(self.files.items())]
        return "\n\n".join(parts) + "\n"

    def digest(self) -> str | None:
        return sha256_file(self.path) if self.path else None


def parse_skill_text(text: str, path=None) -> Skill:
    if not text.startswith("---"):
        raise ValueError(f"{path or 'skill'}: SKILL.md must start with YAML frontmatter")
    _, fm_text, body = text.split("---", 2)
    fm = yaml.safe_load(fm_text) or {}
    name = fm.pop("name", None)
    desc = fm.pop("description", None)
    if not name or not desc:
        raise ValueError(f"{path or 'skill'}: frontmatter needs name and description")
    return Skill(name=name, description=desc, body=body.strip(), path=Path(path) if path else None, extra_frontmatter=fm)


def delivered_files(skill_dir) -> dict:
    """{path relative to the skill folder: absolute path} of the files delivered with SKILL.md."""
    skill_dir = Path(skill_dir)
    out = {}
    for d in DELIVERED_DIRS:
        for p in sorted((skill_dir / d).rglob("*")) if (skill_dir / d).is_dir() else []:
            if p.is_file():
                out[str(p.relative_to(skill_dir))] = p
    return out


def load_skill(skill_dir) -> Skill:
    skill_dir = Path(skill_dir)
    md = skill_dir / "SKILL.md"
    skill = parse_skill_text(md.read_text(), path=md)
    skill.files = {rel: p.read_text() for rel, p in delivered_files(skill_dir).items()}
    pred = skill_dir / "prediction.yaml"
    if pred.exists():
        skill.prediction = read_yaml(pred)
    return skill
