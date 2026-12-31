'use strict';

const WIDTH = 960;
const HEIGHT = 540;
const STEP = 1 / 120;
const MAX_FRAME = 0.1;

const SHIP_SPEED = 460;
const SHIP_Y = HEIGHT - 40;
const SHIP_HALF_WIDTH = 18;
const SHIP_SHAPE = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

const POINTS_PER_SECOND = 10;
const ROCK_MIN_RADIUS = 14;
const ROCK_MAX_RADIUS = 32;
const ROCK_HIT_SCALE = 0.9;
const AIMED_ROCK_CHANCE = 0.25;
// Stops a Space or Enter pressed while dodging from skipping the game-over screen.
const GAME_OVER_LOCK = 0.5;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const ship = { x: WIDTH / 2, y: SHIP_Y };
const heldKeys = new Map();
const stars = Array.from({ length: 90 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  size: Math.random() < 0.8 ? 1.5 : 2.5,
  speed: 12 + Math.random() * 40,
}));

let state = 'title';
let rocks = [];
let points = 0;
let elapsed = 0;
let spawnTimer = 0;
let gameOverTime = 0;

function logEvent(name, fields) {
  console.log('TELEMETRY ' + JSON.stringify({ e: name, ...fields }));
}

window.getPlayer = () => ({ x: ship.x, y: ship.y });

function setPoints(value) {
  if (value === points) return;
  points = value;
  logEvent('points', { v: points });
}

function startRound() {
  state = 'playing';
  ship.x = WIDTH / 2;
  rocks = [];
  elapsed = 0;
  spawnTimer = 0.5;
  logEvent('start');
  setPoints(0);
}

function endRound() {
  state = 'gameover';
  gameOverTime = 0;
  logEvent('hit');
  logEvent('game_over', { points });
}

function rockSpeed(time) {
  return Math.min(190 + time * 7, 720);
}

function spawnInterval(time) {
  return Math.max(0.8 - time * 0.01, 0.18);
}

function spawnRock() {
  const radius = ROCK_MIN_RADIUS + Math.random() * (ROCK_MAX_RADIUS - ROCK_MIN_RADIUS);
  const x = Math.random() < AIMED_ROCK_CHANCE ? ship.x : Math.random() * WIDTH;
  const corners = 9;
  rocks.push({
    x: Math.min(Math.max(x, radius), WIDTH - radius),
    y: -radius,
    radius,
    speed: rockSpeed(elapsed),
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 3,
    shape: Array.from({ length: corners }, (_, i) => {
      const a = (i / corners) * Math.PI * 2;
      const r = radius * (0.82 + Math.random() * 0.18);
      return [Math.cos(a) * r, Math.sin(a) * r];
    }),
  });
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0), 1);
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function touchesShip(rock) {
  const px = rock.x - ship.x;
  const py = rock.y - ship.y;
  let inside = true;
  for (let i = 0; i < SHIP_SHAPE.length; i++) {
    const [ax, ay] = SHIP_SHAPE[i];
    const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
    if (distanceToSegment(px, py, ax, ay, bx, by) <= rock.radius * ROCK_HIT_SCALE) return true;
    if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
  }
  return inside;
}

function steering() {
  const held = new Set(heldKeys.values());
  return (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
}

function update(dt) {
  for (const star of stars) {
    star.y = (star.y + star.speed * dt) % HEIGHT;
  }

  if (state === 'gameover') gameOverTime += dt;
  if (state !== 'playing') return;

  elapsed += dt;
  ship.x = Math.min(
    Math.max(ship.x + steering() * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
    WIDTH - SHIP_HALF_WIDTH,
  );

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnRock();
    spawnTimer += spawnInterval(elapsed);
  }

  for (const rock of rocks) {
    rock.y += rock.speed * dt;
    rock.angle += rock.spin * dt;
  }
  rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

  if (rocks.some(touchesShip)) {
    endRound();
    return;
  }
  setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
}

function tracePolygon(shape) {
  ctx.beginPath();
  for (const [x, y] of shape) ctx.lineTo(x, y);
  ctx.closePath();
}

function drawShip() {
  ctx.save();
  ctx.translate(ship.x, ship.y);
  if (state === 'playing') {
    ctx.fillStyle = '#ffb23e';
    tracePolygon([[-7, 16], [7, 16], [0, 24 + Math.random() * 8]]);
    ctx.fill();
  }
  ctx.fillStyle = state === 'gameover' ? '#ff5a5f' : '#5ee7ff';
  tracePolygon(SHIP_SHAPE);
  ctx.fill();
  ctx.fillStyle = '#05060f';
  ctx.beginPath();
  ctx.arc(0, 1, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRock(rock) {
  ctx.save();
  ctx.translate(rock.x, rock.y);
  ctx.rotate(rock.angle);
  ctx.fillStyle = '#8d7f74';
  ctx.strokeStyle = '#d6c7b8';
  ctx.lineWidth = 2;
  tracePolygon(rock.shape);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawText(text, x, y, size, color = '#ffffff', align = 'center') {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function draw() {
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#6b7399';
  for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

  rocks.forEach(drawRock);
  drawShip();

  if (state === 'title') {
    drawText('ROCK DODGE', WIDTH / 2, 160, 72, '#5ee7ff');
    drawText('Dodge the falling rocks. Survive to score.', WIDTH / 2, 240, 24);
    drawText('\u2190 \u2192  or  A D  to move      R  to restart', WIDTH / 2, 290, 22, '#aab2d5');
    drawText('Press Enter or Space to start', WIDTH / 2, 370, 28, '#ffd166');
    return;
  }

  if (state === 'playing') {
    drawText(`Points: ${points}`, 20, 30, 26, '#ffffff', 'left');
    return;
  }

  ctx.fillStyle = 'rgba(5, 6, 15, 0.7)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawText('GAME OVER', WIDTH / 2, 180, 64, '#ff5a5f');
  drawText(`Points: ${points}`, WIDTH / 2, 260, 36);
  if (gameOverTime >= GAME_OVER_LOCK) {
    drawText('Press R, Enter or Space to play again', WIDTH / 2, 350, 26, '#ffd166');
  }
}

function keyAction(event) {
  switch (event.key.toLowerCase()) {
    case 'arrowleft':
    case 'a':
      return 'left';
    case 'arrowright':
    case 'd':
      return 'right';
    case 'enter':
    case ' ':
      return 'confirm';
    case 'r':
      return 'restart';
    default:
      return { KeyA: 'left', KeyD: 'right', KeyR: 'restart' }[event.code];
  }
}

window.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const action = keyAction(event);
  if (!action) return;
  event.preventDefault();

  if (action === 'left' || action === 'right') {
    heldKeys.set(event.code || event.key.toLowerCase(), action);
  } else if (event.repeat) {
    return;
  } else if (action === 'restart') {
    startRound();
  } else if (state === 'title' || (state === 'gameover' && gameOverTime >= GAME_OVER_LOCK)) {
    startRound();
  }
});

window.addEventListener('keyup', (event) => {
  heldKeys.delete(event.code || event.key.toLowerCase());
});

window.addEventListener('blur', () => heldKeys.clear());

function resize() {
  const bounds = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(bounds.width * ratio);
  canvas.height = Math.round(bounds.height * ratio);
}

window.addEventListener('resize', resize);
resize();

let lastTime = performance.now();
let pending = 0;

function frame(now) {
  pending += Math.min(Math.max((now - lastTime) / 1000, 0), MAX_FRAME);
  lastTime = now;
  while (pending >= STEP) {
    update(STEP);
    pending -= STEP;
  }
  draw();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
