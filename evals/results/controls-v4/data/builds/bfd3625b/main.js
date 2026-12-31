"use strict";

const STEP = 1 / 120;
// Caps the catch-up after a stall (such as a hidden tab) so rocks never jump into the ship.
const MAX_FRAME = 0.1;

const LEFT_KEYS = ["arrowleft", "a"];
const RIGHT_KEYS = ["arrowright", "d"];

const heldKeys = new Set();

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  const key = event.key.toLowerCase();
  if (LEFT_KEYS.includes(key) || RIGHT_KEYS.includes(key)) {
    heldKeys.add(key);
  } else if (!event.repeat) {
    if (key === "r") {
      startRound();
    } else if ((key === "enter" || key === " ") && game.screen === "title") {
      startRound();
    }
  }
  if (key === " " || key.startsWith("arrow")) event.preventDefault();
});

window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
// A key released while the window is unfocused sends no keyup.
window.addEventListener("blur", () => heldKeys.clear());

function steerDirection() {
  const left = LEFT_KEYS.some((key) => heldKeys.has(key));
  const right = RIGHT_KEYS.some((key) => heldKeys.has(key));
  return Number(right) - Number(left);
}

let previousTime = performance.now();
let unsimulated = 0;

function frame(now) {
  unsimulated += Math.min(MAX_FRAME, Math.max(0, now - previousTime) / 1000);
  previousTime = now;

  while (unsimulated >= STEP) {
    if (game.screen === "playing") updateRound(STEP, steerDirection());
    unsimulated -= STEP;
  }

  render(now / 1000);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
