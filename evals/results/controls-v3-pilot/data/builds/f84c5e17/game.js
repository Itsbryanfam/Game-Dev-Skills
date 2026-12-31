'use strict';

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_Y = 494;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  // Hit area of the ship, relative to its center; matches the drawn hull.
  const SHIP_HULL = [
    { x: 0, y: -24 },
    { x: SHIP_HALF_WIDTH, y: 16 },
    { x: -SHIP_HALF_WIDTH, y: 16 },
  ];

  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  const FALL_SPEED = { start: 180, end: 520 };
  const SPAWN_GAP = { start: 0.85, end: 0.22 };
  const ROCK_RADIUS = { min: 16, max: 34 };
  // Every Nth rock falls straight at the ship, so parking in one spot never works.
  const AIMED_EVERY = 4;

  const KEY_ACTIONS = {
    arrowleft: 'left',
    a: 'left',
    arrowright: 'right',
    d: 'right',
    r: 'restart',
    enter: 'start',
    ' ': 'start',
  };

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 70 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
    speed: 8 + Math.random() * 24,
  }));

  const heldKeys = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };

  let screen = 'title';
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function logEvent(name, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent('points', { v: points });
  }

  function startRound() {
    screen = 'playing';
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.4;
    spawnCount = 0;
    player.x = WIDTH / 2;
    logEvent('start');
    setPoints(0);
  }

  function endRound() {
    screen = 'gameover';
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
    spawnCount += 1;
    const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    const x = spawnCount % AIMED_EVERY === 0
      ? Math.min(Math.max(player.x, radius), WIDTH - radius)
      : randomBetween(radius, WIDTH - radius);
    const corners = 10;
    const shape = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = radius * randomBetween(0.85, 1.08);
      return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
    });
    rocks.push({
      x,
      y: -radius * 1.1,
      radius,
      shape,
      speed: lerp(FALL_SPEED, difficulty),
      angle: 0,
      spin: randomBetween(-1.5, 1.5),
    });
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function hitsShip(rock) {
    const center = { x: rock.x - player.x, y: rock.y - player.y };
    // Slightly smaller than the drawn rock so near misses are not called hits.
    const reach = rock.radius * 0.9;
    let inside = true;
    for (let i = 0; i < SHIP_HULL.length; i += 1) {
      const a = SHIP_HULL[i];
      const b = SHIP_HULL[(i + 1) % SHIP_HULL.length];
      if (distanceToSegment(center, a, b) <= reach) return true;
      if ((b.x - a.x) * (center.y - a.y) - (b.y - a.y) * (center.x - a.x) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    let left = false;
    let right = false;
    for (const key of heldKeys) {
      if (KEY_ACTIONS[key] === 'left') left = true;
      if (KEY_ACTIONS[key] === 'right') right = true;
    }
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (screen !== 'playing') return;

    player.x = Math.min(
      Math.max(player.x + direction() * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    const difficulty = Math.min(elapsed / RAMP_SECONDS, 1);
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock(difficulty);
      spawnTimer += lerp(SPAWN_GAP, difficulty);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }

    elapsed += dt;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (screen === 'playing') {
      ctx.fillStyle = '#ffb347';
      tracePolygon([{ x: -8, y: 16 }, { x: 0, y: 26 + Math.random() * 8 }, { x: 8, y: 16 }]);
      ctx.fill();
    }
    ctx.fillStyle = screen === 'gameover' ? '#ff5d5d' : '#5ee6ff';
    tracePolygon(SHIP_HULL);
    ctx.fill();
    ctx.fillStyle = '#0b1020';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = '#8d7b6c';
    ctx.strokeStyle = '#d8c6b0';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#4a5578';
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (screen === 'title') {
      drawText('ROCK DODGE', WIDTH / 2, 160, 72, '#ffffff');
      drawText('Dodge the falling rocks. Survive to score.', WIDTH / 2, 236, 22, '#b8c2e0');
      drawText('Move: \u2190 \u2192 or A / D      Restart: R', WIDTH / 2, 280, 22, '#b8c2e0');
      drawText('Press Enter or Space to start', WIDTH / 2, 360, 28, '#5ee6ff');
      return;
    }

    if (screen === 'playing') {
      drawText(`Points: ${points}`, 20, 30, 24, '#ffffff', 'left');
      return;
    }

    ctx.fillStyle = 'rgba(5, 8, 18, 0.72)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawText('GAME OVER', WIDTH / 2, 180, 64, '#ff5d5d');
    drawText(`Points: ${points}`, WIDTH / 2, 270, 40, '#ffffff');
    drawText('Press R to play again', WIDTH / 2, 360, 28, '#5ee6ff');
  }

  function resize() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const action = KEY_ACTIONS[key];
    if (!action) return;
    event.preventDefault();
    heldKeys.add(key);
    if (event.repeat) return;
    if (action === 'restart' || (action === 'start' && screen === 'title')) {
      startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    heldKeys.delete(event.key.toLowerCase());
  });

  window.addEventListener('blur', () => heldKeys.clear());
  window.addEventListener('resize', resize);

  let previousTime = null;
  let pending = 0;

  function frame(time) {
    if (previousTime !== null) {
      pending += Math.min((time - previousTime) / 1000, MAX_FRAME);
    }
    previousTime = time;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
