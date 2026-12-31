"use strict";

const WIDTH = 960;
const HEIGHT = 540;
const STEP = 1 / 120;
const MAX_FRAME = 0.1;

const SHIP_SPEED = 440;
const SHIP_HALF_WIDTH = 18;
const SHIP_NOSE = 20;
const SHIP_TAIL = 16;

const POINTS_PER_SECOND = 10;
const FIRST_ROCK_DELAY = 0.6;
const START_INTERVAL = 0.8;
const MIN_INTERVAL = 0.2;
const INTERVAL_DROP = 0.008;
const START_SPEED = 170;
const MAX_SPEED = 620;
const SPEED_GAIN = 5;
// Every Nth rock falls straight at the ship, so standing still is never safe.
const AIMED_EVERY = 4;

const canvas = document.getElementById("game");
const context = canvas.getContext("2d");

const ship = { x: WIDTH / 2, y: HEIGHT - 44 };
const rocks = [];
const stars = Array.from({ length: 80 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  size: Math.random() < 0.8 ? 1 : 2,
  speed: 8 + Math.random() * 24,
}));
const heldKeys = new Set();

let state = "title";
let points = 0;
let elapsed = 0;
let spawnTimer = 0;
let rockCount = 0;

window.getPlayer = () => ({ x: ship.x, y: ship.y });

function logEvent(name, fields) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}

function setPoints(value) {
  if (value === points) return;
  points = value;
  logEvent("points", { v: points });
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function startRound() {
  state = "playing";
  ship.x = WIDTH / 2;
  rocks.length = 0;
  elapsed = 0;
  spawnTimer = FIRST_ROCK_DELAY;
  rockCount = 0;
  logEvent("start");
  setPoints(0);
}

function endRound() {
  state = "gameOver";
  logEvent("hit");
  logEvent("game_over", { points });
}

function spawnRock() {
  rockCount += 1;
  const radius = randomBetween(14, 32);
  const x = rockCount % AIMED_EVERY === 0 ? ship.x : randomBetween(radius, WIDTH - radius);
  const speed = Math.min(MAX_SPEED, START_SPEED + SPEED_GAIN * elapsed) * randomBetween(0.9, 1.1);
  const corners = 10;
  const outline = Array.from({ length: corners }, (_, i) => {
    const angle = (i / corners) * Math.PI * 2;
    const distance = radius * randomBetween(0.85, 1.1);
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
  });
  rocks.push({
    x: clamp(x, radius, WIDTH - radius),
    y: -radius * 1.1,
    radius,
    speed,
    angle: 0,
    spin: randomBetween(-1.5, 1.5),
    outline,
  });
}

function shipCorners() {
  return [
    { x: ship.x, y: ship.y - SHIP_NOSE },
    { x: ship.x + SHIP_HALF_WIDTH, y: ship.y + SHIP_TAIL },
    { x: ship.x - SHIP_HALF_WIDTH, y: ship.y + SHIP_TAIL },
  ];
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

function rockHitsShip(rock) {
  const corners = shipCorners();
  const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
  const inside = edges.every(
    ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0
  );
  // Slightly smaller than the drawn outline so grazes feel fair.
  const reach = rock.radius * 0.9;
  return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) < reach);
}

function moveStars(dt) {
  for (const star of stars) {
    star.y = (star.y + star.speed * dt) % HEIGHT;
  }
}

function update(dt) {
  if (state === "gameOver") return;
  moveStars(dt);
  if (state !== "playing") return;

  elapsed += dt;
  setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

  const left = heldKeys.has("arrowleft") || heldKeys.has("a");
  const right = heldKeys.has("arrowright") || heldKeys.has("d");
  const direction = Number(right) - Number(left);
  ship.x = clamp(ship.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH, WIDTH - SHIP_HALF_WIDTH);

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnRock();
    spawnTimer += Math.max(MIN_INTERVAL, START_INTERVAL - INTERVAL_DROP * elapsed);
  }

  for (let i = rocks.length - 1; i >= 0; i -= 1) {
    const rock = rocks[i];
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
    if (rockHitsShip(rock)) {
      endRound();
      return;
    }
    if (rock.y - rock.radius * 1.1 > HEIGHT) rocks.splice(i, 1);
  }
}

function drawPolygon(corners, fill, stroke) {
  context.beginPath();
  for (const corner of corners) context.lineTo(corner.x, corner.y);
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = 2;
    context.stroke();
  }
}

function drawText(text, x, y, size, color = "#fff", align = "center") {
  context.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
  context.fillStyle = color;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillText(text, x, y);
}

function drawShip() {
  if (state === "playing") {
    const flame = 10 + Math.random() * 6;
    drawPolygon(
      [
        { x: ship.x - 7, y: ship.y + SHIP_TAIL },
        { x: ship.x + 7, y: ship.y + SHIP_TAIL },
        { x: ship.x, y: ship.y + SHIP_TAIL + flame },
      ],
      "#ffa63d"
    );
  }
  drawPolygon(shipCorners(), state === "gameOver" ? "#ff5a5a" : "#5ee6ff", "#fff");
}

function drawRock(rock) {
  context.save();
  context.translate(rock.x, rock.y);
  context.rotate(rock.angle);
  drawPolygon(rock.outline, "#8a7563", "#d8c3ad");
  context.restore();
}

function draw() {
  context.fillStyle = "#0b0e1a";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#6f7899";
  for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);

  if (state === "title") {
    drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#5ee6ff");
    drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 255, 22);
    drawText("Move: Left / Right or A / D     Restart: R", WIDTH / 2, 300, 20, "#aab3d1");
    drawText("Press Enter or Space to start", WIDTH / 2, 380, 26, "#ffd166");
    drawShip();
    return;
  }

  for (const rock of rocks) drawRock(rock);
  drawShip();

  if (state === "playing") {
    drawText(`Points: ${points}`, 20, 28, 24, "#fff", "left");
    return;
  }

  context.fillStyle = "rgba(5, 7, 14, 0.55)";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5a5a");
  drawText(`Points: ${points}`, WIDTH / 2, 270, 36);
  drawText("Press R to play again", WIDTH / 2, 360, 26, "#ffd166");
}

function resizeCanvas() {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = WIDTH * ratio;
  canvas.height = HEIGHT * ratio;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if ([" ", "enter", "arrowleft", "arrowright"].includes(key)) event.preventDefault();
  heldKeys.add(key);
  if (event.repeat) return;
  if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
});

window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => heldKeys.clear());
window.addEventListener("resize", resizeCanvas);

let previousTime = null;
let pending = 0;

function frame(time) {
  if (previousTime !== null) pending += Math.min(MAX_FRAME, (time - previousTime) / 1000);
  previousTime = time;
  while (pending >= STEP) {
    update(STEP);
    pending -= STEP;
  }
  draw();
  requestAnimationFrame(frame);
}

resizeCanvas();
requestAnimationFrame(frame);
