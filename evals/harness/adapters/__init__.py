from .browser import BrowserAdapter
from .godot import GodotAdapter

ADAPTERS = {"browser": BrowserAdapter, "godot": GodotAdapter}


def get_adapter(name: str):
    try:
        return ADAPTERS[name]()
    except KeyError:
        raise SystemExit(f"unknown engine adapter '{name}'. Known: {', '.join(ADAPTERS)}")
