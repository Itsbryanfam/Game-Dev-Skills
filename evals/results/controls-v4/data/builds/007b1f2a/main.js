"use strict";

const LEFT_KEYS = ["ArrowLeft", "KeyA"];
const RIGHT_KEYS = ["ArrowRight", "KeyD"];
const START_KEYS = ["Enter", "NumpadEnter", "Space"];
const GAME_KEYS = [...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, "KeyR"];

const heldKeys = new Set();

function steerDirection() {
  const left = LEFT_KEYS.some((key) => heldKeys.has(key));
  const right = RIGHT_KEYS.some((key) => heldKeys.has(key));
  return Number(right) - Number(left);
}

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey || !GAME_KEYS.includes(event.code)) return;
  event.preventDefault();
  heldKeys.add(event.code);
  if (event.repeat) return;

  if (event.code === "KeyR" || (game.screen === "title" && START_KEYS.includes(event.code))) {
    startRound();
  }
});

window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
window.addEventListener("blur", () => heldKeys.clear());

window.getPlayer = () => ({ x: game.shipX, y: CONFIG.ship.y });

let previousTime = null;
let pendingTime = 0;

function frame(timestamp) {
  const time = timestamp / 1000;
  if (previousTime !== null) {
    pendingTime += Math.min(time - previousTime, CONFIG.maxFrameTime);
  }
  previousTime = time;

  while (pendingTime >= CONFIG.step) {
    updateGame(CONFIG.step, steerDirection());
    pendingTime -= CONFIG.step;
  }

  render(time);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
