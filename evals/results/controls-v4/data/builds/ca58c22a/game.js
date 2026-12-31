(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  // How long the collision is shown on its own before the game-over panel appears.
  const HIT_HOLD = 1.6;

  const SHIP_SHAPE = [[0, -24], [7, -8], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-7, -8]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H) || 1;
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = W * scale + 'px';
    canvas.style.height = H * scale + 'px';
    canvas.width = Math.round(W * scale * dpr);
    canvas.height = Math.round(H * scale * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
    v: Math.random() * 30 + 8,
  }));

  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnTimer = 0;
  let impact = null;

  function log(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function startRound() {
    state = 'playing';
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.6;
    impact = null;
    log('start');
    points = 0;
    log('points', { v: points });
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    // Some rocks aim near the ship so that sitting still is never safe.
    let x = Math.random() < 0.25
      ? shipX + (Math.random() - 0.5) * 80
      : r + Math.random() * (W - 2 * r);
    x = Math.max(r, Math.min(W - r, x));
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const corners = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: corners }, (_, i) => {
      const a = (i / corners) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.25);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({ x, y: -r - 4, r, speed, shape, angle: 0, spin: (Math.random() - 0.5) * 3 });
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [shipX + x, SHIP_Y + y]);
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function inside([px, py], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[j];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) result = !result;
    }
    return result;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  // Returns the point of contact, or null when the outlines do not touch.
  function contact(ship, rock) {
    const touching = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < rock.length; j++) {
        const p = crossing(ship[i], ship[(i + 1) % ship.length], rock[j], rock[(j + 1) % rock.length]);
        if (p) touching.push(p);
      }
    }
    if (!touching.length) {
      touching.push(...ship.filter((p) => inside(p, rock)), ...rock.filter((p) => inside(p, ship)));
    }
    if (!touching.length) return null;
    return {
      x: touching.reduce((sum, p) => sum + p[0], 0) / touching.length,
      y: touching.reduce((sum, p) => sum + p[1], 0) / touching.length,
    };
  }

  function hit(rock, point) {
    state = 'hit';
    best = Math.max(best, points);
    const debris = Array.from({ length: 26 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      return { x: point.x, y: point.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v };
    });
    impact = { rock, x: point.x, y: point.y, age: 0, debris };
    log('hit');
    log('game_over', { points });
  }

  const held = new Set();
  const LEFT = ['ArrowLeft', 'KeyA'];
  const RIGHT = ['ArrowRight', 'KeyD'];

  function keyId(e) {
    if (e.code) return e.code;
    if (e.key === ' ') return 'Space';
    return e.key.length === 1 ? 'Key' + e.key.toUpperCase() : e.key;
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = keyId(e);
    if ([...LEFT, ...RIGHT, 'Space', 'Enter'].includes(key)) e.preventDefault();
    held.add(key);
    if (e.repeat) return;
    if (state === 'title' && (key === 'Enter' || key === 'NumpadEnter' || key === 'Space')) startRound();
    else if (state !== 'title' && key === 'KeyR') startRound();
  });
  window.addEventListener('keyup', (e) => held.delete(keyId(e)));
  window.addEventListener('blur', () => held.clear());

  function update(dt) {
    if (state === 'hit' || state === 'over') {
      impact.age += dt;
      for (const d of impact.debris) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }
      if (state === 'hit' && impact.age >= HIT_HOLD) state = 'over';
      return;
    }

    for (const star of stars) {
      star.y += star.v * dt;
      if (star.y > H) { star.y = 0; star.x = Math.random() * W; }
    }
    if (state !== 'playing') return;

    const dir = (RIGHT.some((k) => held.has(k)) ? 1 : 0) - (LEFT.some((k) => held.has(k)) ? 1 : 0);
    shipX = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, shipX + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.2, 0.8 - elapsed * 0.01) * (0.75 + Math.random() * 0.5);
    }

    const earned = Math.floor(elapsed * POINTS_PER_SECOND);
    if (earned !== points) {
      points = earned;
      log('points', { v: points });
    }

    const ship = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - shipX) > rock.r * 1.1 + SHIP_HALF_W || Math.abs(rock.y - SHIP_Y) > rock.r * 1.1 + 24) continue;
      const point = contact(ship, rockPolygon(rock));
      if (point) {
        hit(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function path(points_) {
    ctx.beginPath();
    points_.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(str, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawRock(rock, fill, stroke, width) {
    path(rockPolygon(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawShip() {
    const struck = state === 'hit' || state === 'over';
    if (!struck && state === 'playing') {
      ctx.fillStyle = '#ffb03a';
      path([[shipX - 6, SHIP_Y + 13], [shipX, SHIP_Y + 24 + Math.random() * 8], [shipX + 6, SHIP_Y + 13]]);
      ctx.fill();
    }
    const flash = struck && impact.age < HIT_HOLD && Math.floor(impact.age * 8) % 2 === 0;
    path(shipPolygon());
    ctx.fillStyle = struck ? (flash ? '#ffffff' : '#ff3b4e') : '#5fe3ff';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = struck ? 3 : 1.5;
    ctx.stroke();
  }

  function drawImpact() {
    const { rock, x, y, age, debris } = impact;
    drawRock(rock, '#b8743a', '#ffe14a', 4);
    drawShip();

    ctx.fillStyle = '#ffd23f';
    ctx.globalAlpha = Math.max(0, 1 - age / 1.1);
    for (const d of debris) ctx.fillRect(d.x - 2, d.y - 2, 4, 4);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ff3b4e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 62 + Math.max(0, 0.35 - age) * 180, 0, Math.PI * 2);
    ctx.stroke();

    const side = x > W - 180 ? -1 : 1;
    text('HIT!', x + side * 110, Math.min(y, H - 30), 34, '#ffe14a');
  }

  function draw() {
    ctx.fillStyle = '#080b18';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (state === 'hit' && impact.age < 0.3) {
      const k = (0.3 - impact.age) * 24;
      ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
    }

    ctx.fillStyle = '#7c86ad';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === 'playing') {
      for (const rock of rocks) drawRock(rock, '#7d6b5d', '#c7b29b', 2);
      drawShip();
    } else if (impact) {
      for (const rock of rocks) {
        if (rock !== impact.rock) drawRock(rock, '#2b2933', '#4a4654', 2);
      }
      drawImpact();
    }
    ctx.restore();

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 170, 76, '#5fe3ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 250, 22, '#c9d2f0');
      text('Move: ← →  or  A / D        Restart: R', W / 2, 290, 20, '#8f9ac4');
      text('Press Enter or Space to start', W / 2, 370, 28, '#ffe14a');
      drawShip();
      return;
    }

    text(`Points ${points}`, 20, 28, 24, '#ffffff', 'left');
    text(`Best ${Math.max(best, points)}`, W - 20, 28, 20, '#8f9ac4', 'right');

    // The panel stays in the upper half so the collision below remains uncovered.
    if (state === 'over') {
      ctx.fillStyle = 'rgba(16, 21, 42, 0.94)';
      ctx.fillRect(W / 2 - 220, 70, 440, 200);
      ctx.strokeStyle = '#5fe3ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 70, 440, 200);
      text('GAME OVER', W / 2, 115, 44, '#ff5a6a');
      text(`Points: ${points}`, W / 2, 175, 34, '#ffffff');
      text('Press R to play again', W / 2, 235, 22, '#ffe14a');
    }
  }

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
