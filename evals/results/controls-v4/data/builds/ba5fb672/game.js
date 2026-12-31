(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 20;
  const SHIP_Y = 494;
  // Time the frozen crash stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;
  const HULL = [[0, -24], [SHIP_HALF_W, 18], [-SHIP_HALF_W, 18]];
  const FONT = 'ui-monospace, Menlo, Consolas, monospace';

  const ctx = document.getElementById('game').getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
    v: 8 + Math.random() * 30,
  }));

  const held = new Map();
  const ship = { x: W / 2, y: SHIP_Y };
  let state = 'title';
  let rocks = [];
  let sparks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let hitAge = 0;
  let killer = null;
  let contact = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = 'playing';
    ship.x = W / 2;
    rocks = [];
    sparks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.5;
    hitAge = 0;
    killer = null;
    contact = null;
    telemetry('start');
    telemetry('points', { v: 0 });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? ship.x + (Math.random() - 0.5) * 60 : r + Math.random() * (W - 2 * r);
    const speed = Math.min(560, 170 + elapsed * 5.5) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      vy: speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.86 + Math.random() * 0.2),
    });
  }

  function closestOnSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return { x: ax + dx * t, y: ay + dy * t };
  }

  function touchPoint(rock) {
    const reach = rock.r * 0.92;
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    let inside = true;
    let best = null;
    let bestDistance = Infinity;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
      const p = closestOnSegment(px, py, ax, ay, bx, by);
      const d = Math.hypot(px - p.x, py - p.y);
      if (d < bestDistance) {
        best = p;
        bestDistance = d;
      }
    }
    if (!inside && bestDistance > reach) return null;
    return { x: ship.x + best.x, y: ship.y + best.y };
  }

  function crash(rock, point) {
    state = 'hit';
    hitAge = 0;
    killer = rock;
    contact = point;
    sparks = Array.from({ length: 36 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 260;
      return { x: point.x, y: point.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.8 };
    });
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function update(dt) {
    if (state === 'title' || state === 'playing') {
      for (const s of stars) {
        s.y += s.v * dt;
        if (s.y > H) s.y -= H;
      }
    }

    if (state === 'hit' || state === 'over') {
      hitAge += dt;
      for (const p of sparks) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
      }
      sparks = sparks.filter((p) => p.life > 0);
      if (state === 'hit' && hitAge >= HIT_HOLD) state = 'over';
      return;
    }

    if (state !== 'playing') return;

    elapsed += dt;
    const directions = new Set(held.values());
    const move = (directions.has(1) ? 1 : 0) - (directions.has(-1) ? 1 : 0);
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + move * SHIP_SPEED * dt));

    const earned = Math.floor(elapsed * 10);
    if (earned !== points) {
      points = earned;
      telemetry('points', { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.011) * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      const point = touchPoint(rock);
      if (point) {
        crash(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function drawRock(rock, fill, stroke, width) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.restore();
  }

  function drawShip(crashed) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (!crashed) {
      ctx.fillStyle = '#ffb02e';
      ctx.beginPath();
      ctx.moveTo(-8, 17);
      ctx.lineTo(0, 27 + Math.random() * 8);
      ctx.lineTo(8, 17);
      ctx.fill();
    }
    ctx.beginPath();
    for (const [x, y] of HULL) ctx.lineTo(x, y);
    ctx.closePath();
    const flashOn = crashed && (hitAge >= HIT_HOLD || Math.floor(hitAge * 10) % 2 === 0);
    ctx.fillStyle = crashed ? (flashOn ? '#ff2d55' : '#ffffff') : '#5ce1ff';
    ctx.fill();
    ctx.lineWidth = crashed ? 3 : 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#0b2a45';
    ctx.beginPath();
    ctx.arc(0, 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    for (const p of sparks) {
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;

    const pulse = hitAge < HIT_HOLD ? Math.sin(hitAge * 12) * 4 : 0;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc((ship.x + killer.x) / 2, (ship.y + killer.y) / 2, killer.r + 40 + pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 4 : 13;
      ctx.lineTo(contact.x + Math.cos(a) * r, contact.y + Math.sin(a) * r);
    }
    ctx.fill();
  }

  function text(value, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    const crashed = state === 'hit' || state === 'over';
    ctx.fillStyle = '#0a0d1c';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (crashed && hitAge < 0.35) {
      const shake = (0.35 - hitAge) * 22;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = '#7f8ab8';
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    for (const rock of rocks) {
      if (rock === killer) continue;
      if (crashed) drawRock(rock, '#2c2a33', '#4a4654', 2);
      else drawRock(rock, '#8a7565', '#c9b29c', 2);
    }

    if (state !== 'title') {
      if (crashed) drawRock(killer, '#d9480f', '#ffd166', 4);
      drawShip(crashed);
      if (crashed) drawImpact();
    }
    ctx.restore();

    if (state === 'title') {
      drawShip(false);
      text('ROCK DODGE', W / 2, 150, 72, '#5ce1ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 230, 22, '#e6e9ff');
      text('Move: \u2190 \u2192 or A D      Restart: R', W / 2, 275, 20, '#9aa3cc');
      text('Press Enter or Space to start', W / 2, 355, 26, '#ffd166');
      return;
    }

    text(`POINTS ${points}`, 20, 30, 24, '#e6e9ff', 'left');

    // The panel stays in the upper part of the screen, clear of the crash below.
    if (state === 'over') {
      ctx.fillStyle = 'rgba(16, 20, 42, 0.94)';
      ctx.fillRect(250, 70, 460, 240);
      ctx.strokeStyle = '#5ce1ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(250, 70, 460, 240);
      text('GAME OVER', W / 2, 120, 48, '#ff5d73');
      text(`You scored ${points} points`, W / 2, 190, 28, '#ffffff');
      text('Press R, Enter or Space to play again', W / 2, 260, 19, '#ffd166');
    }
  }

  function directionOf(e) {
    const key = e.key.toLowerCase();
    if (e.code === 'ArrowLeft' || e.code === 'KeyA' || key === 'arrowleft' || key === 'a') return -1;
    if (e.code === 'ArrowRight' || e.code === 'KeyD' || key === 'arrowright' || key === 'd') return 1;
    return 0;
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const direction = directionOf(e);
    const confirm = e.key === 'Enter' || e.key === ' ' || e.code === 'Space';
    if (direction || confirm) e.preventDefault();
    if (direction) held.set(e.code || e.key.toLowerCase(), direction);
    if (e.repeat) return;

    if ((e.code === 'KeyR' || e.key.toLowerCase() === 'r') && state !== 'title') startRound();
    else if (confirm && (state === 'title' || state === 'over')) startRound();
  });

  window.addEventListener('keyup', (e) => held.delete(e.code || e.key.toLowerCase()));
  window.addEventListener('blur', () => held.clear());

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
