"use strict";

const WIDTH = 960;
const HEIGHT = 540;
const STEP = 1 / 120;
const MAX_FRAME_TIME = 0.25;

const SHIP_SPEED = 460;
const SHIP_Y = HEIGHT - 40;
const SHIP_HALF_WIDTH = 22;
// Outline relative to the ship's center; used for both drawing and collision.
const SHIP_SHAPE = [[0, -22], [8, -4], [22, 16], [7, 11], [-7, 11], [-22, 16], [-8, -4]];

const ROCK_MIN_RADIUS = 14;
const ROCK_MAX_RADIUS = 34;
const ROCK_START_SPEED = 180;
const ROCK_SPEED_GAIN = 5;
const ROCK_MAX_SPEED = 620;
const SPAWN_START_INTERVAL = 0.8;
const SPAWN_MIN_INTERVAL = 0.16;
const SPAWN_RAMP_SECONDS = 25;
const AIMED_ROCK_EVERY = 4;

const POINTS_PER_SECOND = 10;

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");

const ship = { x: WIDTH / 2, y: SHIP_Y };
const stars = Array.from({ length: 70 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  speed: 8 + Math.random() * 22,
}));
const heldKeys = new Set();

let screen = "title";
let rocks = [];
let points = 0;
let elapsed = 0;
let spawnTimer = 0;
let spawnCount = 0;

window.getPlayer = () => ({ x: ship.x, y: ship.y });

function logEvent(name, fields) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}

function setPoints(total) {
  if (total === points) return;
  points = total;
  logEvent("points", { v: points });
}

function startRound() {
  screen = "playing";
  ship.x = WIDTH / 2;
  rocks = [];
  elapsed = 0;
  spawnTimer = SPAWN_START_INTERVAL;
  spawnCount = 0;
  logEvent("start");
  setPoints(0);
}

function endRound() {
  screen = "over";
  logEvent("hit");
  logEvent("game_over", { points });
}

function rockSpeed() {
  return Math.min(ROCK_MAX_SPEED, ROCK_START_SPEED + ROCK_SPEED_GAIN * elapsed);
}

function spawnInterval() {
  return Math.max(SPAWN_MIN_INTERVAL, SPAWN_START_INTERVAL / (1 + elapsed / SPAWN_RAMP_SECONDS));
}

function spawnRock() {
  spawnCount += 1;
  const radius = ROCK_MIN_RADIUS + Math.random() * (ROCK_MAX_RADIUS - ROCK_MIN_RADIUS);
  // Some rocks drop straight at the ship so that sitting still is never safe.
  const x = spawnCount % AIMED_ROCK_EVERY === 0
    ? ship.x
    : radius + Math.random() * (WIDTH - 2 * radius);
  const corners = Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * Math.PI * 2;
    const reach = radius * (0.85 + Math.random() * 0.2);
    return [Math.cos(angle) * reach, Math.sin(angle) * reach];
  });
  rocks.push({
    x: Math.min(WIDTH - radius, Math.max(radius, x)),
    y: -radius,
    radius,
    corners,
    angle: 0,
    spin: (Math.random() - 0.5) * 3,
  });
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function touchesShip(rock) {
  const px = rock.x - ship.x;
  const py = rock.y - ship.y;
  const reach = rock.radius * 0.9;
  let inside = false;
  for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
    const a = SHIP_SHAPE[i];
    const b = SHIP_SHAPE[j];
    if (distanceToSegment(px, py, a, b) <= reach) return true;
    if ((a[1] > py) !== (b[1] > py) && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

function steering() {
  const left = heldKeys.has("arrowleft") || heldKeys.has("a");
  const right = heldKeys.has("arrowright") || heldKeys.has("d");
  return Number(right) - Number(left);
}

function update(dt) {
  for (const star of stars) {
    star.y = (star.y + star.speed * dt) % HEIGHT;
  }
  if (screen !== "playing") return;

  elapsed += dt;
  ship.x = Math.min(
    WIDTH - SHIP_HALF_WIDTH,
    Math.max(SHIP_HALF_WIDTH, ship.x + steering() * SHIP_SPEED * dt),
  );

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnRock();
    spawnTimer += spawnInterval();
  }

  const speed = rockSpeed();
  for (const rock of rocks) {
    rock.y += speed * dt;
    rock.angle += rock.spin * dt;
  }
  rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

  if (rocks.some(touchesShip)) {
    endRound();
    return;
  }
  setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
}

function tracePolygon(corners) {
  ctx.beginPath();
  for (const [x, y] of corners) ctx.lineTo(x, y);
  ctx.closePath();
}

function drawShip() {
  ctx.save();
  ctx.translate(ship.x, ship.y);
  if (screen === "playing") {
    ctx.fillStyle = "#ffb03a";
    tracePolygon([[-6, 11], [0, 19 + Math.random() * 7], [6, 11]]);
    ctx.fill();
  }
  ctx.fillStyle = screen === "over" ? "#ff5a4f" : "#5ce1ff";
  tracePolygon(SHIP_SHAPE);
  ctx.fill();
  ctx.fillStyle = "#0b1020";
  ctx.beginPath();
  ctx.arc(0, -2, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRock(rock) {
  ctx.save();
  ctx.translate(rock.x, rock.y);
  ctx.rotate(rock.angle);
  ctx.fillStyle = "#8d7b6c";
  ctx.strokeStyle = "#d8c3ad";
  ctx.lineWidth = 2;
  tracePolygon(rock.corners);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#6b5b4f";
  ctx.beginPath();
  ctx.arc(rock.radius * 0.3, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawText(text, x, y, size, color = "#f2f5ff", align = "center") {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function render() {
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "#4a5578";
  for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

  for (const rock of rocks) drawRock(rock);
  drawShip();

  if (screen === "title") {
    drawText("ROCK DODGE", WIDTH / 2, 150, 72, "#5ce1ff");
    drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 230, 24);
    drawText("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 280, 22, "#aab4d4");
    drawText("Press Enter or Space to start", WIDTH / 2, 360, 28, "#ffd166");
  } else if (screen === "playing") {
    drawText(`Points: ${points}`, 20, 30, 26, "#f2f5ff", "left");
  } else {
    ctx.fillStyle = "rgba(5, 8, 18, 0.7)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5a4f");
    drawText(`Points: ${points}`, WIDTH / 2, 270, 40);
    drawText("Press R to play again", WIDTH / 2, 350, 28, "#ffd166");
  }
}

window.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key.startsWith("arrow") || key === " " || key === "enter") event.preventDefault();
  heldKeys.add(key);
  if (event.repeat) return;
  if (key === "r" || (screen === "title" && (key === "enter" || key === " "))) startRound();
});

window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => heldKeys.clear());

let previousTime = performance.now();
let pendingTime = 0;

function frame(time) {
  pendingTime += Math.min(MAX_FRAME_TIME, Math.max(0, (time - previousTime) / 1000));
  previousTime = time;
  while (pendingTime >= STEP) {
    update(STEP);
    pendingTime -= STEP;
  }
  render();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
