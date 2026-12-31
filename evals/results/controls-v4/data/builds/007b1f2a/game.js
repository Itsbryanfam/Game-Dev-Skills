"use strict";

// Main loop: steer the ship to dodge ever faster, more frequent rocks, earning points
// for every moment survived until one hits, then play again.

const game = {
  screen: "title",
  elapsed: 0,
  points: 0,
  shipX: CONFIG.width / 2,
  rocks: [],
  spawnTimer: 0,
  spawnCount: 0,
};

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function setPoints(points) {
  if (points === game.points) return;
  game.points = points;
  logEvent("points", { v: points });
}

function startRound() {
  game.screen = "playing";
  game.elapsed = 0;
  game.shipX = CONFIG.width / 2;
  game.rocks = [];
  game.spawnTimer = CONFIG.rock.startInterval;
  game.spawnCount = 0;
  logEvent("start");
  setPoints(0);
}

function endRound() {
  game.screen = "over";
  logEvent("hit");
  logEvent("game_over", { points: game.points });
}

function createRock() {
  const settings = CONFIG.rock;
  const radius = randomBetween(settings.minRadius, settings.maxRadius);
  game.spawnCount += 1;
  const aimed = game.spawnCount % settings.aimedEvery === 0;
  const x = aimed ? game.shipX : randomBetween(radius, CONFIG.width - radius);
  const baseSpeed = Math.min(settings.maxSpeed, settings.startSpeed + settings.speedGain * game.elapsed);
  const jitter = randomBetween(1 - settings.speedJitter, 1 + settings.speedJitter);

  return {
    x: clamp(x, radius, CONFIG.width - radius),
    y: -radius,
    radius,
    speed: baseSpeed * jitter,
    angle: randomBetween(0, Math.PI * 2),
    spin: randomBetween(-1.8, 1.8),
    outline: Array.from({ length: 11 }, () => randomBetween(0.82, 1)),
  };
}

function shipVertices() {
  const { y, halfWidth, halfHeight } = CONFIG.ship;
  return [
    { x: game.shipX, y: y - halfHeight },
    { x: game.shipX + halfWidth, y: y + halfHeight },
    { x: game.shipX - halfWidth, y: y + halfHeight },
  ];
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function rockHitsShip(rock) {
  const vertices = shipVertices();
  const edges = vertices.map((a, i) => [a, vertices[(i + 1) % vertices.length]]);
  // The vertices run clockwise on screen, so an inside point has a positive cross product with every edge.
  const inside = edges.every(
    ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0,
  );
  const reach = rock.radius * CONFIG.rock.hitScale;
  return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) <= reach);
}

// direction is -1 (left), 0 or 1 (right).
function updateGame(dt, direction) {
  if (game.screen !== "playing") return;

  const { halfWidth, speed } = CONFIG.ship;
  game.elapsed += dt;
  game.shipX = clamp(game.shipX + direction * speed * dt, halfWidth, CONFIG.width - halfWidth);

  game.spawnTimer -= dt;
  if (game.spawnTimer <= 0) {
    const { startInterval, intervalDecay, minInterval } = CONFIG.rock;
    game.rocks.push(createRock());
    game.spawnTimer += Math.max(minInterval, startInterval - intervalDecay * game.elapsed);
  }

  for (const rock of game.rocks) {
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
  }
  game.rocks = game.rocks.filter((rock) => rock.y - rock.radius < CONFIG.height);

  if (game.rocks.some(rockHitsShip)) {
    endRound();
    return;
  }

  setPoints(Math.floor(game.elapsed * CONFIG.pointsPerSecond));
}
