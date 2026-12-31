(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 460;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 22;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  const ship = { x: W / 2, y: H - 42 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
  }));

  let state = 'title';
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry('points', { v });
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    ship.x = W / 2;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.82 + Math.random() * 0.18);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    const fallSpeed = Math.min(170 + elapsed * 5, 640);
    rocks.push({
      x: r + Math.random() * (W - 2 * r),
      y: -r,
      r,
      shape,
      speed: fallSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  const hull = () => [
    [ship.x, ship.y - SHIP_HALF_H],
    [ship.x + SHIP_HALF_W, ship.y + SHIP_HALF_H],
    [ship.x, ship.y + SHIP_HALF_H - 8],
    [ship.x - SHIP_HALF_W, ship.y + SHIP_HALF_H],
  ];

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function contains(polygon, px, py) {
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

  function touchesShip(rock) {
    // Slightly smaller than the drawn rock so near misses feel fair.
    const radius = rock.r * 0.88;
    const polygon = hull();
    return contains(polygon, rock.x, rock.y) || polygon.some(
      (a, i) => distanceToSegment(rock.x, rock.y, a, polygon[(i + 1) % polygon.length]) < radius,
    );
  }

  function direction() {
    const left = held.has('arrowleft') || held.has('a');
    const right = held.has('arrowright') || held.has('d');
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.8 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function path(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, y, size, color, x = W / 2, align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    if (state === 'playing') {
      ctx.fillStyle = '#ff9f43';
      path([
        [ship.x - 7, ship.y + 14],
        [ship.x + 7, ship.y + 14],
        [ship.x, ship.y + 26 + Math.random() * 8],
      ]);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5d5d' : '#5ce1e6';
    path(hull());
    ctx.fill();
    ctx.fillStyle = '#0b2a3a';
    ctx.beginPath();
    ctx.arc(ship.x, ship.y + 1, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    path(rock.shape);
    ctx.fillStyle = '#8b7d72';
    ctx.fill();
    ctx.strokeStyle = '#c9b8a8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#6b5f57';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = '#070a14';
    ctx.fillRect(0, 0, W, H);
    for (const star of stars) {
      ctx.fillStyle = star.speed > 40 ? '#8f9bc4' : '#3d4668';
      ctx.fillRect(star.x, star.y, 2, 2);
    }

    if (state === 'title') {
      text('ROCK DODGE', 160, 72, '#ffffff');
      text('Survive the falling rocks', 232, 22, '#9aa6cf');
      text('\u2190 \u2192  or  A / D  to move', 305, 22, '#ffffff');
      text('R  to restart', 340, 22, '#ffffff');
      text('Press Enter or Space to start', 410, 26, '#ffd166');
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    text(`POINTS ${points}`, 28, 22, '#ffffff', 20, 'left');

    if (state === 'over') {
      ctx.fillStyle = 'rgba(7, 10, 20, 0.72)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', 190, 64, '#ff5d5d');
      text(`Points: ${points}`, 275, 36, '#ffffff');
      text('Press R to play again', 355, 26, '#ffd166');
    }
  }

  const keyName = (event) => {
    const code = (event.code || '').replace(/^Key/, '');
    const name = code || event.key || '';
    return name === ' ' ? 'space' : name.toLowerCase();
  };

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (['arrowleft', 'arrowright', 'space', 'enter', 'numpadenter'].includes(key)) {
      event.preventDefault();
    }
    held.add(key);
    if (event.repeat) return;
    if (key === 'r' || (state === 'title' && ['space', 'enter', 'numpadenter'].includes(key))) {
      startRound();
    }
  });
  window.addEventListener('keyup', (event) => held.delete(keyName(event)));
  window.addEventListener('blur', () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Cap the catch-up so a backgrounded tab does not jump the game ahead.
    pending += Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
