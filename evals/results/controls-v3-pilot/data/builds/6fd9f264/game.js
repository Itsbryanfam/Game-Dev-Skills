"use strict";

const WIDTH = 960;
const HEIGHT = 540;
const STEP = 1 / 60;

const SHIP_SPEED = 430;
const SHIP_Y = HEIGHT - 44;
const SHIP_HALF_WIDTH = 22;
// Outline relative to the ship position; used for both drawing and collision.
const SHIP_HULL = [[0, -24], [SHIP_HALF_WIDTH, 16], [0, 8], [-SHIP_HALF_WIDTH, 16]];

const POINTS_PER_SECOND = 10;
const RAMP_SECONDS = 90;
const FALL_SPEED = { start: 180, end: 520 };
const SPAWN_GAP = { start: 0.8, end: 0.2 };
const AIMED_ROCK_EVERY = 4;

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");

const stars = Array.from({ length: 70 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  speed: 12 + Math.random() * 30,
}));

const heldKeys = new Map();
const ship = { x: WIDTH / 2, y: SHIP_Y };
let state = "title";
let rocks = [];
let elapsed = 0;
let points = 0;
let spawnTimer = 0;
let spawnCount = 0;

window.getPlayer = () => ({ x: ship.x, y: ship.y });

function logEvent(name, fields) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}

function setPoints(value) {
  if (value === points) return;
  points = value;
  logEvent("points", { v: points });
}

function startRound() {
  state = "playing";
  ship.x = WIDTH / 2;
  rocks = [];
  elapsed = 0;
  spawnTimer = 0.5;
  spawnCount = 0;
  logEvent("start");
  setPoints(0);
}

function endRound() {
  state = "over";
  logEvent("hit");
  logEvent("game_over", { points });
}

function ramp(range) {
  const t = Math.min(elapsed / RAMP_SECONDS, 1);
  return range.start + (range.end - range.start) * t;
}

function spawnRock() {
  const radius = 14 + Math.random() * 20;
  spawnCount += 1;
  // Some rocks drop straight at the ship so that no spot is safe to sit in.
  const aimed = spawnCount % AIMED_ROCK_EVERY === 0;
  const x = aimed ? ship.x : Math.random() * WIDTH;
  const corners = 9;
  rocks.push({
    x: Math.max(radius, Math.min(WIDTH - radius, x)),
    y: -radius,
    radius,
    speed: ramp(FALL_SPEED) * (0.85 + Math.random() * 0.3),
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 3,
    shape: Array.from({ length: corners }, (_, i) => {
      const a = (i / corners) * Math.PI * 2;
      const r = radius * (0.82 + Math.random() * 0.22);
      return [Math.cos(a) * r, Math.sin(a) * r];
    }),
  });
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function hitsShip(rock) {
  const px = rock.x - ship.x;
  const py = rock.y - ship.y;
  const reach = rock.radius * 0.9;
  let inside = false;
  for (let i = 0, j = SHIP_HULL.length - 1; i < SHIP_HULL.length; j = i++) {
    const [ax, ay] = SHIP_HULL[i];
    const [bx, by] = SHIP_HULL[j];
    if (distanceToSegment(px, py, SHIP_HULL[i], SHIP_HULL[j]) <= reach) return true;
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
      inside = !inside;
    }
  }
  return inside;
}

function steering() {
  const directions = new Set(heldKeys.values());
  return (directions.has("right") ? 1 : 0) - (directions.has("left") ? 1 : 0);
}

function update(dt) {
  for (const star of stars) {
    star.y = (star.y + star.speed * dt) % HEIGHT;
  }
  if (state !== "playing") return;

  elapsed += dt;
  ship.x = Math.max(
    SHIP_HALF_WIDTH,
    Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + steering() * SHIP_SPEED * dt),
  );

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnRock();
    spawnTimer += ramp(SPAWN_GAP);
  }

  for (const rock of rocks) {
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
  }
  rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

  if (rocks.some(hitsShip)) {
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
  if (state === "playing") {
    ctx.fillStyle = "#ffb347";
    tracePolygon([[-7, 12], [0, 24 + Math.random() * 8], [7, 12]]);
    ctx.fill();
  }
  ctx.fillStyle = state === "over" ? "#ff5c5c" : "#5ce1ff";
  tracePolygon(SHIP_HULL);
  ctx.fill();
  ctx.restore();
}

function drawRock(rock) {
  ctx.save();
  ctx.translate(rock.x, rock.y);
  ctx.rotate(rock.angle);
  tracePolygon(rock.shape);
  ctx.fillStyle = "#8d7b6c";
  ctx.strokeStyle = "#d6c3ae";
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawText(text, x, y, size, color = "#ffffff", align = "center") {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function render() {
  ctx.fillStyle = "#0b1022";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "#4a5578";
  for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

  for (const rock of rocks) drawRock(rock);
  drawShip();

  if (state === "title") {
    drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#5ce1ff");
    drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 24);
    drawText("Move: \u2190 \u2192 or A / D     Restart: R", WIDTH / 2, 295, 22, "#aab4d4");
    drawText("Press Enter or Space to start", WIDTH / 2, 380, 28, "#ffd966");
  } else if (state === "playing") {
    drawText(`Points: ${points}`, 20, 30, 26, "#ffffff", "left");
  } else {
    ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5c5c");
    drawText(`Points: ${points}`, WIDTH / 2, 265, 36);
    drawText("Press R to play again", WIDTH / 2, 360, 28, "#ffd966");
  }
}

function keyAction(event) {
  const key = event.key.toLowerCase();
  if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
  if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
  if (key === "r" || event.code === "KeyR") return "restart";
  if (key === "enter" || key === " " || event.code === "Space") return "start";
  return null;
}

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const action = keyAction(event);
  if (!action) return;
  event.preventDefault();

  if (action === "left" || action === "right") {
    heldKeys.set(event.code || event.key.toLowerCase(), action);
  } else if (!event.repeat) {
    if (action === "restart" && state !== "title") startRound();
    if (action === "start" && state === "title") startRound();
  }
});

window.addEventListener("keyup", (event) => {
  heldKeys.delete(event.code || event.key.toLowerCase());
});

window.addEventListener("blur", () => heldKeys.clear());

let lastTime = performance.now();
let pending = 0;

function frame(now) {
  // Capped so that returning to a background tab does not skip the round ahead.
  pending += Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  while (pending >= STEP) {
    update(STEP);
    pending -= STEP;
  }
  render();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
