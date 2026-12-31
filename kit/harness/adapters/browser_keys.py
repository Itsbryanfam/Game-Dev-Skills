"""Key events for the browser adapter, sent through the DevTools protocol.

The adapter sends keys itself rather than through Playwright's keyboard, which
keeps its own record of held keys per page: a key released while the game's
window was away would stay held there, and the next press of it would arrive as
a repeat. The parameters are Playwright's: its US layout (exported from
Playwright 1.66.1 into us_keyboard_layout.json) and its Chromium key dispatch,
so the page sees the events Playwright would send.
"""

import json
from pathlib import Path

LAYOUT = json.loads((Path(__file__).parent / "us_keyboard_layout.json").read_text())
MODIFIER_BITS = {"Alt": 1, "Control": 2, "Meta": 4, "Shift": 8}
KEYPAD = 3


def describe(code, shift=False, other_modifiers=False):
    d = LAYOUT.get(code)
    if d is None:
        raise ValueError(f"unknown key code: {code}")
    desc = {"key": d.get("key", ""), "keyCode": d.get("keyCode", 0),
            "keyCodeWithoutLocation": d.get("keyCodeWithoutLocation", d.get("keyCode", 0)),
            "text": d.get("text", ""), "location": d.get("location", 0)}
    if len(desc["key"]) == 1:
        desc["text"] = desc["key"]
    if shift and d.get("shiftKey"):
        desc.update(key=d["shiftKey"], text=d["shiftKey"])
        if d.get("shiftKeyCode"):
            desc.update(keyCode=d["shiftKeyCode"], keyCodeWithoutLocation=d["shiftKeyCode"])
    if other_modifiers:
        desc["text"] = ""
    return desc


class Keys:
    """Held modifiers, tracked as Playwright's keyboard tracks them."""

    def __init__(self):
        self.modifiers = set()

    def message(self, code, down, repeat=False):
        """Input.dispatchKeyEvent parameters for one key-down or key-up."""
        shift = "Shift" in self.modifiers
        d = describe(code, shift, len(self.modifiers) > 1 or (len(self.modifiers) == 1 and not shift))
        if d["key"] in MODIFIER_BITS:
            if down:
                self.modifiers.add(d["key"])
            else:
                self.modifiers.discard(d["key"])
        mask = sum(MODIFIER_BITS[m] for m in self.modifiers)
        common = {"modifiers": mask, "windowsVirtualKeyCode": d["keyCodeWithoutLocation"], "code": code,
                  "key": d["key"], "location": d["location"], "isKeypad": d["location"] == KEYPAD}
        if not down:
            return {"type": "keyUp", **common}
        return {"type": "keyDown" if d["text"] else "rawKeyDown", **common, "commands": [], "text": d["text"],
                "unmodifiedText": d["text"], "autoRepeat": bool(repeat)}
