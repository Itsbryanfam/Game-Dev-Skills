"use strict";

// Main loop: steer the ship to dodge falling rocks, earning points while you survive,
// until one hits; then see the total and play again.

const WIDTH = 960;
const HEIGHT = 540;

const STEPS_PER_SECOND = 120;
const STEP = 1 / STEPS_PER_SECOND;
const STEPS_PER_POINT = 12;
const MAX_FRAME_TIME = 0.1;

const SHIP_SPEED = 420;
const SHIP_Y = HEIGHT - 48;
const SHIP_HALF_WIDTH = 20;
// Outline relative to the ship's position; used for both drawing and collision.
const SHIP_HULL = [
  { x: 0, y: -22 },
  { x: SHIP_HALF_WIDTH, y: 16 },
  { x: -SHIP_HALF_WIDTH, y: 16 },
];

const ROCK_MIN_RADIUS = 14;
const ROCK_MAX_RADIUS = 34;
const FIRST_ROCK_DELAY = 0.5;

const ship = { x: WIDTH / 2, y: SHIP_Y };
const heldKeys = new Set();
const stars = Array.from({ length: 90 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  size: Math.random() < 0.8 ? 1 : 2,
}));

let screen = "title"; // "title" | "playing" | "gameOver"
let rocks = [];
let points = 0;
let roundSteps = 0;
let spawnTimer = 0;

function logEvent(e, fields = {}) {
  console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
}

window.getPlayer = () => ({ x: ship.x, y: ship.y });

// Difficulty

function rockSpeed(seconds) {
  return Math.min(180 + 6 * seconds, 640);
}

function spawnInterval(seconds) {
  return Math.max(0.9 - 0.012 * seconds, 0.22);
}

// Rules

function startRound() {
  screen = "playing";
  ship.x = WIDTH / 2;
  rocks = [];
  points = 0;
  roundSteps = 0;
  spawnTimer = FIRST_ROCK_DELAY;
  logEvent("start");
}

function endRound() {
  screen = "gameOver";
  logEvent("hit");
  logEvent("game_over", { points });
}

function createRock(seconds) {
  const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
  const corners = 10;
  return {
    // May overhang either side, so the screen edges are no safer than the middle.
    x: randomBetween(-radius, WIDTH + radius),
    y: -radius * 1.1,
    radius,
    speed: rockSpeed(seconds) * randomBetween(0.85, 1.15),
    angle: randomBetween(0, Math.PI * 2),
    spin: randomBetween(-1.5, 1.5),
    outline: Array.from({ length: corners }, (_, i) => {
      const a = (i / corners) * Math.PI * 2;
      const r = radius * randomBetween(0.92, 1.08);
      return { x: Math.cos(a) * r, y: Math.sin(a) * r };
    }),
  };
}

function moveShip() {
  const left = heldKeys.has("arrowleft") || heldKeys.has("a");
  const right = heldKeys.has("arrowright") || heldKeys.has("d");
  const direction = Number(right) - Number(left);
  const x = ship.x + direction * SHIP_SPEED * STEP;
  ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, x));
}

function updateRound() {
  roundSteps += 1;
  const seconds = roundSteps * STEP;

  moveShip();

  spawnTimer -= STEP;
  if (spawnTimer <= 0) {
    rocks.push(createRock(seconds));
    spawnTimer += spawnInterval(seconds);
  }

  for (const rock of rocks) {
    rock.y += rock.speed * STEP;
    rock.angle += rock.spin * STEP;
  }
  rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

  if (rocks.some(rockHitsShip)) {
    endRound();
    return;
  }

  const total = Math.floor(roundSteps / STEPS_PER_POINT);
  if (total !== points) {
    points = total;
    logEvent("points", { v: points });
  }
}

// Collision

function rockHitsShip(rock) {
  const hull = SHIP_HULL.map((p) => ({ x: ship.x + p.x, y: ship.y + p.y }));
  let centerInside = true;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if (distanceToSegment(rock, a, b) <= rock.radius) return true;
    const side = (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x);
    if (side < 0) centerInside = false;
  }
  return centerInside;
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

// Input

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  const key = event.key.toLowerCase();
  if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
  heldKeys.add(key);

  if (event.repeat) return;
  if (key === "r") startRound();
  else if (screen === "title" && (key === "enter" || key === " ")) startRound();
});

window.addEventListener("keyup", (event) => {
  heldKeys.delete(event.key.toLowerCase());
});

window.addEventListener("blur", () => heldKeys.clear());

// Drawing

const context = document.getElementById("screen").getContext("2d");

function tracePolygon(vertices) {
  context.beginPath();
  for (const p of vertices) context.lineTo(p.x, p.y);
  context.closePath();
}

function drawBackground() {
  context.fillStyle = "#0b0e1a";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#5b6488";
  for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);
}

function drawShip() {
  context.save();
  context.translate(ship.x, ship.y);
  context.fillStyle = "#ff9f43";
  tracePolygon([{ x: -7, y: 16 }, { x: 7, y: 16 }, { x: 0, y: 28 }]);
  context.fill();
  context.fillStyle = "#4fd1ff";
  tracePolygon(SHIP_HULL);
  context.fill();
  context.fillStyle = "#0b0e1a";
  context.beginPath();
  context.arc(0, 2, 5, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function drawRock(rock) {
  context.save();
  context.translate(rock.x, rock.y);
  context.rotate(rock.angle);
  tracePolygon(rock.outline);
  context.fillStyle = "#8d7b6a";
  context.fill();
  context.strokeStyle = "#c4b09a";
  context.lineWidth = 2;
  context.stroke();
  context.restore();
}

function drawText(text, x, y, size, color = "#ffffff", align = "center") {
  context.font = `bold ${size}px monospace`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function drawTitle() {
  drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#4fd1ff");
  drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 22);
  drawText("Move: Left / Right or A / D    Restart: R", WIDTH / 2, 290, 20, "#aab3d5");
  drawText("Press Enter or Space to start", WIDTH / 2, 370, 26, "#ffd166");
}

function drawGameOver() {
  context.fillStyle = "rgba(0, 0, 0, 0.6)";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff6b6b");
  drawText(`Points: ${points}`, WIDTH / 2, 275, 36);
  drawText("Press R to play again", WIDTH / 2, 360, 26, "#ffd166");
}

function draw() {
  drawBackground();
  if (screen === "title") {
    drawShip();
    drawTitle();
    return;
  }
  rocks.forEach(drawRock);
  drawShip();
  if (screen === "playing") drawText(`Points: ${points}`, 16, 24, 22, "#ffffff", "left");
  else drawGameOver();
}

// Frame loop: fixed steps so the game plays the same at any frame rate.

let lastTime = performance.now();
let pendingTime = 0;

function frame(time) {
  pendingTime += Math.min(Math.max(time - lastTime, 0) / 1000, MAX_FRAME_TIME);
  lastTime = time;
  while (pendingTime >= STEP) {
    if (screen === "playing") updateRound();
    pendingTime -= STEP;
  }
  draw();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
