"use strict";

const KEY_ACTIONS = Object.freeze({
  arrowleft: "left",
  a: "left",
  arrowright: "right",
  d: "right",
  enter: "start",
  " ": "start",
  r: "restart",
});

function createInput(onPress) {
  const heldKeys = new Set();

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const action = KEY_ACTIONS[key];
    if (!action) return;
    event.preventDefault();
    heldKeys.add(key);
    if (!event.repeat) onPress(action);
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.key.toLowerCase());
  });

  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => heldKeys.clear());

  const isHeld = (action) => [...heldKeys].some((key) => KEY_ACTIONS[key] === action);

  return {
    direction: () => Number(isHeld("right")) - Number(isHeld("left")),
  };
}
