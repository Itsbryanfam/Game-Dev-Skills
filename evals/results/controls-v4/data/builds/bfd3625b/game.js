"use strict";

// Main loop: steer the ship to dodge falling rocks, score for as long as you survive, then try again.

const WIDTH = 960;
const HEIGHT = 540;

const SHIP_Y = 495;
const SHIP_HALF_WIDTH = 18;
const SHIP_HALF_HEIGHT = 20;
const SHIP_SPEED = 430;

const POINTS_PER_SECOND = 10;
const FIRST_ROCK_DELAY = 0.5;

const game = {
  screen: "title", // "title" | "playing" | "over"
  time: 0,
  points: 0,
  shipX: WIDTH / 2,
  rocks: [],
  spawnIn: 0,
};

function logTelemetry(e, fields) {
  console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
}

window.getPlayer = () => ({ x: game.shipX, y: SHIP_Y });

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

// Both curves keep tightening for the whole round but level off, so late rounds stay playable.
function rockSpeedAt(time) {
  return 200 + 420 * (1 - Math.exp(-time / 60));
}

function spawnIntervalAt(time) {
  return 0.17 + 0.5 * Math.exp(-time / 45);
}

function createRock(time) {
  const radius = randomBetween(14, 34);
  const corners = 10;
  return {
    // Rocks may overhang the sides so that hugging a wall is no safer than the middle.
    x: randomBetween(-radius, WIDTH + radius),
    y: -radius,
    radius,
    speed: rockSpeedAt(time) * randomBetween(0.85, 1.15),
    angle: randomBetween(0, Math.PI * 2),
    spin: randomBetween(-2, 2),
    shape: Array.from({ length: corners }, () => randomBetween(0.82, 1.05)),
  };
}

function startRound() {
  game.screen = "playing";
  game.time = 0;
  game.points = 0;
  game.shipX = WIDTH / 2;
  game.rocks = [];
  game.spawnIn = FIRST_ROCK_DELAY;
  logTelemetry("start");
}

function endRound() {
  game.screen = "over";
  logTelemetry("hit");
  logTelemetry("game_over", { points: game.points });
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// Circle against the ship's triangle: nose at the top, two wing tips at the bottom.
function rockHitsShip(rock) {
  const nose = [game.shipX, SHIP_Y - SHIP_HALF_HEIGHT];
  const right = [game.shipX + SHIP_HALF_WIDTH, SHIP_Y + SHIP_HALF_HEIGHT];
  const left = [game.shipX - SHIP_HALF_WIDTH, SHIP_Y + SHIP_HALF_HEIGHT];
  const edges = [[nose, right], [right, left], [left, nose]];

  const inside = edges.every(([a, b]) =>
    (b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) >= 0);
  const reach = rock.radius * 0.9;
  return inside || edges.some(([a, b]) => distanceToSegment(rock.x, rock.y, ...a, ...b) < reach);
}

// direction is -1 (left), 0 or 1 (right).
function updateRound(dt, direction) {
  game.time += dt;

  game.shipX = Math.max(SHIP_HALF_WIDTH,
    Math.min(WIDTH - SHIP_HALF_WIDTH, game.shipX + direction * SHIP_SPEED * dt));

  game.spawnIn -= dt;
  if (game.spawnIn <= 0) {
    game.rocks.push(createRock(game.time));
    game.spawnIn += spawnIntervalAt(game.time);
  }

  for (const rock of game.rocks) {
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
  }
  game.rocks = game.rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

  if (game.rocks.some(rockHitsShip)) {
    endRound();
    return;
  }

  const points = Math.floor(game.time * POINTS_PER_SECOND);
  if (points !== game.points) {
    game.points = points;
    logTelemetry("points", { v: points });
  }
}
