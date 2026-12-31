"""Adapter interface: everything engine-specific lives behind these four methods.

An adapter launches a build, drives it with a compiled input plan, and writes a
normalized capture that the engine-neutral core reads:

  out_dir/frames/NNNNNN.jpg   captured frames
  out_dir/frames.jsonl        {"i", "t", "file"}   t = ms from plan start
  out_dir/events.jsonl        {"k": "frame"|"input"|"pos"|"tel"|"error"|"log"|"state"|"focus"|"click"|"input_away", "t", ...}
  out_dir/play.json           summary written by the adapter

state:      {"v": {...}} the game's state hook, whenever it changes
focus:      {"v": "out"|"in"|...} what the game was told about window focus
click:      {"x", "y", "label", "via", "missed", "away"} a click the plan made
input_away: {"code", "down"} a key event made while the window was away, never delivered
"""

from abc import ABC, abstractmethod
from pathlib import Path


class Adapter(ABC):
    name = "base"

    @abstractmethod
    def hooks_text(self, brief) -> str:
        """Engine-specific test-hook instructions appended to every builder prompt."""

    @abstractmethod
    def validate_build(self, build_dir: Path) -> tuple[bool, str]:
        """Cheap structural check that the build has the expected entry point."""

    @abstractmethod
    def play(self, build_dir: Path, brief, compiled_plan: dict, out_dir: Path, seed: int | None = None) -> dict:
        """Run the build under the plan and write the normalized capture."""

    def export_for_human(self, build_dir: Path, out_dir: Path) -> Path | None:
        """Produce a browser-playable copy for the human A/B page, or None."""
        return None


def events_text(brief) -> str:
    lines = []
    for name, desc in brief.events.items():
        lines.append(f"   - `{name}`: {desc}")
    return "\n".join(lines)


def state_text(brief) -> str:
    return "\n".join(f"   - `{name}`: {desc}" for name, desc in brief.state.items())
