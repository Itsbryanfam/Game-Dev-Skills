"""Game briefs: the task text, controls, telemetry contract and scripted input plan."""

from dataclasses import dataclass
from pathlib import Path

from .util import read_yaml, resolve, sha256_file


@dataclass
class Brief:
    id: str
    title: str
    text: str
    controls: list[str]
    events: dict
    input_plan: dict
    metrics: dict
    viewport: tuple[int, int]
    engines: list[str]
    path: Path

    def digest(self) -> str:
        return sha256_file(self.path)


def load_brief(path, base=None) -> Brief:
    p = resolve(path, base)
    if p.is_dir():
        p = p / "brief.yaml"
    d = read_yaml(p)
    return Brief(
        id=d["id"],
        title=d["title"],
        text=d["brief"].strip(),
        controls=list(d.get("controls", [])),
        events=d.get("events", {}),
        input_plan=d.get("input_plan", {}),
        metrics=d.get("metrics", {}),
        viewport=tuple(d.get("viewport", [960, 540])),
        engines=list(d.get("engines", ["browser"])),
        path=p,
    )
