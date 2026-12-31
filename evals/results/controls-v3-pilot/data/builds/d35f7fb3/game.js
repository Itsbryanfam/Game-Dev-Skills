'use strict';

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_Y = H - 58;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  // How long the crash is shown with nothing over it.
  const HIT_HOLD = 1.6;
  const SHIP_SHAPE = [[0, -24], [9, -6], [22, 14], [8, 10], [0, 16], [-8, 10], [-22, 14], [-9, -6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
    size: Math.random() < 0.8 ? 1.5 : 2.5,
  }));

  let state = 'title'; // title | playing | hit | over
  let player = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let hit = null;
  let hitTime = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = 'playing';
    player = { x: W / 2, y: SHIP_Y };
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    hit = null;
    hitTime = 0;
    telemetry('start');
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed
      ? Math.min(W - r, Math.max(r, player.x + (Math.random() - 0.5) * 60))
      : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.82 + Math.random() * 0.25);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    const speed = (150 + Math.min(elapsed * 5, 330)) * (0.85 + Math.random() * 0.3);
    rocks.push({ x, y: -r - 4, r, shape, speed, angle: Math.random() * 6.28, spin: (Math.random() - 0.5) * 2.4 });
  }

  const shipPolygon = () => SHIP_SHAPE.map(([x, y]) => [player.x + x, player.y + y]);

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
    const rx = b[0] - a[0];
    const ry = b[1] - a[1];
    const sx = d[0] - c[0];
    const sy = d[1] - c[1];
    const den = rx * sy - ry * sx;
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
    const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * rx, a[1] + t * ry] : null;
  }

  // Returns where the outlines touch, so the crash can be marked at that spot.
  function contactPoint(a, b) {
    const found = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = crossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) {
      found.push(...a.filter((p) => inside(p, b)), ...b.filter((p) => inside(p, a)));
    }
    if (!found.length) return null;
    return {
      x: found.reduce((sum, p) => sum + p[0], 0) / found.length,
      y: found.reduce((sum, p) => sum + p[1], 0) / found.length,
    };
  }

  function crash(rock, point) {
    state = 'hit';
    hitTime = 0;
    hit = { rock, x: point.x, y: point.y };
    best = Math.max(best, points);
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function update(dt) {
    if (state === 'hit' || state === 'over') {
      hitTime += dt;
      if (state === 'hit' && hitTime >= HIT_HOLD) state = 'over';
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    const direction =
      (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) -
      (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
    player.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, player.x + direction * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.16, 0.75 / (1 + elapsed / 28));
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }

    const ship = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - player.x) > rock.r * 1.1 + SHIP_HALF_W) continue;
      if (Math.abs(rock.y - player.y) > rock.r * 1.1 + 24) continue;
      const point = contactPoint(ship, rockPolygon(rock));
      if (point) {
        crash(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function path(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, culprit) {
    path(rockPolygon(rock));
    ctx.fillStyle = culprit ? '#d9542f' : '#77706b';
    ctx.fill();
    ctx.lineWidth = culprit ? 4 : 2;
    ctx.strokeStyle = culprit ? '#ffe45c' : '#b8aea4';
    ctx.stroke();
  }

  function drawShip(crashed) {
    if (state === 'playing') {
      ctx.fillStyle = '#ffb347';
      path([[player.x - 6, player.y + 13], [player.x, player.y + 24 + Math.random() * 8], [player.x + 6, player.y + 13]]);
      ctx.fill();
    }
    path(shipPolygon());
    const flashing = crashed && hitTime < HIT_HOLD && Math.floor(hitTime * 8) % 2 === 0;
    ctx.fillStyle = crashed ? (flashing ? '#ffffff' : '#ff3b4e') : '#5fe3ff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  function drawImpact() {
    const { x, y } = hit;
    const grow = Math.min(1, hitTime / 0.35);

    // The burst starts outside both shapes so it frames the crash without covering it.
    const reach = Math.hypot(hit.rock.x - player.x, hit.rock.y - player.y) / 2 + hit.rock.r + 14;
    const cx = (hit.rock.x + player.x) / 2;
    const cy = (hit.rock.y + player.y) / 2;
    ctx.strokeStyle = '#ffe45c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2 + 0.26;
      const from = reach + (1 - grow) * 30;
      const to = from + (i % 2 ? 8 : 16);
      ctx.moveTo(cx + Math.cos(angle) * from, cy + Math.sin(angle) * from);
      ctx.lineTo(cx + Math.cos(angle) * to, cy + Math.sin(angle) * to);
    }
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#d8142c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function text(value, x, y, size, color = '#ffffff', align = 'center') {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0b0e1f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#56618f';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 150, 76, '#5fe3ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 232, 24, '#c8cfee');
      text('Move: \u2190 \u2192 or A / D        Restart: R', W / 2, 284, 20, '#8f98c4');
      text('Press Enter or Space to start', W / 2, 364, 28, '#ffe45c');
      drawShip(false);
      return;
    }

    const crashed = state === 'hit' || state === 'over';
    ctx.save();
    if (crashed && hitTime < 0.3) {
      const shake = (0.3 - hitTime) * 24;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    // Fade the bystanders so the rock that hit is unmistakable.
    ctx.globalAlpha = crashed ? 0.3 : 1;
    for (const rock of rocks) {
      if (!hit || rock !== hit.rock) drawRock(rock, false);
    }
    ctx.globalAlpha = 1;
    drawShip(crashed);
    if (crashed) {
      // Translucent so the ship stays visible where the two overlap.
      ctx.globalAlpha = 0.7;
      drawRock(hit.rock, true);
      ctx.globalAlpha = 1;
      path(shipPolygon());
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      drawImpact();
    }
    ctx.restore();

    text(`Points ${points}`, 20, 30, 26, '#ffffff', 'left');

    if (state === 'over') {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.9)';
      ctx.fillRect(W / 2 - 210, 70, 420, 230);
      ctx.strokeStyle = '#5fe3ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 210, 70, 420, 230);
      text('GAME OVER', W / 2, 118, 48, '#ff5d6c');
      text(`Points: ${points}`, W / 2, 180, 34);
      text(`Best: ${best}`, W / 2, 218, 20, '#8f98c4');
      text('Press R to play again', W / 2, 265, 24, '#ffe45c');
    }
  }

  const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyR', 'Enter', 'NumpadEnter', 'Space']);

  window.addEventListener('keydown', (event) => {
    if (!GAME_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;
    if (event.code === 'KeyR') {
      startRound();
    } else if (state === 'title' && ['Enter', 'NumpadEnter', 'Space'].includes(event.code)) {
      startRound();
    }
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  window.addEventListener('blur', () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a backgrounded tab does not fast-forward into a crash.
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
