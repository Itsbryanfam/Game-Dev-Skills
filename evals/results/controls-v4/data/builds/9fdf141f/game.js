(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen collision is shown before anything is drawn over it.
  const MOMENT = 1.6;
  const PANEL_FADE = 0.3;

  const SHIP_SHAPE = [[0, -24], [8, -6], [22, 14], [8, 10], [0, 16], [-8, 10], [-22, 14], [-8, -6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const player = { x: W / 2, y: H - 40 };
  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let sinceHit = 0;
  let impact = null;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function fit() {
    const scale = Math.min(1, window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = W * scale + 'px';
    canvas.style.height = H * scale + 'px';
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    sinceHit = 0;
    impact = null;
    player.x = W / 2;
    telemetry('start');
    telemetry('points', { v: points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 24;
    // Some rocks drop straight at the ship so that sitting still never works.
    const aimed = Math.random() < 0.3;
    const x = aimed ? player.x + (Math.random() - 0.5) * 40 : Math.random() * W;
    const base = Math.min(560, 170 + elapsed * 4.5);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.3);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r * 1.2,
      r,
      shape,
      speed: base * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [player.x + x, player.y + y]);
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function inside(p, poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) result = !result;
    }
    return result;
  }

  function contactPoint(rock) {
    if (Math.abs(rock.x - player.x) > rock.r * 1.1 + SHIP_HALF_WIDTH) return null;
    if (Math.abs(rock.y - player.y) > rock.r * 1.1 + 24) return null;
    const ship = shipPolygon();
    const poly = rockPolygon(rock);
    const crossings = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < poly.length; j++) {
        const p = segmentCross(ship[i], ship[(i + 1) % ship.length], poly[j], poly[(j + 1) % poly.length]);
        if (p) crossings.push(p);
      }
    }
    if (crossings.length) {
      return [
        crossings.reduce((sum, p) => sum + p[0], 0) / crossings.length,
        crossings.reduce((sum, p) => sum + p[1], 0) / crossings.length,
      ];
    }
    if (inside(ship[0], poly)) return ship[0];
    if (inside(poly[0], ship)) return poly[0];
    return null;
  }

  function hit(rock, [x, y]) {
    state = 'hit';
    sinceHit = 0;
    impact = { rock, x, y };
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function moveStars(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
  }

  function update(dt) {
    if (state === 'title') {
      moveStars(dt);
      return;
    }
    if (state !== 'playing') {
      sinceHit += dt;
      return;
    }

    moveStars(dt);
    elapsed += dt;

    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    player.x += ((right ? 1 : 0) - (left ? 1 : 0)) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, player.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.85 / (1 + elapsed / 28));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }

    for (const rock of rocks) {
      const contact = contactPoint(rock);
      if (contact) {
        hit(rock, contact);
        break;
      }
    }

    if (state === 'playing') rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);
  }

  function trace(points2d) {
    ctx.beginPath();
    points2d.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    trace(rockPolygon(rock));
    ctx.fillStyle = struck ? '#c4452f' : '#77695f';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ffd23f' : '#b7a595';
    ctx.stroke();
  }

  function drawShip(struck) {
    if (state === 'playing') {
      ctx.fillStyle = '#ff9f43';
      trace([
        [player.x - 6, player.y + 13],
        [player.x + 6, player.y + 13],
        [player.x, player.y + 24 + Math.random() * 8],
      ]);
      ctx.fill();
    }
    trace(shipPolygon());
    ctx.fillStyle = struck ? '#ffffff' : '#4fd8ff';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ff3b5c' : '#d6f6ff';
    ctx.stroke();
  }

  function drawImpact() {
    const { rock, x, y } = impact;

    ctx.fillStyle = 'rgba(3, 4, 10, 0.6)';
    ctx.fillRect(0, 0, W, H);
    drawRock(rock, true);
    drawShip(true);

    const grow = Math.min(1, sinceHit / 0.25);
    // The ring and rays stay outside both shapes so neither one is hidden.
    const cx = (rock.x + player.x) / 2;
    const cy = (rock.y + player.y) / 2;
    const radius = rock.r + 44 + 30 * (1 - grow);
    ctx.strokeStyle = '#ff3b5c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffd23f';
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const length = (i % 2 ? 12 : 22) * grow;
      ctx.moveTo(cx + Math.cos(a) * (radius + 8), cy + Math.sin(a) * (radius + 8));
      ctx.lineTo(cx + Math.cos(a) * (radius + 8 + length), cy + Math.sin(a) * (radius + 8 + length));
    }
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ff3b5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0a0d1f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#8d96c4';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 150, 76, '#ffffff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 220, 22, '#aab3e0');
      text('Move: \u2190 \u2192 or A / D      Restart: R', W / 2, 290, 22, '#4fd8ff');
      text('Press Enter or Space to start', W / 2, 360, 28, '#ffd23f');
      drawShip(false);
      return;
    }

    for (const rock of rocks) drawRock(rock, false);

    if (state === 'playing') {
      drawShip(false);
    } else {
      drawImpact();
    }

    text(`Points: ${points}`, 18, 28, 24, '#ffffff', 'left');

    if (state === 'over') {
      // The panel stays in the upper part of the screen, clear of the collision.
      ctx.globalAlpha = Math.min(1, (sinceHit - MOMENT) / PANEL_FADE);
      ctx.fillStyle = 'rgba(20, 25, 55, 0.95)';
      ctx.fillRect(W / 2 - 230, 70, 460, 240);
      ctx.strokeStyle = '#4fd8ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 230, 70, 460, 240);
      text('GAME OVER', W / 2, 122, 48, '#ff6b81');
      text(`Points: ${points}`, W / 2, 190, 36, '#ffffff');
      text('Press Enter, Space or R to play again', W / 2, 260, 20, '#ffd23f');
      ctx.globalAlpha = 1;
    }
  }

  const GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'Enter', 'NumpadEnter', 'Space', 'KeyR'];

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !GAME_KEYS.includes(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;

    const confirm = event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space';
    if (event.code === 'KeyR' || (confirm && (state === 'title' || state === 'over'))) startRound();
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('resize', fit);

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    if (state === 'hit' && sinceHit >= MOMENT) state = 'over';
    draw();
    requestAnimationFrame(frame);
  }

  fit();
  requestAnimationFrame(frame);
})();
