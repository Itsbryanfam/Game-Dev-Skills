"use strict";

// Main loop: steer the ship to dodge falling rocks, earning points while you
// survive, until a rock hits and you play again.

const world = createWorld();
const render = createRenderer(document.getElementById("screen"));

const input = createInput((action) => {
  if (action === "restart" || (action === "start" && world.phase === "title")) {
    startRound(world);
  }
});

window.getPlayer = () => ({ x: world.ship.x, y: world.ship.y });

let previousTime = null;
let unsimulated = 0;

function frame(timeMs) {
  const frameSeconds = previousTime === null ? 0 : (timeMs - previousTime) / 1000;
  previousTime = timeMs;
  unsimulated += Math.min(frameSeconds, CONFIG.maxFrameSeconds);

  while (unsimulated >= CONFIG.stepSeconds) {
    stepWorld(world, CONFIG.stepSeconds, input.direction());
    unsimulated -= CONFIG.stepSeconds;
  }

  render(world, timeMs / 1000);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
