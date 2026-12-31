'use strict';

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_HALF_W = 22;
  const SHIP_SPEED = 440;
  const POINTS_PER_SECOND = 10;
  // How long the collision stays uncovered before the results appear.
  const MOMENT_SECONDS = 1.7;
  // Relative to the ship's centre; used for both drawing and collision.
  const HULL = [[0, -26], [9, -6], [22, 14], [8, 10], [0, 16], [-8, 10], [-22, 14], [-9, -6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let impact = null;
  let clock = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = 'playing';
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    impact = null;
    telemetry('start');
    telemetry('points', { v: points });
  }

  const fallSpeed = () => Math.min(560, 170 + elapsed * 6);
  const spawnInterval = () => Math.max(0.2, 0.8 / (1 + elapsed / 28));

  function spawnRock() {
    const r = 15 + Math.random() * 23;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.22;
    const x = aimed ? shipX + (Math.random() - 0.5) * 60 : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      vy: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.8 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  const shipPolygon = () => HULL.map(([x, y]) => [shipX + x, SHIP_Y + y]);

  function inside([px, py], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) result = !result;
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

  // Returns the point of contact, or null if the two outlines don't touch.
  function contact(ship, rock) {
    const found = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < rock.length; j++) {
        const p = crossing(ship[i], ship[(i + 1) % ship.length], rock[j], rock[(j + 1) % rock.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) {
      found.push(...ship.filter((p) => inside(p, rock)), ...rock.filter((p) => inside(p, ship)));
    }
    if (!found.length) return null;
    return [
      found.reduce((sum, p) => sum + p[0], 0) / found.length,
      found.reduce((sum, p) => sum + p[1], 0) / found.length,
    ];
  }

  function hit(rock, [x, y]) {
    state = 'hit';
    impact = {
      x,
      y,
      rock,
      time: 0,
      sparks: Array.from({ length: 28 }, () => {
        const a = Math.random() * Math.PI * 2;
        const v = 60 + Math.random() * 200;
        return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: 2 + Math.random() * 3 };
      }),
    };
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function update(dt) {
    clock += dt;
    if (state === 'title' || state === 'playing') {
      for (const star of stars) {
        star.y += star.speed * dt;
        if (star.y > H) {
          star.y -= H;
          star.x = Math.random() * W;
        }
      }
    }

    if (state === 'hit' || state === 'over') {
      impact.time += dt;
      if (impact.time >= MOMENT_SECONDS) state = 'over';
      return;
    }
    if (state !== 'playing') return;

    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval() * (0.7 + Math.random() * 0.6);
    }

    const ship = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - shipX) > rock.r + SHIP_HALF_W || Math.abs(rock.y - SHIP_Y) > rock.r + 26) continue;
      const point = contact(ship, rockPolygon(rock));
      if (point) {
        hit(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }
  }

  function trace(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    trace(rockPolygon(rock));
    ctx.fillStyle = struck ? '#c2452d' : '#7d7468';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ffd166' : '#b9ad9b';
    ctx.stroke();
  }

  function drawShip() {
    const struck = impact !== null;
    if (!struck) {
      ctx.fillStyle = '#ff9f1c';
      trace([
        [shipX - 6, SHIP_Y + 13],
        [shipX, SHIP_Y + 27 + Math.sin(clock * 40) * 4],
        [shipX + 6, SHIP_Y + 13],
      ]);
      ctx.fill();
    }
    trace(shipPolygon());
    // Blinks between two bright colours so the ship never vanishes.
    ctx.fillStyle = struck && Math.floor(impact.time * 8) % 2 === 0 ? '#ff4d6d' : '#5ee7ff';
    ctx.fill();
    ctx.lineWidth = struck ? 3 : 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  function drawImpact() {
    const { x, y, time, sparks } = impact;
    const travel = (1 - Math.exp(-4 * time)) / 4;
    ctx.fillStyle = '#ffd166';
    for (const s of sparks) {
      ctx.fillRect(x + s.vx * travel - s.size / 2, y + s.vy * travel - s.size / 2, s.size, s.size);
    }

    ctx.strokeStyle = '#ff4d6d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 66 + Math.sin(time * 9) * 5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ctx.moveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
      ctx.lineTo(x + Math.cos(a) * (i % 2 ? 10 : 15), y + Math.sin(a) * (i % 2 ? 10 : 15));
    }
    ctx.stroke();
  }

  function text(content, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0e22';
    ctx.fillRect(0, 0, W, H);

    if (state === 'hit' && impact.time < 0.35) {
      const shake = (0.35 - impact.time) * 20;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = '#8791c7';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (impact) {
      ctx.globalAlpha = 0.3;
      for (const rock of rocks) if (rock !== impact.rock) drawRock(rock, false);
      ctx.globalAlpha = 1;
      drawRock(impact.rock, true);
    } else {
      for (const rock of rocks) drawRock(rock, false);
    }

    drawShip();
    if (impact) drawImpact();

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 150, 72, '#ffffff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 225, 22, '#b8c0ee');
      text('Move: ← → or A D      Restart: R', W / 2, 270, 20, '#b8c0ee');
      text('Press Enter or Space to start', W / 2, 355, 28, '#5ee7ff');
      return;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    text(`Points: ${points}`, 20, 30, 24, '#ffffff', 'left');

    // The panel sits high so the ship and the rock that hit it stay visible.
    if (state === 'over') {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.9)';
      ctx.fillRect(280, 80, 400, 250);
      ctx.strokeStyle = '#ff4d6d';
      ctx.lineWidth = 2;
      ctx.strokeRect(280, 80, 400, 250);
      text('GAME OVER', W / 2, 135, 48, '#ff4d6d');
      text('Points', W / 2, 188, 20, '#b8c0ee');
      text(String(points), W / 2, 232, 52, '#ffffff');
      text('Press R to play again', W / 2, 294, 22, '#5ee7ff');
    }
  }

  const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyR', 'Enter', 'Space']);

  // Falls back to `key` for tools that send synthetic events without `code`.
  function keyName(e) {
    if (e.code) return e.code;
    if (e.key === ' ') return 'Space';
    return e.key.length === 1 ? 'Key' + e.key.toUpperCase() : e.key;
  }

  window.addEventListener('keydown', (e) => {
    const key = keyName(e);
    if (!GAME_KEYS.has(key) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    held.add(key);
    if (e.repeat) return;
    if (key === 'KeyR' || (state === 'title' && (key === 'Enter' || key === 'Space'))) startRound();
  });
  window.addEventListener('keyup', (e) => held.delete(keyName(e)));
  window.addEventListener('blur', () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a backgrounded tab doesn't fast-forward into a collision.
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
