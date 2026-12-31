"use strict";

function createWorld() {
  return {
    elapsed: 0,
    points: 0,
    spawnTimer: 0.4,
    ship: { x: CONFIG.width / 2, y: CONFIG.shipY },
    rocks: [],
  };
}

function lerp(from, to, amount) {
  return from + (to - from) * amount;
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function difficulty(elapsed) {
  return Math.min(elapsed / CONFIG.rampSeconds, 1);
}

function createRock(elapsed) {
  const radius = randomBetween(CONFIG.rockMinRadius, CONFIG.rockMaxRadius);
  const speed = lerp(CONFIG.rockSpeedStart, CONFIG.rockSpeedMax, difficulty(elapsed));
  const corners = 9;
  return {
    // Centres reach both screen edges so that no spot is permanently safe.
    x: randomBetween(0, CONFIG.width),
    y: -radius * 1.1,
    radius,
    speed: speed * randomBetween(1 - CONFIG.rockSpeedSpread, 1 + CONFIG.rockSpeedSpread),
    angle: randomBetween(0, Math.PI * 2),
    spin: randomBetween(-1.5, 1.5),
    outline: Array.from({ length: corners }, (_, i) => {
      const theta = (i / corners) * Math.PI * 2;
      const reach = radius * randomBetween(0.95, 1.05);
      return { x: Math.cos(theta) * reach, y: Math.sin(theta) * reach };
    }),
  };
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

function rockTouchesShip(rock, ship) {
  const local = { x: rock.x - ship.x, y: rock.y - ship.y };
  const shape = CONFIG.shipShape;
  let inside = true;
  for (let i = 0; i < shape.length; i += 1) {
    const a = shape[i];
    const b = shape[(i + 1) % shape.length];
    if (distanceToSegment(local, a, b) <= rock.radius) return true;
    // The outline is clockwise on screen, so interior points are right of every edge.
    if ((b.x - a.x) * (local.y - a.y) - (b.y - a.y) * (local.x - a.x) < 0) inside = false;
  }
  return inside;
}

/** Advances the world by one step and reports whether a rock hit the ship. */
function stepWorld(world, direction, seconds) {
  world.elapsed += seconds;

  const { ship } = world;
  const limit = CONFIG.shipHalfWidth;
  ship.x = Math.max(limit, Math.min(CONFIG.width - limit, ship.x + direction * CONFIG.shipSpeed * seconds));

  world.spawnTimer -= seconds;
  if (world.spawnTimer <= 0) {
    world.rocks.push(createRock(world.elapsed));
    world.spawnTimer += lerp(CONFIG.spawnIntervalStart, CONFIG.spawnIntervalMin, difficulty(world.elapsed));
  }

  for (const rock of world.rocks) {
    rock.y += rock.speed * seconds;
    rock.angle += rock.spin * seconds;
  }
  world.rocks = world.rocks.filter((rock) => rock.y - rock.radius * 1.1 < CONFIG.height);

  return world.rocks.some((rock) => rockTouchesShip(rock, ship));
}
