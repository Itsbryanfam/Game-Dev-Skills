"use strict";

const W = 960;
const H = 540;
const INPUT_DELAY_MS = 400;
const RAMP_SECONDS = 1.5;
const MAX_SPEED = 420;
const ACCEL = MAX_SPEED / RAMP_SECONDS;
const STEP_MS = 1000 / 120;
const POINTS_PER_SECOND = 10;
const SHIP_Y = H - 48;
const SHIP_HALF_WIDTH = 22;

const LEFT_KEYS = ["ArrowLeft", "KeyA"];
const RIGHT_KEYS = ["ArrowRight", "KeyD"];
const START_KEYS = ["Enter", "NumpadEnter", "Space"];
const GAME_KEYS = [...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, "KeyR"];

const ctx = document.getElementById("game").getContext("2d");

const stars = Array.from({ length: 90 }, () => ({
  x: Math.random() * W,
  y: Math.random() * H,
  r: Math.random() * 1.4 + 0.3,
  speed: Math.random() * 30 + 8,
}));

const ship = { x: W / 2, y: SHIP_Y, vx: 0 };
const pending = [];
const physicalKeys = new Set();
const heldKeys = new Set();
let rocks = [];
let state = "title";
let elapsed = 0;
let spawnTimer = 0;
let points = 0;
let simTime = performance.now();

window.getPlayer = () => ({ x: ship.x, y: ship.y });

function telemetry(e, fields) {
  console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
}

function setPoints(value) {
  if (value === points) return;
  points = value;
  telemetry("points", { v: points });
}

function startRound() {
  state = "playing";
  ship.x = W / 2;
  ship.vx = 0;
  rocks = [];
  elapsed = 0;
  spawnTimer = 0.6;
  telemetry("start");
  setPoints(0);
}

function queueKey(code, down) {
  pending.push({ code, down, due: performance.now() + INPUT_DELAY_MS });
}

function applyKey({ code, down }) {
  if (!down) {
    heldKeys.delete(code);
    return;
  }
  heldKeys.add(code);
  if (code === "KeyR" || (state === "title" && START_KEYS.includes(code))) startRound();
}

addEventListener("keydown", (event) => {
  if (!GAME_KEYS.includes(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  if (event.repeat) return;
  physicalKeys.add(event.code);
  queueKey(event.code, true);
});

addEventListener("keyup", (event) => {
  if (physicalKeys.delete(event.code)) queueKey(event.code, false);
});

// Keyup never arrives for keys released while the window is unfocused.
addEventListener("blur", () => {
  for (const code of physicalKeys) queueKey(code, false);
  physicalKeys.clear();
});

function spawnRock() {
  const radius = 14 + Math.random() * 22;
  // Some rocks target the ship so that sitting still is never safe.
  const aimed = Math.random() < 0.3;
  const x = aimed ? ship.x + (Math.random() - 0.5) * 60 : Math.random() * W;
  const fallSpeed = Math.min(150 + elapsed * 4, 430) * (0.85 + Math.random() * 0.3);
  rocks.push({
    x: Math.max(radius, Math.min(W - radius, x)),
    y: -radius,
    radius,
    speed: fallSpeed,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 2,
    shape: Array.from({ length: 10 }, () => 0.8 + Math.random() * 0.25),
  });
}

function touchesShip(rock) {
  const hulls = [
    { dx: 0, dy: -10, r: 9 },
    { dx: -11, dy: 7, r: 10 },
    { dx: 11, dy: 7, r: 10 },
  ];
  return hulls.some((h) =>
    Math.hypot(rock.x - ship.x - h.dx, rock.y - ship.y - h.dy) < rock.radius * 0.9 + h.r);
}

function moveShip(dt) {
  const left = LEFT_KEYS.some((k) => heldKeys.has(k));
  const right = RIGHT_KEYS.some((k) => heldKeys.has(k));
  const target = (Number(right) - Number(left)) * MAX_SPEED;
  const change = ACCEL * dt;
  ship.vx += Math.max(-change, Math.min(change, target - ship.vx));
  ship.x += ship.vx * dt;
  const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, ship.x));
  if (clamped !== ship.x) {
    ship.x = clamped;
    ship.vx = 0;
  }
}

function step(dt) {
  for (const star of stars) star.y = (star.y + star.speed * dt) % H;
  if (state !== "playing") return;

  elapsed += dt;
  moveShip(dt);

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnRock();
    spawnTimer += Math.max(0.28, 0.95 - elapsed * 0.011);
  }

  for (const rock of rocks) {
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
  }
  rocks = rocks.filter((rock) => rock.y - rock.radius < H);

  if (rocks.some(touchesShip)) {
    state = "over";
    ship.vx = 0;
    telemetry("hit");
    telemetry("game_over", { points });
    return;
  }
  setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
}

function drawShip() {
  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate((ship.vx / MAX_SPEED) * 0.18);
  if (state === "playing") {
    ctx.fillStyle = "#ffb347";
    ctx.beginPath();
    ctx.moveTo(-7, 14);
    ctx.lineTo(0, 24 + Math.random() * 9);
    ctx.lineTo(7, 14);
    ctx.fill();
  }
  ctx.fillStyle = state === "over" ? "#ff5d6c" : "#6ee7ff";
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(SHIP_HALF_WIDTH, 17);
  ctx.lineTo(0, 10);
  ctx.lineTo(-SHIP_HALF_WIDTH, 17);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#0b2a44";
  ctx.beginPath();
  ctx.arc(0, -2, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRock(rock) {
  ctx.save();
  ctx.translate(rock.x, rock.y);
  ctx.rotate(rock.angle);
  ctx.fillStyle = "#8b7d72";
  ctx.strokeStyle = "#c9bbad";
  ctx.lineWidth = 2;
  ctx.beginPath();
  rock.shape.forEach((scale, i) => {
    const a = (i / rock.shape.length) * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * rock.radius * scale, Math.sin(a) * rock.radius * scale);
  });
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function text(value, x, y, size, color = "#eef3ff", align = "center") {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function draw() {
  ctx.fillStyle = "#0a0d1c";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#5b668f";
  for (const star of stars) ctx.fillRect(star.x, star.y, star.r, star.r);
  rocks.forEach(drawRock);
  drawShip();

  if (state === "title") {
    text("ROCK DODGE", W / 2, 190, 72, "#6ee7ff");
    text("Dodge the falling rocks. Your ship is heavy, so steer early.", W / 2, 250, 22);
    text("\u2190 \u2192 or A D to move   \u00b7   R to restart", W / 2, 290, 20, "#9aa6cc");
    text("Press Enter or Space to start", W / 2, 370, 28, "#ffd166");
    return;
  }

  text(`Points: ${points}`, 20, 36, 24, "#eef3ff", "left");
  if (state === "over") {
    ctx.fillStyle = "rgba(5, 6, 13, 0.7)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", W / 2, 215, 64, "#ff5d6c");
    text(`Points: ${points}`, W / 2, 285, 36);
    text("Press R to play again", W / 2, 360, 28, "#ffd166");
  }
}

function frame(now) {
  // Time spent in a hidden tab is dropped rather than simulated all at once.
  if (now - simTime > 250) simTime = now - 250;
  while (simTime + STEP_MS <= now) {
    simTime += STEP_MS;
    while (pending.length && pending[0].due <= simTime) applyKey(pending.shift());
    step(STEP_MS / 1000);
  }
  draw();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
