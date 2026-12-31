(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_HALF = 22;
  const SHIP_SPEED = 430;
  // How long the frozen crash stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;

  // Used for both drawing and collision, so what you see is what hits you.
  const HULL = [[0, -24], [8, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-8, -6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 40,
    size: Math.random() < 0.2 ? 2 : 1,
  }));

  const held = new Set();
  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let crash = null;
  let clock = 0;

  function emit(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function startRound() {
    state = 'playing';
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    crash = null;
    emit('start');
  }

  function spawnRock() {
    const r = 14 + Math.random() * 24;
    // Some rocks are aimed at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed ? shipX + (Math.random() - 0.5) * 40 : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.28);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    const speed = Math.min(180 + elapsed * 5.5, 560) * (0.85 + Math.random() * 0.3);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r * 1.1,
      r,
      shape,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  const shipPoints = () => HULL.map(([x, y]) => [shipX + x, SHIP_Y + y]);

  function rockPoints(rock) {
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

  function contactPoint(p, q) {
    const found = [];
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        const x = crossing(p[i], p[(i + 1) % p.length], q[j], q[(j + 1) % q.length]);
        if (x) found.push(x);
      }
    }
    if (!found.length) {
      const enclosed = p.find((pt) => inside(pt, q)) || q.find((pt) => inside(pt, p));
      if (enclosed) found.push(enclosed);
    }
    if (!found.length) return null;
    return [
      found.reduce((sum, pt) => sum + pt[0], 0) / found.length,
      found.reduce((sum, pt) => sum + pt[1], 0) / found.length,
    ];
  }

  function hit(rock, [x, y]) {
    state = 'hit';
    best = Math.max(best, points);
    const debris = Array.from({ length: 26 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.7 };
    });
    crash = { rock, x, y, age: 0, debris };
    emit('hit');
    emit('game_over', { points });
  }

  function update(dt) {
    clock += dt;

    if (state === 'title' || state === 'playing') {
      for (const s of stars) {
        s.y = (s.y + s.speed * dt) % H;
      }
    }

    if (crash) {
      crash.age += dt;
      for (const d of crash.debris) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.life -= dt;
      }
      if (state === 'hit' && crash.age >= HIT_HOLD) state = 'over';
      return;
    }

    if (state !== 'playing') return;

    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, shipX));

    elapsed += dt;
    const total = Math.floor(elapsed * 10);
    if (total !== points) {
      points = total;
      emit('points', { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn = Math.max(0.9 - elapsed * 0.012, 0.24) * (0.8 + Math.random() * 0.4);
    }

    const ship = shipPoints();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - shipX) > rock.r * 1.1 + SHIP_HALF) continue;
      if (Math.abs(rock.y - SHIP_Y) > rock.r * 1.1 + 24) continue;
      const contact = contactPoint(ship, rockPoints(rock));
      if (contact) {
        hit(rock, contact);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function path(pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(str, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawShip() {
    const flash = crash && Math.floor(crash.age * 8) % 2 === 0 && state === 'hit';
    if (state === 'playing') {
      ctx.fillStyle = '#ffb13d';
      path([[shipX - 6, SHIP_Y + 13], [shipX, SHIP_Y + 26 + Math.sin(clock * 40) * 4], [shipX + 6, SHIP_Y + 13]]);
      ctx.fill();
    }
    path(shipPoints());
    ctx.fillStyle = crash ? (flash ? '#ffffff' : '#ff4d5e') : '#5ee7ff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  function drawRock(rock) {
    const struck = crash && crash.rock === rock;
    path(rockPoints(rock));
    ctx.fillStyle = struck ? '#c9772e' : '#8a7f78';
    ctx.fill();
    ctx.lineWidth = struck ? 5 : 2;
    ctx.strokeStyle = struck ? '#ffe14d' : '#c4bab2';
    ctx.stroke();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath();
    ctx.arc(rock.x - rock.r * 0.25, rock.y - rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawImpact() {
    const { x, y, age, debris } = crash;
    const pulse = 1 + Math.sin(age * 12) * (state === 'hit' ? 0.15 : 0);

    ctx.strokeStyle = '#ff4d5e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 50 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fff6a8';
    path(Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      const d = (i % 2 ? 5 : 17) * pulse;
      return [x + Math.cos(a) * d, y + Math.sin(a) * d];
    }));
    ctx.fill();

    ctx.fillStyle = '#ffb13d';
    for (const d of debris) {
      if (d.life > 0) ctx.fillRect(d.x - 2, d.y - 2, 4, 4);
    }

    if (state === 'hit') {
      text('HIT!', Math.max(50, Math.min(W - 50, x)), y - 100, 40, '#ff4d5e');
    }
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0e1f';
    ctx.fillRect(0, 0, W, H);

    if (crash && crash.age < 0.3) {
      const shake = (0.3 - crash.age) * 30;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = '#6b7398';
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 160, 72, '#5ee7ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 240, 22, '#e8ebff');
      text('Move: \u2190 \u2192 or A / D      Restart: R', W / 2, 290, 20, '#9aa3cc');
      text('Press Enter or Space to start', W / 2, 370, 26, '#ffe14d');
      drawShip();
      return;
    }

    for (const rock of rocks) {
      if (!crash || rock !== crash.rock) drawRock(rock);
    }
    drawShip();
    if (crash) {
      drawRock(crash.rock);
      // Redraw the ship faintly so a large rock cannot hide it.
      ctx.globalAlpha = 0.65;
      drawShip();
      ctx.globalAlpha = 1;
      drawImpact();
    }

    text(`POINTS ${points}`, 20, 28, 24, '#e8ebff', 'left');

    if (state === 'over') {
      // The panel sits high so the ship and the rock that hit it stay visible.
      ctx.fillStyle = 'rgba(5, 6, 15, 0.9)';
      ctx.fillRect(250, 70, 460, 250);
      ctx.strokeStyle = '#5ee7ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(250, 70, 460, 250);
      text('GAME OVER', W / 2, 120, 48, '#ff4d5e');
      text(`Points: ${points}`, W / 2, 182, 34, '#ffffff');
      text(`Best: ${best}`, W / 2, 228, 20, '#9aa3cc');
      text('Press R to play again', W / 2, 282, 24, '#ffe14d');
    }
  }

  const keyName = (e) => {
    if (e.code) return e.code;
    if (e.key === ' ') return 'Space';
    return e.key.length === 1 ? 'Key' + e.key.toUpperCase() : e.key;
  };

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = keyName(e);
    if (['ArrowLeft', 'ArrowRight', 'Space'].includes(key)) e.preventDefault();
    held.add(key);
    if (e.repeat) return;
    if (key === 'KeyR') startRound();
    else if (state === 'title' && (key === 'Enter' || key === 'NumpadEnter' || key === 'Space')) startRound();
  });
  window.addEventListener('keyup', (e) => held.delete(keyName(e)));
  window.addEventListener('blur', () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min((now - last) / 1000, 0.1);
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
