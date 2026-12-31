"use strict";

// Main loop: steer the ship to dodge rocks that fall ever faster and more often,
// earning points until one hits, then play again.

const STEP_SECONDS = 1 / 120;
const MAX_FRAME_SECONDS = 0.1;
const SHIP_SPEED = 420;
const POINTS_PER_SECOND = 10;

// Difficulty ramps with round time and levels off so that late rounds stay dodgeable.
const ROCK_SPEED = { start: 180, perSecond: 5, max: 600 };
const SPAWN_GAP = { start: 0.8, perSecond: -0.008, min: 0.18 };
const ROCK_RADIUS = { min: 16, max: 34 };

const state = {
  screen: "title",
  ship: { x: WIDTH / 2, y: HEIGHT - 40 },
  rocks: [],
  points: 0,
  elapsed: 0,
  spawnTimer: 0,
};

const heldKeys = new Set();

window.getPlayer = () => ({ x: state.ship.x, y: state.ship.y });

function logEvent(name, fields = {}) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}

function setPoints(total) {
  if (total === state.points) return;
  state.points = total;
  logEvent("points", { v: total });
}

function startRound() {
  state.screen = "playing";
  state.ship.x = WIDTH / 2;
  state.rocks = [];
  state.elapsed = 0;
  state.spawnTimer = SPAWN_GAP.start;
  logEvent("start");
  setPoints(0);
}

function endRound() {
  state.screen = "over";
  logEvent("hit");
  logEvent("game_over", { points: state.points });
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function createRock() {
  const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
  const speed = Math.min(ROCK_SPEED.max, ROCK_SPEED.start + ROCK_SPEED.perSecond * state.elapsed);
  const corners = 10;
  return {
    // Spawning past the side edges keeps the corners as dangerous as the middle.
    x: randomBetween(-radius, WIDTH + radius),
    y: -radius,
    radius,
    speed: speed * randomBetween(0.9, 1.1),
    angle: 0,
    spin: randomBetween(-2, 2),
    outline: Array.from({ length: corners }, (_, i) => {
      const direction = (i / corners) * Math.PI * 2;
      const distance = radius * randomBetween(0.9, 1.05);
      return { x: Math.cos(direction) * distance, y: Math.sin(direction) * distance };
    }),
  };
}

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const along = ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

function touchesShip(rock) {
  const center = { x: rock.x - state.ship.x, y: rock.y - state.ship.y };
  let inside = true;
  for (let i = 0; i < SHIP_SHAPE.length; i++) {
    const start = SHIP_SHAPE[i];
    const end = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
    if (distanceToSegment(center, start, end) <= rock.radius * 0.95) return true;
    const side = (end.x - start.x) * (center.y - start.y) - (end.y - start.y) * (center.x - start.x);
    if (side < 0) inside = false;
  }
  return inside;
}

function update(seconds) {
  if (state.screen !== "playing") return;

  const goLeft = heldKeys.has("ArrowLeft") || heldKeys.has("KeyA");
  const goRight = heldKeys.has("ArrowRight") || heldKeys.has("KeyD");
  const direction = Number(goRight) - Number(goLeft);
  const x = state.ship.x + direction * SHIP_SPEED * seconds;
  state.ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, x));

  state.elapsed += seconds;
  state.spawnTimer -= seconds;
  if (state.spawnTimer <= 0) {
    state.rocks.push(createRock());
    state.spawnTimer += Math.max(SPAWN_GAP.min, SPAWN_GAP.start + SPAWN_GAP.perSecond * state.elapsed);
  }

  for (const rock of state.rocks) {
    rock.y += rock.speed * seconds;
    rock.angle += rock.spin * seconds;
  }
  state.rocks = state.rocks.filter((rock) => rock.y - rock.radius * 1.05 < HEIGHT);

  if (state.rocks.some(touchesShip)) {
    endRound();
    return;
  }
  setPoints(Math.floor(state.elapsed * POINTS_PER_SECOND));
}

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code.startsWith("Arrow") || event.code === "Space") event.preventDefault();
  heldKeys.add(event.code);
  if (event.repeat) return;

  const startsFromTitle = event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Space";
  if (event.code === "KeyR" || (state.screen === "title" && startsFromTitle)) {
    startRound();
  }
});

window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
window.addEventListener("blur", () => heldKeys.clear());

let previousTime = null;
let pendingSeconds = 0;

function frame(time) {
  if (previousTime !== null) {
    pendingSeconds += Math.min(MAX_FRAME_SECONDS, (time - previousTime) / 1000);
  }
  previousTime = time;
  while (pendingSeconds >= STEP_SECONDS) {
    update(STEP_SECONDS);
    pendingSeconds -= STEP_SECONDS;
  }
  drawScene(state);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
