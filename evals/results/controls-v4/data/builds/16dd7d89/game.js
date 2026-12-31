"use strict";

// Main loop: steer the ship to dodge falling rocks, earning points while you
// survive as the rocks speed up and multiply, until one hits and you play again.
(() => {
  const { width, height, stepSeconds, maxFrameSeconds, pointsPerSecond, ship, rock } = CONFIG;

  const state = {
    mode: "title", // "title" | "playing" | "over"
    x: width / 2,
    rocks: [],
    points: 0,
    elapsed: 0,
    spawnIn: 0,
  };

  function setPoints(points) {
    if (points === state.points) return;
    state.points = points;
    logEvent("points", { v: points });
  }

  function startRound() {
    state.mode = "playing";
    state.x = width / 2;
    state.rocks = [];
    state.elapsed = 0;
    state.spawnIn = 0.5;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state.mode = "over";
    logEvent("hit");
    logEvent("game_over", { points: state.points });
  }

  function ramp(start, limit, rampSeconds) {
    return limit + ((start - limit) * rampSeconds) / (rampSeconds + state.elapsed);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    const radius = randomBetween(rock.minRadius, rock.maxRadius);
    const corners = 9;
    const outline = Array.from({ length: corners }, (_, index) => {
      const angle = (index / corners) * Math.PI * 2;
      const reach = radius * randomBetween(0.9, 1.1);
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });
    const speed = ramp(rock.startSpeed, rock.limitSpeed, rock.speedRampSeconds);

    state.rocks.push({
      // Centres span the full width so that hugging an edge is not safe.
      x: randomBetween(0, width),
      y: -radius * 1.1,
      radius,
      outline,
      speed: speed * randomBetween(1 - rock.speedJitter, 1 + rock.speedJitter),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - along * dx, py - ay - along * dy);
  }

  function hitsShip({ x, y, radius }) {
    const corners = shipOutline(state.x, ship.y);
    const edges = corners.map((from, index) => [from, corners[(index + 1) % corners.length]]);
    const isInside = edges.every(([[ax, ay], [bx, by]]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0);
    return isInside || edges.some(([from, to]) => distanceToSegment(x, y, from, to) < radius);
  }

  function step(seconds) {
    if (state.mode !== "playing") return;

    state.elapsed += seconds;
    const moved = state.x + Input.direction() * ship.speed * seconds;
    state.x = Math.max(ship.halfWidth, Math.min(width - ship.halfWidth, moved));

    state.spawnIn -= seconds;
    if (state.spawnIn <= 0) {
      spawnRock();
      state.spawnIn += ramp(rock.startInterval, rock.limitInterval, rock.intervalRampSeconds);
    }

    for (const falling of state.rocks) falling.y += falling.speed * seconds;
    state.rocks = state.rocks.filter((falling) => falling.y - falling.radius * 1.1 < height);

    if (state.rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(state.elapsed * pointsPerSecond));
  }

  let previousTime = null;
  let unsimulated = 0;

  function frame(time) {
    if (previousTime !== null) {
      // Capped so that returning to a background tab does not skip ahead.
      unsimulated += Math.min((time - previousTime) / 1000, maxFrameSeconds);
    }
    previousTime = time;

    while (unsimulated >= stepSeconds) {
      step(stepSeconds);
      unsimulated -= stepSeconds;
    }

    Renderer.draw(state);
    requestAnimationFrame(frame);
  }

  window.getPlayer = () => ({ x: state.x, y: ship.y });

  Input.listen({
    onStart: () => {
      if (state.mode !== "playing") startRound();
    },
    onRestart: startRound,
  });

  requestAnimationFrame(frame);
})();
