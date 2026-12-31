'use strict';

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.25;

  const SHIP_Y = 500;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_SPEED = 420;
  // Triangle relative to the ship position; used for both drawing and collision.
  const SHIP_HULL = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  const ROCK_SPEED = { start: 180, end: 520 };
  const SPAWN_INTERVAL = { start: 0.85, end: 0.22 };
  const ROCK_RADIUS = { min: 14, max: 32 };
  // Every Nth rock falls straight at the ship, so sitting still is never safe.
  const AIMED_EVERY = 4;

  const BINDINGS = {
    ArrowLeft: 'left',
    KeyA: 'left',
    a: 'left',
    A: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    d: 'right',
    D: 'right',
    Enter: 'begin',
    NumpadEnter: 'begin',
    Space: 'begin',
    ' ': 'begin',
    KeyR: 'restart',
    r: 'restart',
    R: 'restart',
  };

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
    speed: 12 + Math.random() * 36,
  }));

  const held = { left: new Set(), right: new Set() };
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let state = 'title';
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  function logEvent(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent('points', { v: points });
  }

  function startRound() {
    state = 'playing';
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    spawnCount = 0;
    logEvent('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    logEvent('hit');
    logEvent('game_over', { points });
  }

  function lerp(range, t) {
    return range.start + (range.end - range.start) * t;
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock(difficulty) {
    const r = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    spawnCount += 1;
    const x = spawnCount % AIMED_EVERY === 0 ? ship.x : randomBetween(r, WIDTH - r);
    const corners = 9;
    const shape = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = r * randomBetween(0.85, 1.05);
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });
    rocks.push({
      x: Math.min(Math.max(x, r), WIDTH - r),
      y: -r,
      r,
      shape,
      angle: 0,
      spin: randomBetween(-1.5, 1.5),
      speed: lerp(ROCK_SPEED, difficulty) * randomBetween(0.9, 1.1),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function rockHitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    // Slightly smaller than drawn, so grazes go the player's way.
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < SHIP_HULL.length; i += 1) {
      const a = SHIP_HULL[i];
      const b = SHIP_HULL[(i + 1) % SHIP_HULL.length];
      if (distanceToSegment(px, py, a, b) < reach) return true;
      if ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.min(
      Math.max(ship.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    const difficulty = Math.min(elapsed / RAMP_SECONDS, 1);
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock(difficulty);
      spawnTimer += lerp(SPAWN_INTERVAL, difficulty);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.05 < HEIGHT);

    if (rocks.some(rockHitsShip)) endRound();
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === 'playing') {
      ctx.fillStyle = '#ffb347';
      tracePolygon([[-7, 16], [7, 16], [0, 24 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5d5d' : '#5ee7ff';
    tracePolygon(SHIP_HULL);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = '#8d7b6c';
    ctx.strokeStyle = '#d6c3ad';
    ctx.lineWidth = 2;
    tracePolygon(rock.shape);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color = '#fff', x = WIDTH / 2, align = 'center') {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#7f8bb3';
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      drawText('ROCK DODGE', 170, 72, '#5ee7ff');
      drawText('Dodge the falling rocks. Survive to score.', 245, 22, '#c5cbe0');
      drawText('Move: \u2190 \u2192 or A D     Restart: R', 290, 22, '#c5cbe0');
      drawText('Press Enter or Space to start', 370, 28);
    } else if (state === 'playing') {
      drawText(`Points: ${points}`, 28, 24, '#fff', 20, 'left');
    } else {
      ctx.fillStyle = 'rgba(5, 8, 18, 0.7)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText('GAME OVER', 180, 64, '#ff5d5d');
      drawText(`Points: ${points}`, 265, 36);
      drawText('Press R to play again', 350, 28);
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = BINDINGS[event.code] || BINDINGS[event.key];
    if (!action) return;
    event.preventDefault();

    if (action === 'left' || action === 'right') {
      held[action].add(event.code || event.key);
    } else if (!event.repeat) {
      if (action === 'restart' || state === 'title') startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    const action = BINDINGS[event.code] || BINDINGS[event.key];
    if (held[action]) held[action].delete(event.code || event.key);
  });

  // Key releases are not delivered while the window is unfocused.
  window.addEventListener('blur', () => {
    held.left.clear();
    held.right.clear();
  });

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max((now - previous) / 1000, 0), MAX_FRAME);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
