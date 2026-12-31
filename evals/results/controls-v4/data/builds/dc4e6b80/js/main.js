"use strict";

(() => {
  // "title" | "playing" | "over"
  let screen = "title";
  let world = createWorld();
  let previousTime = null;
  let unsimulated = 0;

  function startRound() {
    screen = "playing";
    world = createWorld();
    unsimulated = 0;
    logEvent("start");
  }

  function endRound() {
    screen = "over";
    logEvent("hit");
    logEvent("game_over", { points: world.points });
  }

  function update(seconds) {
    if (stepWorld(world, input.direction(), seconds)) {
      endRound();
      return;
    }
    // The epsilon absorbs floating-point drift in the summed step time.
    const points = Math.floor(world.elapsed * CONFIG.pointsPerSecond + 1e-6);
    if (points !== world.points) {
      world.points = points;
      logEvent("points", { v: points });
    }
  }

  function frame(time) {
    const frameSeconds = previousTime === null ? 0 : (time - previousTime) / 1000;
    previousTime = time;
    unsimulated += Math.min(frameSeconds, CONFIG.maxFrameSeconds);
    while (unsimulated >= CONFIG.stepSeconds) {
      if (screen === "playing") update(CONFIG.stepSeconds);
      unsimulated -= CONFIG.stepSeconds;
    }
    renderer.draw(screen, world);
    requestAnimationFrame(frame);
  }

  input.handlers.start = () => {
    if (screen === "title") startRound();
  };
  input.handlers.restart = startRound;

  window.getPlayer = () => ({ x: world.ship.x, y: world.ship.y });

  requestAnimationFrame(frame);
})();
