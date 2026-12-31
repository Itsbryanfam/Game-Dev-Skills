"use strict";

// Main loop: steer the ship to dodge falling rocks, score points for surviving,
// and when a rock hits, see the total and play again.

const WIDTH = 960;
const HEIGHT = 540;
const STEP = 1 / 120;
const MAX_FRAME = 0.25;

const SHIP_SPEED = 420;
const SHIP_HALF_WIDTH = 20;
const SHIP_HALF_HEIGHT = 22;

const POINTS_PER_SECOND = 10;
const FIRST_ROCK_DELAY = 0.6;
const ROCK_MIN_RADIUS = 16;
const ROCK_MAX_RADIUS = 34;
const ROCK_SPAWN_OVERHANG = 20;
const START_FALL_SPEED = 180;
const MAX_FALL_SPEED = 520;
const FALL_SPEED_GAIN = 6;
const START_SPAWN_INTERVAL = 0.9;
const MIN_SPAWN_INTERVAL = 0.22;
const SPAWN_INTERVAL_DROP = 0.012;

const KEY_DIRECTIONS = { arrowleft: -1, a: -1, arrowright: 1, d: 1 };

const canvas = document.getElementById("screen");
const context = canvas.getContext("2d");

const player = { x: WIDTH / 2, y: HEIGHT - 40 };
const heldKeys = new Set();
const stars = Array.from({ length: 90 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  size: Math.random() < 0.8 ? 1 : 2,
}));

let screen = "title";
let rocks = [];
let elapsed = 0;
let spawnTimer = 0;
let points = 0;

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function setPoints(total) {
  if (total === points) return;
  points = total;
  logEvent("points", { v: points });
}

function startRound() {
  screen = "playing";
  rocks = [];
  elapsed = 0;
  spawnTimer = FIRST_ROCK_DELAY;
  player.x = WIDTH / 2;
  logEvent("start");
  setPoints(0);
}

function endRound() {
  screen = "gameOver";
  logEvent("hit");
  logEvent("game_over", { points });
}

function spawnRock() {
  const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
  const baseSpeed = Math.min(MAX_FALL_SPEED, START_FALL_SPEED + FALL_SPEED_GAIN * elapsed);
  const corners = 10;
  rocks.push({
    // Overhanging the sides keeps the edges as dangerous as the middle.
    x: randomBetween(-ROCK_SPAWN_OVERHANG, WIDTH + ROCK_SPAWN_OVERHANG),
    y: -radius,
    radius,
    speed: baseSpeed * randomBetween(0.85, 1.15),
    angle: 0,
    spin: randomBetween(-2, 2),
    outline: Array.from({ length: corners }, (_, i) => {
      const direction = (i / corners) * Math.PI * 2;
      const reach = radius * randomBetween(0.82, 1.05);
      return { x: Math.cos(direction) * reach, y: Math.sin(direction) * reach };
    }),
  });
}

function shipCorners() {
  return [
    { x: player.x, y: player.y - SHIP_HALF_HEIGHT },
    { x: player.x + SHIP_HALF_WIDTH, y: player.y + SHIP_HALF_HEIGHT },
    { x: player.x - SHIP_HALF_WIDTH, y: player.y + SHIP_HALF_HEIGHT },
  ];
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

function rockHitsShip(rock) {
  // Slightly smaller than drawn, so a near miss on a jagged edge is not a hit.
  const reach = rock.radius * 0.9;
  const corners = shipCorners();
  const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
  const inside = edges.every(
    ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0
  );
  return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) < reach);
}

function moveShip(seconds) {
  const directions = new Set([...heldKeys].map((key) => KEY_DIRECTIONS[key]));
  const direction = (directions.has(1) ? 1 : 0) - (directions.has(-1) ? 1 : 0);
  const x = player.x + direction * SHIP_SPEED * seconds;
  player.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, x));
}

