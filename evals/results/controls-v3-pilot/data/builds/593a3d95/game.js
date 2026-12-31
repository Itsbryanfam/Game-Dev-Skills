'use strict';

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_HALF_HEIGHT = 20;
  const SHIP_Y = HEIGHT - 44;

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  // Every nth rock is dropped on the ship, so no spot stays safe.
  const AIMED_EVERY = 4;

  const LEFT_KEYS = ['ArrowLeft', 'KeyA', 'a'];
  const RIGHT_KEYS = ['ArrowRight', 'KeyD', 'd'];
  const START_KEYS = ['Enter', 'NumpadEnter', 'Space', ' '];
  const RESTART_KEYS = ['KeyR', 'r'];

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  const ship = { x: WIDTH / 2, y: SHIP_Y, direction: 0 };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));
  const heldKeys = new Map();

  let state = 'title';
  let rocks = [];
  let steps = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  function logEvent(name, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e: name, ...fields }));
  }

  // Rises from `from` toward `to`, quickly at first and ever more slowly.
  function ramp(from, to, seconds, timeScale) {
    return to + (from - to) * Math.exp(-seconds / timeScale);
  }

  function startRound() {
    const previousPoints = points;
    state = 'playing';
    rocks = [];
    steps = 0;
    points = 0;
    spawnTimer = 0.6;
    spawnCount = 0;
    ship.x = WIDTH / 2;
    logEvent('start');
    if (previousPoints !== 0) logEvent('points', { v: 0 });
  }

  function endRound() {
    state = 'over';
    logEvent('hit');
    logEvent('game_over', { points });
  }

  function spawnRock(seconds) {
    spawnCount += 1;
    const radius = ROCK_MIN_RADIUS + Math.random() * (ROCK_MAX_RADIUS - ROCK_MIN_RADIUS);
    const aimed = spawnCount % AIMED_EVERY === 0;
    const x = aimed ? ship.x : Math.random() * WIDTH;
    const corners = 11;
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed: ramp(170, 560, seconds, 70) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.84 + Math.random() * 0.2);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function shipCorners() {
    return [
      [ship.x, ship.y - SHIP_HALF_HEIGHT],
      [ship.x + SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
      [ship.x - SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
    ];
  }

  function rockHitsShip(rock) {
    const corners = shipCorners();
    // Slightly inside the drawn outline so near misses never count.
    const reach = rock.radius * 0.88;
    let inside = true;
    for (let i = 0; i < corners.length; i += 1) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % corners.length];
      if (distanceToSegment(rock.x, rock.y, ax, ay, bx, by) <= reach) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    if (state !== 'playing') return;

    ship.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + ship.direction * SHIP_SPEED * STEP),
    );

    const seconds = steps * STEP;
    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(seconds);
      spawnTimer += ramp(0.7, 0.2, seconds, 60);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(rockHitsShip)) {
      endRound();
      return;
    }

    steps += 1;
    if (steps % STEPS_PER_POINT === 0) {
      points += 1;
      logEvent('points', { v: points });
    }
  }

  function drawPolygon(corners, fill, stroke) {
    ctx.beginPath();
    corners.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawShip() {
    const { x, y } = ship;
    if (state === 'playing') {
      const flame = 8 + Math.random() * 7;
      drawPolygon(
        [[x - 7, y + SHIP_HALF_HEIGHT], [x + 7, y + SHIP_HALF_HEIGHT], [x, y + SHIP_HALF_HEIGHT + flame]],
        '#ffb23e',
      );
    }
    const hit = state === 'over';
    drawPolygon(shipCorners(), hit ? '#ff5a4d' : '#5ee6ff', hit ? '#ffd0cb' : '#e5fbff');
    drawPolygon([[x, y - 6], [x + 6, y + 10], [x - 6, y + 10]], '#0b2533');
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    drawPolygon(rock.shape, '#7d6a5c', '#c9b29c');
    ctx.restore();
  }

  function drawText(text, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function dim() {
    ctx.fillStyle = 'rgba(5, 8, 20, 0.66)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    ctx.fillStyle = '#080c1c';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#56628a';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'playing') {
      drawText(`POINTS ${points}`, 20, 28, 22, '#ffffff', 'left');
    } else if (state === 'title') {
      drawText('ROCK DODGE', WIDTH / 2, 160, 72, '#5ee6ff');
      drawText('Dodge the falling rocks. Survive to score.', WIDTH / 2, 236, 22, '#c7cfe8');
      drawText('Move: \u2190 \u2192 or A D      Restart: R', WIDTH / 2, 288, 20, '#c7cfe8');
      drawText('Press Enter or Space to start', WIDTH / 2, 372, 26, '#ffd166');
    } else {
      dim();
      drawText('GAME OVER', WIDTH / 2, 180, 64, '#ff5a4d');
      drawText(`POINTS ${points}`, WIDTH / 2, 270, 40, '#ffffff');
      drawText('Press R to play again', WIDTH / 2, 356, 26, '#ffd166');
    }
  }

  function resize() {
    const scale = (canvas.clientWidth / WIDTH) * window.devicePixelRatio || 1;
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(HEIGHT * scale);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
    draw();
  }

  function matches(event, keys) {
    return keys.includes(event.code) || keys.includes(event.key.toLowerCase()) || keys.includes(event.key);
  }

  // The most recently pressed direction wins while both are held.
  function updateDirection() {
    ship.direction = Array.from(heldKeys.values()).pop() || 0;
  }

  window.addEventListener('keydown', (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const left = matches(event, LEFT_KEYS);
    const right = matches(event, RIGHT_KEYS);
    const start = matches(event, START_KEYS);
    const restart = matches(event, RESTART_KEYS);
    if (!left && !right && !start && !restart) return;
    event.preventDefault();
    if (event.repeat) return;

    if (left || right) {
      heldKeys.set(event.code || event.key, left ? -1 : 1);
      updateDirection();
    } else if (restart || state === 'title') {
      startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    heldKeys.delete(event.code || event.key);
    updateDirection();
  });

  window.addEventListener('blur', () => {
    heldKeys.clear();
    updateDirection();
  });

  window.addEventListener('resize', resize);

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  let lastTime = null;
  let pending = 0;

  function frame(time) {
    if (lastTime !== null) {
      // Capped so a stalled or hidden tab does not jump the game ahead.
      pending += Math.min(0.1, (time - lastTime) / 1000);
    }
    lastTime = time;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
