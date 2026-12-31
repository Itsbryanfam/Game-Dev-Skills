(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  const STEP = 1 / 120;
  const SHIP_Y = H - 44;
  const SHIP_HALF = 22;
  const SHIP_SPEED = 440;
  const POINTS_PER_SECOND = 10;
  // The impact stays uncovered this long before the game-over panel fades in.
  const IMPACT_HOLD = 1.5;
  const PANEL_FADE = 0.35;

  // Outline relative to the ship's center; used for both drawing and collision.
  const HULL = [[0, -24], [9, -4], [SHIP_HALF, 16], [7, 11], [-7, 11], [-SHIP_HALF, 16], [-9, -4]];

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  const held = { left: new Set(), right: new Set() };
  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let impact = null;
  let impactAge = 0;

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
    impactAge = 0;
    log('start');
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX : r + Math.random() * (W - 2 * r);
    const speed = Math.min(560, 170 + elapsed * 6) * (0.9 + Math.random() * 0.25);
    const shape = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const d = 0.82 + Math.random() * 0.22;
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function rockOutline(rock) {
    const cos = Math.cos(rock.angle);
    const sin = Math.sin(rock.angle);
    return rock.shape.map(([px, py]) => [
      rock.x + (px * cos - py * sin) * rock.r,
      rock.y + (px * sin + py * cos) * rock.r,
    ]);
  }

  function inside([x, y], poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  // Returns the point where the drawn rock touches the drawn ship, or null.
  function contact(rock) {
    if (rock.y + rock.r * 1.05 < SHIP_Y - 24 || Math.abs(rock.x - shipX) > rock.r * 1.05 + SHIP_HALF) {
      return null;
    }
    const ship = HULL.map(([x, y]) => [shipX + x, SHIP_Y + y]);
    const stone = rockOutline(rock);
    const points = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < stone.length; j++) {
        const p = crossing(ship[i], ship[(i + 1) % ship.length], stone[j], stone[(j + 1) % stone.length]);
        if (p) points.push(p);
      }
    }
    if (!points.length) {
      const swallowed = ship.find((p) => inside(p, stone));
      if (!swallowed) return null;
      points.push(swallowed);
    }
    return {
      x: points.reduce((sum, p) => sum + p[0], 0) / points.length,
      y: points.reduce((sum, p) => sum + p[1], 0) / points.length,
    };
  }

  function endRound(rock, at) {
    state = 'over';
    impact = { rock, x: at.x, y: at.y };
    impactAge = 0;
    log('hit');
    log('game_over', { points });
  }

  function update(dt) {
    elapsed += dt;

    const dir = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    shipX = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, shipX + dir * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.85 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.05 < H);

    for (const rock of rocks) {
      const at = contact(rock);
      if (at) {
        endRound(rock, at);
        return;
      }
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log('points', { v: points });
    }
  }

  function trace(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    trace(rockOutline(rock));
    ctx.fillStyle = struck ? '#c4553f' : '#8d7f73';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ffe066' : '#c9bcae';
    ctx.stroke();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (!struck && state === 'playing') {
      ctx.beginPath();
      ctx.moveTo(-6, 12);
      ctx.lineTo(0, 22 + Math.random() * 9);
      ctx.lineTo(6, 12);
      ctx.fillStyle = '#ffa53b';
      ctx.fill();
    }
    trace(HULL);
    ctx.fillStyle = struck ? '#ffffff' : '#55d6ff';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ff3b4e' : '#d9f6ff';
    ctx.stroke();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y } = impact;
    const burst = Math.min(1, impactAge / 0.3);

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (14 + 36 * burst), Math.sin(a) * (14 + 36 * burst));
      ctx.lineTo(Math.cos(a) * (26 + 46 * burst), Math.sin(a) * (26 + 46 * burst));
      ctx.stroke();
    }
    ctx.strokeStyle = '#ff3b4e';
    ctx.beginPath();
    ctx.arc(0, 0, 80 - 20 * burst + Math.sin(impactAge * 8) * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const labelX = Math.max(60, Math.min(W - 60, x));
    text('HIT!', labelX, y - 104, 40, '#ff6b78');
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
    ctx.fillStyle = '#6f7aa8';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === 'title') {
      drawShip(false);
      text('ROCK DODGE', W / 2, 150, 72, '#ffffff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 225, 22, '#aeb8e0');
      text('Move: \u2190 \u2192 or A / D      Restart: R', W / 2, 275, 22, '#aeb8e0');
      text('Press Enter or Space to start', W / 2, 355, 28, '#ffe066');
      return;
    }

    if (state === 'playing') {
      for (const rock of rocks) drawRock(rock, false);
      drawShip(false);
    } else {
      ctx.globalAlpha = 0.3;
      for (const rock of rocks) if (rock !== impact.rock) drawRock(rock, false);
      ctx.globalAlpha = 1;
      drawRock(impact.rock, true);
      drawShip(true);
      drawImpact();
    }

    text(`Points: ${points}`, 20, 30, 26, '#ffffff', 'left');

    if (state === 'over' && impactAge >= IMPACT_HOLD) {
      // The panel sits high enough to leave the ship and the rock in view.
      ctx.globalAlpha = Math.min(1, (impactAge - IMPACT_HOLD) / PANEL_FADE);
      ctx.fillStyle = 'rgba(16, 20, 46, 0.94)';
      ctx.fillRect(W / 2 - 220, 60, 440, 230);
      ctx.strokeStyle = '#55d6ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 60, 440, 230);
      text('GAME OVER', W / 2, 110, 48, '#ffffff');
      text(`Points: ${points}`, W / 2, 180, 36, '#ffe066');
      text('Press R to play again', W / 2, 248, 24, '#aeb8e0');
      ctx.globalAlpha = 1;
    }
  }

  function direction(e) {
    if (e.key === 'ArrowLeft' || e.code === 'KeyA' || e.key === 'a' || e.key === 'A') return held.left;
    if (e.key === 'ArrowRight' || e.code === 'KeyD' || e.key === 'd' || e.key === 'D') return held.right;
    return null;
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const side = direction(e);
    const confirm = e.key === 'Enter' || e.key === ' ' || e.code === 'Space';
    const restart = e.code === 'KeyR' || e.key === 'r' || e.key === 'R';
    if (side || confirm || restart) e.preventDefault();

    if (side) side.add(e.code || e.key);
    if (e.repeat) return;
    if (confirm && state === 'title') startRound();
    else if (restart && state !== 'title') startRound();
  });

  window.addEventListener('keyup', (e) => {
    const side = direction(e);
    if (side) side.delete(e.code || e.key);
  });

  window.addEventListener('blur', () => {
    held.left.clear();
    held.right.clear();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;

    if (state === 'playing') {
      pending += dt;
      while (pending >= STEP && state === 'playing') {
        update(STEP);
        pending -= STEP;
      }
    } else {
      pending = 0;
      if (state === 'over') impactAge += dt;
    }

    if (state !== 'over') {
      for (const star of stars) star.y = (star.y + star.speed * dt) % H;
    }

    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
