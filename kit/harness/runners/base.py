"""Agent runner interface. A runner turns (prompt, workspace, skills) into a build.

Runners that cannot report tokens leave them as None; the cost report says so
rather than guessing.
"""

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from pathlib import Path


@dataclass
class RunResult:
    status: str  # ok | error | timeout | pending
    duration_s: float | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    cache_read_tokens: int | None = None
    cache_write_tokens: int | None = None
    cost_usd: float | None = None
    turns: int | None = None
    skills_read: list[str] = field(default_factory=list)
    transcript: str | None = None
    note: str = ""

    def to_dict(self):
        return asdict(self)


class Runner(ABC):
    name = "base"
    # True only after a real end-to-end run on this harness.
    verified = False
    # Directory (relative to the workspace) where this agent discovers skills.
    skills_dir: str | None = None

    def __init__(self, model: str | None = None, **opts):
        self.model = model
        self.opts = opts

    def install_skills(self, workspace: Path, skills, nonce: str | None = None):
        if not self.skills_dir:
            raise NotImplementedError(f"{self.name} has no native skill directory")
        for s in skills:
            d = Path(workspace) / self.skills_dir / s.name
            d.mkdir(parents=True, exist_ok=True)
            text = s.render()
            if nonce:
                text = text.rstrip() + f"\n\n<!-- {nonce} -->\n"
            (d / "SKILL.md").write_text(text)
            for rel, body in s.files.items():
                (d / rel).parent.mkdir(parents=True, exist_ok=True)
                (d / rel).write_text(body)

    @abstractmethod
    def run(self, prompt: str, workspace: Path, timeout_s: int = 1800) -> RunResult:
        ...
