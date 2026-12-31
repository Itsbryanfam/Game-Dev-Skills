"use strict";

function createWorld() {
  return {
    phase: "title",
    elapsed: 0,
    points: 0,
    spawnTimer: 0,
    ship: { x: CONFIG.width / 2, y: CONFIG.ship.y },
    rocks: [],
  };
}

function startRound(world) {
  const previousPoints = world.points;
  Object.assign(world, createWorld(), { phase: "playing" });
  logTelemetry("start");
  if (previousPoints !== world.points) logTelemetry("points", { v: world.points });
}

function stepWorld(world, seconds, direction) {
  if (world.phase !== "playing") return;

  world.elapsed += seconds;
  moveShip(world.ship, seconds, direction);
  spawnRocks(world, seconds);
  moveRocks(world, seconds);

  if (world.rocks.some((rock) => rockHitsShip(rock, world.ship))) {
    endRound(world);
    return;
  }
  awardPoints(world);
}

function endRound(world) {
  world.phase = "over";
  logTelemetry("hit");
  logTelemetry("game_over", { points: world.points });
}

function moveShip(ship, seconds, direction) {
  const { halfWidth, speed } = CONFIG.ship;
  const x = ship.x + direction * speed * seconds;
  ship.x = Math.min(CONFIG.width - halfWidth, Math.max(halfWidth, x));
}

function easeToward({ start, limit, easeSeconds }, elapsed) {
  return limit + (start - limit) * Math.exp(-elapsed / easeSeconds);
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function spawnRocks(world, seconds) {
  world.spawnTimer -= seconds;
  if (world.spawnTimer > 0) return;
  world.spawnTimer += easeToward(CONFIG.spawnInterval, world.elapsed);
  world.rocks.push(createRock(world.elapsed));
}

function createRock(elapsed) {
  const { minRadius, maxRadius, speedJitter } = CONFIG.rock;
  const radius = randomBetween(minRadius, maxRadius);
  const jitter = randomBetween(1 - speedJitter, 1 + speedJitter);
  return {
    // Spawning across the full width, edges included, leaves no safe corner.
    x: randomBetween(0, CONFIG.width),
    y: -radius,
    radius,
    speed: easeToward(CONFIG.fallSpeed, elapsed) * jitter,
    angle: randomBetween(0, Math.PI * 2),
    spin: randomBetween(-1.8, 1.8),
    outline: Array.from({ length: 10 }, () => randomBetween(0.82, 1.05)),
  };
}

function moveRocks(world, seconds) {
  for (const rock of world.rocks) {
    rock.y += rock.speed * seconds;
    rock.angle += rock.spin * seconds;
  }
  world.rocks = world.rocks.filter((rock) => rock.y - rock.radius < CONFIG.height);
}

function shipCorners(ship) {
  const { halfWidth, halfHeight } = CONFIG.ship;
  return [
    { x: ship.x, y: ship.y - halfHeight },
    { x: ship.x + halfWidth, y: ship.y + halfHeight },
    { x: ship.x - halfWidth, y: ship.y + halfHeight },
  ];
}

function distanceToSegment(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const along = ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

function rockHitsShip(rock, ship) {
  // Slightly smaller than drawn, so grazing a jagged edge does not count.
  const reach = rock.radius * 0.9;
  const corners = shipCorners(ship);
  const edges = corners.map((from, i) => [from, corners[(i + 1) % corners.length]]);

  const inside = edges.every(
    ([from, to]) => (to.x - from.x) * (rock.y - from.y) - (to.y - from.y) * (rock.x - from.x) >= 0
  );
  return inside || edges.some(([from, to]) => distanceToSegment(rock, from, to) <= reach);
}

function awardPoints(world) {
  const points = Math.floor(world.elapsed * CONFIG.pointsPerSecond);
  if (points === world.points) return;
  world.points = points;
  logTelemetry("points", { v: points });
}
