"use strict";

const FIELD = { width: 960, height: 540 };

const SHIP = {
  y: FIELD.height - 42,
  halfWidth: 22,
  speed: 460,
  // Circles relative to the ship's centre, kept inside the drawn hull.
  hitCircles: [
    { x: 0, y: -8, r: 9 },
    { x: -11, y: 8, r: 9 },
    { x: 11, y: 8, r: 9 },
  ],
};

const POINTS_PER_SECOND = 10;
const AIMED_ROCK_CHANCE = 0.25;

function fallSpeedAt(time) {
  return Math.min(180 + time * 5, 620);
}

function spawnIntervalAt(time) {
  return Math.max(0.85 / (1 + time / 30), 0.2);
}

const state = {
  screen: "title",
  shipX: FIELD.width / 2,
  rocks: [],
  time: 0,
  spawnTimer: 0,
  points: 0,
};

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function setPoints(points) {
  if (points === state.points) return;
  state.points = points;
  logTelemetry("points", { v: points });
}

function startRound() {
  state.screen = "playing";
  state.shipX = FIELD.width / 2;
  state.rocks = [];
  state.time = 0;
  state.spawnTimer = 0.5;
  logTelemetry("start");
  setPoints(0);
}

function createRock() {
  const radius = randomBetween(14, 34);
  // Some rocks drop on the ship's position so that standing still is never safe.
  const x = Math.random() < AIMED_ROCK_CHANCE
    ? state.shipX
    : randomBetween(radius, FIELD.width - radius);
  const corners = 10;
  return {
    x: Math.min(Math.max(x, radius), FIELD.width - radius),
    y: -radius,
    radius,
    speed: fallSpeedAt(state.time) * randomBetween(0.85, 1.15),
    angle: randomBetween(0, Math.PI * 2),
    spin: randomBetween(-2, 2),
    outline: Array.from({ length: corners }, (_, i) => {
      const direction = (i / corners) * Math.PI * 2;
      const reach = radius * randomBetween(0.9, 1.1);
      return { x: Math.cos(direction) * reach, y: Math.sin(direction) * reach };
    }),
  };
}

function rockHitsShip(rock) {
  return SHIP.hitCircles.some((circle) => {
    const dx = rock.x - (state.shipX + circle.x);
    const dy = rock.y - (SHIP.y + circle.y);
    return Math.hypot(dx, dy) < rock.radius * 0.93 + circle.r;
  });
}

function endRound() {
  state.screen = "over";
  logTelemetry("hit");
  logTelemetry("game_over", { points: state.points });
}

/** Advances a round by dt seconds; direction is -1, 0 or 1. */
function updateRound(dt, direction) {
  state.time += dt;

  state.shipX = Math.min(
    Math.max(state.shipX + direction * SHIP.speed * dt, SHIP.halfWidth),
    FIELD.width - SHIP.halfWidth,
  );

  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    state.rocks.push(createRock());
    state.spawnTimer += spawnIntervalAt(state.time);
  }

  for (const rock of state.rocks) {
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
  }
  state.rocks = state.rocks.filter((rock) => rock.y - rock.radius * 1.1 < FIELD.height);

  if (state.rocks.some(rockHitsShip)) {
    endRound();
    return;
  }
  setPoints(Math.floor(state.time * POINTS_PER_SECOND));
}

window.getPlayer = () => ({ x: state.shipX, y: SHIP.y });
