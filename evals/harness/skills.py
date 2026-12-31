"""Load skills (SKILL.md with YAML frontmatter) and their pre-registered predictions."""

from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .util import read_yaml, sha256_file


@dataclass
class Skill:
    name: str
    description: str
    body: str
    path: Path | None = None
    extra_frontmatter: dict = field(default_factory=dict)
    prediction: dict | None = None

    def render(self) -> str:
        fm = {"name": self.name, "description": self.description, **self.extra_frontmatter}
        head = yaml.safe_dump(fm, sort_keys=False, allow_unicode=True, width=1000).strip()
        return f"---\n{head}\n---\n\n{self.body.strip()}\n"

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


def load_skill(skill_dir) -> Skill:
    skill_dir = Path(skill_dir)
    md = skill_dir / "SKILL.md"
    skill = parse_skill_text(md.read_text(), path=md)
    pred = skill_dir / "prediction.yaml"
    if pred.exists():
        skill.prediction = read_yaml(pred)
    return skill
