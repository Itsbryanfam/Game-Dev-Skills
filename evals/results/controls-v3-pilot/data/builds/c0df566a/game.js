(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_MARGIN = 24;
  const POINTS_PER_SECOND = 10;
  // The hit stays uncovered this long before the game-over panel appears.
  const HIT_HOLD = 1.6;

  // Ship outline relative to its centre; used for both drawing and collision.
  const HULL = [[0, -24], [8, -6], [22, 12], [22, 18], [7, 12], [-7, 12], [-22, 18], [-22, 12], [-8, -6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.2 ? 2 : 1,
    v: 8 + Math.random() * 30,
  }));

  const held = { left: new Set(), right: new Set() };
  const KEY_DIR = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };

  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let impact = null;
  let sinceHit = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function log(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = 'playing';
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    impact = null;
    sinceHit = 0;
    log('start');
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX + (Math.random() - 0.5) * 30 : Math.random() * W;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.3);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    const speed = Math.min(170 + elapsed * 4.5, 540) * (0.85 + Math.random() * 0.3);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r * 1.2,
      r,
      shape,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function rockOutline(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function inside([px, py], poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function contactPoint(rock) {
    if (Math.abs(rock.x - shipX) > rock.r * 1.1 + 22 || Math.abs(rock.y - SHIP_Y) > rock.r * 1.1 + 24) return null;
    const ship = HULL.map(([x, y]) => [shipX + x, SHIP_Y + y]);
    const outline = rockOutline(rock);
    const touches = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < outline.length; j++) {
        const p = crossing(ship[i], ship[(i + 1) % ship.length], outline[j], outline[(j + 1) % outline.length]);
        if (p) touches.push(p);
      }
    }
    touches.push(...ship.filter((p) => inside(p, outline)), ...outline.filter((p) => inside(p, ship)));
    if (!touches.length) return null;
    return [
      touches.reduce((sum, p) => sum + p[0], 0) / touches.length,
      touches.reduce((sum, p) => sum + p[1], 0) / touches.length,
    ];
  }

  function update(dt) {
    if (state === 'hit' || state === 'over') {
      sinceHit += dt;
      if (state === 'hit' && sinceHit >= HIT_HOLD) state = 'over';
      return;
    }

    for (const star of stars) {
      star.y += star.v * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== 'playing') return;

    const dir = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    shipX = Math.max(SHIP_MARGIN, Math.min(W - SHIP_MARGIN, shipX + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    for (const rock of rocks) {
      const at = contactPoint(rock);
      if (at) {
        state = 'hit';
        impact = { rock, x: at[0], y: at[1] };
        log('hit');
        log('game_over', { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log('points', { v: points });
    }
  }

  function tracePath(points2d) {
    ctx.beginPath();
    points2d.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, fill, stroke, width) {
    tracePath(rockOutline(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === 'playing') {
      ctx.fillStyle = '#ff9d3c';
      tracePath([[-6, 12], [0, 22 + Math.random() * 8], [6, 12]]);
      ctx.fill();
    }
    tracePath(HULL);
    ctx.fillStyle = struck ? '#ff3b4e' : '#5ee7ff';
    ctx.fill();
    ctx.strokeStyle = struck ? '#ffffff' : '#d9fbff';
    ctx.lineWidth = struck ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = '#0b1b33';
    ctx.beginPath();
    ctx.ellipse(0, -3, 3.5, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A burst around the contact point, hollow so the ship and rock stay visible.
  function drawImpact() {
    const { x, y } = impact;
    const grow = Math.min(1, sinceHit / 0.35);
    const pulse = state === 'hit' ? Math.sin(sinceHit * 14) * 3 : 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#ffe45c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 40 + 24 * grow + pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26;
      const near = 70 + 20 * grow;
      const far = near + (i % 2 ? 12 : 24);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * near, Math.sin(a) * near);
      ctx.lineTo(Math.cos(a) * far, Math.sin(a) * far);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = '#080b1a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#56618f';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 150, 72, '#5ee7ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 232, 22, '#c7cfee');
      text('← → or A D  move      R  restart', W / 2, 280, 20, '#8f9ac4');
      text('Press Enter or Space to start', W / 2, 360, 26, '#ffe45c');
      drawShip(false);
      return;
    }

    const struck = impact !== null;
    for (const rock of rocks) {
      if (struck && rock === impact.rock) continue;
      if (struck) drawRock(rock, '#272a3a', '#4a4f68', 2);
      else drawRock(rock, '#8a7565', '#cbb6a2', 2);
    }
    if (struck) drawRock(impact.rock, '#d9772f', '#ffffff', 4);
    drawShip(struck);
    if (struck) drawImpact();

    if (state !== 'over') text(`POINTS ${points}`, 20, 28, 24, '#ffffff', 'left');

    // The panel sits high so the frozen ship and rock below remain in view.
    if (state === 'over') {
      ctx.fillStyle = 'rgba(10, 14, 34, 0.94)';
      ctx.fillRect(250, 70, 460, 270);
      ctx.strokeStyle = '#5ee7ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(250, 70, 460, 270);
      text('GAME OVER', W / 2, 122, 48, '#ff5d6c');
      text('POINTS', W / 2, 178, 20, '#8f9ac4');
      text(String(points), W / 2, 225, 56, '#ffffff');
      text('Press Enter, Space or R', W / 2, 288, 20, '#ffe45c');
      text('to play again', W / 2, 314, 20, '#ffe45c');
    }
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const dir = KEY_DIR[ev.code];
    const confirm = ev.code === 'Enter' || ev.code === 'NumpadEnter' || ev.code === 'Space';
    const restart = ev.code === 'KeyR';
    if (!dir && !confirm && !restart) return;
    ev.preventDefault();
    if (dir) {
      held[dir].add(ev.code);
    } else if (!ev.repeat && (restart || state === 'title' || state === 'over')) {
      startRound();
    }
  });

  window.addEventListener('keyup', (ev) => {
    const dir = KEY_DIR[ev.code];
    if (dir) held[dir].delete(ev.code);
  });

  window.addEventListener('blur', () => {
    held.left.clear();
    held.right.clear();
  });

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
