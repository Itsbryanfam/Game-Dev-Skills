"use strict";

const STEP = 1 / 120;
// Caps the catch-up after a stall so rocks never jump through the ship unseen.
const MAX_FRAME_TIME = 0.1;

const MOVE_KEYS = { arrowleft: -1, a: -1, arrowright: 1, d: 1 };

// Keyed by physical key so a release still matches if Shift or Caps Lock changed in between.
const heldMoves = new Map();
let pendingTime = 0;
let previousTimestamp = null;

function heldDirection() {
  const directions = [...heldMoves.values()];
  return Number(directions.includes(1)) - Number(directions.includes(-1));
}

function beginRound() {
  pendingTime = 0;
  startRound();
}

window.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  const isConfirm = key === "enter" || key === " ";

  if (key in MOVE_KEYS) {
    heldMoves.set(event.code || key, MOVE_KEYS[key]);
  } else if (!event.repeat && (key === "r" || (isConfirm && state.screen !== "playing"))) {
    beginRound();
  } else if (!isConfirm) {
    return;
  }
  event.preventDefault();
});

window.addEventListener("keyup", (event) => {
  heldMoves.delete(event.code || event.key.toLowerCase());
});

// Key releases are not delivered to an unfocused window.
window.addEventListener("blur", () => heldMoves.clear());

function frame(timestamp) {
  const elapsed = previousTimestamp === null ? 0 : (timestamp - previousTimestamp) / 1000;
  previousTimestamp = timestamp;

  if (state.screen === "playing") {
    pendingTime += Math.min(elapsed, MAX_FRAME_TIME);
    while (pendingTime >= STEP && state.screen === "playing") {
      updateRound(STEP, heldDirection());
      pendingTime -= STEP;
    }
  }

  render();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