function update(seconds) {
  if (screen !== "playing") return;

  elapsed += seconds;
  moveShip(seconds);

  spawnTimer -= seconds;
  if (spawnTimer <= 0) {
    spawnRock();
    spawnTimer += Math.max(
      MIN_SPAWN_INTERVAL,
      START_SPAWN_INTERVAL - SPAWN_INTERVAL_DROP * elapsed
    );
  }

  for (const rock of rocks) {
    rock.y += rock.speed * seconds;
    rock.angle += rock.spin * seconds;
  }
  rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

  if (rocks.some(rockHitsShip)) {
    endRound();
    return;
  }
  setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
}

function tracePolygon(corners) {
  context.beginPath();
  for (const corner of corners) context.lineTo(corner.x, corner.y);
  context.closePath();
}

function drawShip() {
  if (screen === "playing") {
    context.fillStyle = "#ff9f43";
    tracePolygon([
      { x: player.x - 7, y: player.y + SHIP_HALF_HEIGHT },
      { x: player.x + 7, y: player.y + SHIP_HALF_HEIGHT },
      { x: player.x, y: player.y + SHIP_HALF_HEIGHT + randomBetween(8, 16) },
    ]);
    context.fill();
  }
  context.fillStyle = screen === "gameOver" ? "#ff5a5f" : "#4fd1ff";
  tracePolygon(shipCorners());
  context.fill();
  context.fillStyle = "#05070f";
  context.beginPath();
  context.arc(player.x, player.y + 4, 5, 0, Math.PI * 2);
  context.fill();
}

function drawRock(rock) {
  context.save();
  context.translate(rock.x, rock.y);
  context.rotate(rock.angle);
  context.fillStyle = "#8d8478";
  context.strokeStyle = "#c9bfae";
  context.lineWidth = 2;
  tracePolygon(rock.outline);
  context.fill();
  context.stroke();
  context.restore();
}

function drawText(text, y, size, color = "#f4f6ff", x = WIDTH / 2, align = "center") {
  context.fillStyle = color;
  context.font = `bold ${size}px system-ui, sans-serif`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillText(text, x, y);
}

function draw() {
  context.fillStyle = "#05070f";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#4a5378";
  for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);

  for (const rock of rocks) drawRock(rock);
  drawShip();

  if (screen === "title") {
    drawText("ROCK DODGE", 170, 72, "#ffd166");
    drawText("Dodge the falling rocks. Survive to score.", 250, 24);
    drawText("Move with \u2190 \u2192 or A D", 300, 22, "#aab3d6");
    drawText("Press Enter or Space to start", 370, 28);
    drawText("R restarts at any time", 415, 18, "#aab3d6");
  } else if (screen === "playing") {
    drawText(`Points: ${points}`, 28, 24, "#f4f6ff", 20, "left");
  } else {
    context.fillStyle = "rgba(5, 7, 15, 0.7)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", 180, 64, "#ff5a5f");
    drawText(`Points: ${points}`, 265, 40, "#ffd166");
    drawText("Press R to play again", 355, 28);
  }
}

window.addEventListener("keydown", (event) => {
  // Leave browser shortcuts such as Ctrl+R alone.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();

  if (key in KEY_DIRECTIONS) {
    heldKeys.add(key);
  } else if (key === "r") {
    if (!event.repeat) startRound();
  } else if (key === "enter" || key === " ") {
    if (!event.repeat && screen === "title") startRound();
  } else {
    return;
  }
  event.preventDefault();
});

window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => heldKeys.clear());

let previousTime = null;
let unsimulated = 0;

function frame(time) {
  if (previousTime !== null) {
    unsimulated += Math.min(MAX_FRAME, (time - previousTime) / 1000);
  }
  previousTime = time;
  while (unsimulated >= STEP) {
    update(STEP);
    unsimulated -= STEP;
  }
  draw();
  requestAnimationFrame(frame);
}

exposePlayer(player);
requestAnimationFrame(frame);
