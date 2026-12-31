"""Game briefs: the task text, controls, telemetry contract and scripted input plan.

`state` asks the game for a state hook the adapters sample every frame, with
one entry per field the brief needs. The usual fields are hp, lives, points,
turn, hostiles (a list of {x, y}), screen (a short name such as "title",
"play" or "game_over") and paused. `buttons` asks a game that draws its
buttons itself (on a canvas, or outside Godot's Control nodes) to list them,
so the input plan can click them by label.
"""

from dataclasses import dataclass, field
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
    state: dict = field(default_factory=dict)
    buttons: str | None = None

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
        state=dict(d.get("state") or {}),
        buttons=d.get("buttons"),
    )
