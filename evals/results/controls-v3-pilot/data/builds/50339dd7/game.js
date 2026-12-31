'use strict';

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.25;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 40;
  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [SHIP_HALF_WIDTH, 18], [0, 10], [-SHIP_HALF_WIDTH, 18]];

  const POINTS_PER_SECOND = 10;
  const ROCK_MIN_RADIUS = 15;
  const ROCK_MAX_RADIUS = 32;
  const AIMED_ROCK_EVERY = 4;

  const ACTIONS = {
    arrowleft: 'left', a: 'left', keya: 'left',
    arrowright: 'right', d: 'right', keyd: 'right',
    enter: 'start', numpadenter: 'start', ' ': 'start', space: 'start',
    r: 'restart', keyr: 'restart',
  };

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');
  const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = WIDTH * pixelRatio;
  canvas.height = HEIGHT * pixelRatio;
  ctx.scale(pixelRatio, pixelRatio);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
    speed: 12 + Math.random() * 30,
  }));

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Map();
  let rocks = [];
  let state = 'title';
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e: name, ...fields }));
  }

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
    spawnTimer = 0.6;
    spawnCount = 0;
    logEvent('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    logEvent('hit');
    logEvent('game_over', { points });
  }

  // Both curves keep tightening for the whole round but level off at a playable limit.
  function fallSpeed(t) {
    return 190 + 390 * (1 - Math.exp(-t / 60));
  }

  function spawnInterval(t) {
    return 0.22 + 0.58 * Math.exp(-t / 40);
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = ROCK_MIN_RADIUS + Math.random() * (ROCK_MAX_RADIUS - ROCK_MIN_RADIUS);
    // Rocks may overhang the sides so that the corners are no safer than the middle.
    const x = spawnCount % AIMED_ROCK_EVERY === 0
      ? ship.x
      : -radius / 2 + Math.random() * (WIDTH + radius);
    const corners = 10;
    const outline = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = radius * (0.85 + Math.random() * 0.2);
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });
    rocks.push({
      x,
      y: -radius * 1.1,
      radius,
      outline,
      speed: fallSpeed(elapsed) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function insidePolygon(px, py, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[j];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    return inside;
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.92;
    if (insidePolygon(px, py, SHIP_SHAPE)) return true;
    return SHIP_SHAPE.some(([ax, ay], i) => {
      const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      return distanceToSegment(px, py, ax, ay, bx, by) < reach;
    });
  }

  function update(dt) {
    clock += dt;
    if (state === 'over') return;

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== 'playing') return;

    const held = new Set(heldKeys.values());
    const direction = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    ship.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + direction * SHIP_SPEED * dt),
    );

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(hitsShip)) endRound();
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    for (const [x, y] of shape) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state !== 'over') {
      ctx.fillStyle = '#ffb02e';
      tracePolygon([[-7, 13], [0, 26 + Math.sin(clock * 40) * 4], [7, 13]]);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5a5a' : '#5ee7ff';
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = '#0b1026';
    ctx.beginPath();
    ctx.arc(0, -3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.outline);
    ctx.fillStyle = '#8d7b6c';
    ctx.strokeStyle = '#d8c3ad';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color = '#fff', x = WIDTH / 2, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0b1026';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#7c86b8';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (state === 'title') {
      drawText('ROCK DODGE', 160, 72, '#5ee7ff');
      drawText('Dodge the falling rocks. Survive to score.', 240, 24);
      drawText('Move: Left / Right or A / D      Restart: R', 290, 20, '#b8c0e8');
      drawText('Press Enter or Space to start', 370, 30, '#ffd166');
    } else if (state === 'playing') {
      drawText(`Points: ${points}`, 28, 24, '#fff', 20, 'left');
    } else {
      ctx.fillStyle = 'rgba(5, 8, 20, 0.7)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText('GAME OVER', 180, 64, '#ff5a5a');
      drawText(`Points: ${points}`, 265, 36);
      drawText('Press R to play again', 350, 28, '#ffd166');
    }
  }

  function keyName(event) {
    return (event.code || event.key || '').toLowerCase();
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = ACTIONS[(event.key || '').toLowerCase()] || ACTIONS[keyName(event)];
    if (!action) return;
    event.preventDefault();

    if (action === 'left' || action === 'right') {
      heldKeys.set(keyName(event), action);
    } else if (!event.repeat) {
      if (action === 'restart' || state === 'title') startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    heldKeys.delete(keyName(event));
  });

  window.addEventListener('blur', () => heldKeys.clear());

  let previousTime = null;
  let pending = 0;

  function frame(time) {
    if (previousTime !== null) {
      pending += Math.min(MAX_FRAME, (time - previousTime) / 1000);
    }
    previousTime = time;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
