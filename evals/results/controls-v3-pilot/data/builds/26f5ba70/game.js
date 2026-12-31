'use strict';

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_SPEED = 460;
  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_SHAPE = [[0, -24], [SHIP_HALF_WIDTH, 16], [0, 8], [-SHIP_HALF_WIDTH, 16]];

  const POINTS_PER_SECOND = 10;
  const ROCK_SPEED = { start: 180, gain: 8, max: 620 };
  const SPAWN_GAP = { start: 0.9, loss: 0.012, min: 0.22 };
  const FIRST_SPAWN = 0.4;

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Set();
  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
  }));

  let state = 'title';
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;

  function logEvent(name, fields = {}) {
    console.log('TELEMETRY ' + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent('points', { v: points });
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    spawnTimer = FIRST_SPAWN;
    ship.x = WIDTH / 2;
    logEvent('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    logEvent('hit');
    logEvent('game_over', { points });
  }

  function random(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    const radius = random(16, 36);
    const corners = 10;
    const shape = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = radius * random(0.78, 1);
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });
    const speed = Math.min(ROCK_SPEED.start + ROCK_SPEED.gain * elapsed, ROCK_SPEED.max);
    rocks.push({
      x: random(radius, WIDTH - radius),
      y: -radius,
      radius,
      shape,
      speed: speed * random(0.9, 1.1),
      angle: 0,
      spin: random(-1.5, 1.5),
    });
  }

  function outline(object, shape, angle = 0) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return shape.map(([x, y]) => [object.x + x * cos - y * sin, object.y + x * sin + y * cos]);
  }

  function segmentsCross(a, b, c, d) {
    const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  }

  function contains(polygon, [x, y]) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function polygonsTouch(p, q) {
    return (
      p.some((a, i) => q.some((c, j) => segmentsCross(a, p[(i + 1) % p.length], c, q[(j + 1) % q.length]))) ||
      contains(p, q[0]) ||
      contains(q, p[0])
    );
  }

  function hitsShip(rock) {
    if (Math.abs(rock.x - ship.x) > rock.radius + SHIP_HALF_WIDTH) return false;
    if (Math.abs(rock.y - ship.y) > rock.radius + 24) return false;
    return polygonsTouch(outline(ship, SHIP_SHAPE), outline(rock, rock.shape, rock.angle));
  }

  function direction() {
    const left = heldKeys.has('ArrowLeft') || heldKeys.has('KeyA');
    const right = heldKeys.has('ArrowRight') || heldKeys.has('KeyD');
    return Number(right) - Number(left);
  }

  function update(dt) {
    if (state !== 'playing') return;

    elapsed += dt;
    const moved = ship.x + direction() * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, moved));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(SPAWN_GAP.start - SPAWN_GAP.loss * elapsed, SPAWN_GAP.min);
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

  function drawShape(vertices, fill, stroke) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawText(text, x, y, size, color = '#e8ecff', align = 'center') {
    ctx.font = `bold ${size}px monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function dim() {
    ctx.fillStyle = 'rgba(5, 6, 15, 0.7)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function render() {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#59618a';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawShape(outline(rock, rock.shape, rock.angle), '#6b5a4e', '#c9ad93');
    drawShape(outline(ship, SHIP_SHAPE), state === 'over' ? '#ff5a4f' : '#3fd8ff', '#ffffff');

    if (state === 'title') {
      dim();
      drawText('ROCK DODGE', WIDTH / 2, 160, 72, '#3fd8ff');
      drawText('Survive the falling rocks', WIDTH / 2, 230, 24);
      drawText('Move: Left / Right or A / D', WIDTH / 2, 300, 22, '#aab2d5');
      drawText('Restart: R', WIDTH / 2, 334, 22, '#aab2d5');
      drawText('Press Enter or Space to start', WIDTH / 2, 410, 28, '#ffd75a');
      return;
    }

    if (state === 'playing') {
      drawText(`Points: ${points}`, 20, 28, 24, '#e8ecff', 'left');
      drawText('R: restart', WIDTH - 20, 28, 18, '#7d86ad', 'right');
      return;
    }

    dim();
    drawText('GAME OVER', WIDTH / 2, 180, 64, '#ff5a4f');
    drawText(`Points: ${points}`, WIDTH / 2, 270, 40);
    drawText('Press R to play again', WIDTH / 2, 360, 28, '#ffd75a');
  }

  const START_KEYS = ['Enter', 'NumpadEnter', 'Space'];
  const GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyR', ...START_KEYS];

  // The typed letter wins so A, D and R follow the keyboard layout; event.code covers the rest.
  function keyName(event) {
    if (/^[a-z]$/i.test(event.key)) return 'Key' + event.key.toUpperCase();
    if (event.key === ' ') return 'Space';
    return event.code || event.key;
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (!GAME_KEYS.includes(key)) return;
    event.preventDefault();
    heldKeys.add(key);
    if (event.repeat) return;
    if (key === 'KeyR' || (state === 'title' && START_KEYS.includes(key))) startRound();
  });

  window.addEventListener('keyup', (event) => heldKeys.delete(keyName(event)));
  window.addEventListener('blur', () => heldKeys.clear());

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max(now - previous, 0) / 1000, MAX_FRAME);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
