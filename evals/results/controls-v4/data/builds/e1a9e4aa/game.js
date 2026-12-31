(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 24;
  const POINTS_PER_SECOND = 10;
  // Time the frozen crash stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;
  const SHIP_SHAPE = [[0, -26], [9, -6], [24, 14], [8, 11], [0, 16], [-8, 11], [-24, 14], [-9, -6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  function fit() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
  }
  window.addEventListener('resize', fit);
  fit();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  let state = 'title';
  let ship = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let newBest = false;
  let spawnIn = 0;
  let hitTime = 0;
  let impact = null;
  let clock = 0;

  const held = new Set();

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = 'playing';
    ship = { x: W / 2, y: SHIP_Y };
    rocks = [];
    elapsed = 0;
    points = 0;
    newBest = false;
    spawnIn = 0.6;
    impact = null;
    hitTime = 0;
    telemetry('start');
  }

  const LEFT = ['ArrowLeft', 'KeyA'];
  const RIGHT = ['ArrowRight', 'KeyD'];

  window.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const code = ev.code || ev.key;
    if (LEFT.includes(code) || RIGHT.includes(code)) {
      held.add(code);
      ev.preventDefault();
    } else if (code === 'KeyR') {
      if (!ev.repeat) startRound();
    } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
      ev.preventDefault();
      if (state === 'title' && !ev.repeat) startRound();
    }
  });
  window.addEventListener('keyup', (ev) => held.delete(ev.code || ev.key));
  window.addEventListener('blur', () => held.clear());

  function spawnRock() {
    const r = 15 + Math.random() * 22;
    // Some rocks aim near the ship so that sitting still is never safe.
    let x = Math.random() < 0.25 ? ship.x + (Math.random() - 0.5) * 80 : Math.random() * W;
    x = Math.max(r, Math.min(W - r, x));
    const base = Math.min(170 + elapsed * 5.5, 540);
    const verts = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const d = r * (0.84 + Math.random() * 0.22);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x,
      y: -r - 4,
      r,
      verts,
      vy: base * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function closestOnShip(px, py) {
    let inside = false;
    let best = null;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const ax = ship.x + SHIP_SHAPE[j][0];
      const ay = ship.y + SHIP_SHAPE[j][1];
      const bx = ship.x + SHIP_SHAPE[i][0];
      const by = ship.y + SHIP_SHAPE[i][1];
      if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
      const x = ax + dx * t;
      const y = ay + dy * t;
      const d = Math.hypot(px - x, py - y);
      if (!best || d < best.d) best = { x, y, d };
    }
    if (inside) best.d = 0;
    return best;
  }

  function hit(rock, contact) {
    state = 'hit';
    hitTime = 0;
    const sparks = Array.from({ length: 16 }, (_, i) => ({
      a: (i / 16) * Math.PI * 2 + Math.random() * 0.3,
      speed: 80 + Math.random() * 120,
    }));
    impact = { rock, x: contact.x, y: contact.y, sparks };
    newBest = points > best;
    best = Math.max(best, points);
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function update(dt) {
    clock += dt;
    if (state === 'hit' || state === 'over') {
      hitTime += dt;
      if (state === 'hit' && hitTime >= HIT_HOLD) state = 'over';
      return;
    }
    for (const s of stars) {
      s.y += s.s * 18 * dt;
      if (s.y > H) s.y -= H;
    }
    if (state !== 'playing') return;

    const dir = (RIGHT.some((k) => held.has(k)) ? 1 : 0) - (LEFT.some((k) => held.has(k)) ? 1 : 0);
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, ship.x + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30)) * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }

    for (const rock of rocks) {
      const contact = closestOnShip(rock.x, rock.y);
      if (contact.d <= rock.r * 0.9) {
        hit(rock, contact);
        break;
      }
    }
  }

  function drawRock(rock, fill, stroke, lineWidth) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.verts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(rock.r * 0.28, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.32, rock.r * 0.26, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(crashed) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === 'playing' || state === 'title') {
      const flame = 10 + Math.sin(clock * 40) * 3;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 16 + flame);
      ctx.lineTo(6, 13);
      ctx.fill();
    }
    ctx.beginPath();
    SHIP_SHAPE.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    const flash = crashed && hitTime < HIT_HOLD && Math.floor(hitTime * 8) % 2 === 0;
    ctx.fillStyle = crashed ? (flash ? '#ffffff' : '#ff4d5e') : '#5ee7ff';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#0b2a45';
    ctx.beginPath();
    ctx.ellipse(0, -5, 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const t = Math.min(hitTime, HIT_HOLD);
    ctx.save();

    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 3;
    for (const spark of impact.sparks) {
      const from = 14 + spark.speed * Math.min(t, 0.35);
      ctx.beginPath();
      ctx.moveTo(impact.x + Math.cos(spark.a) * from, impact.y + Math.sin(spark.a) * from);
      ctx.lineTo(impact.x + Math.cos(spark.a) * (from + 12), impact.y + Math.sin(spark.a) * (from + 12));
      ctx.stroke();
    }

    const cx = (ship.x + impact.rock.x) / 2;
    const cy = (ship.y + impact.rock.y) / 2;
    const radius = 60 + (t < 0.4 ? (0.4 - t) * 220 : Math.sin(t * 8) * 3);
    ctx.strokeStyle = '#ff4d5e';
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawContact() {
    ctx.save();
    ctx.translate(impact.x, impact.y);
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 4 : 11;
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd23f';
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color, weight = 'bold') {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function render() {
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#8fa3c8';
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    const crashed = impact !== null;

    ctx.save();
    if (crashed && hitTime < 0.35) {
      const k = (0.35 - hitTime) * 24;
      ctx.translate(Math.sin(hitTime * 90) * k, Math.cos(hitTime * 70) * k);
    }
    ctx.globalAlpha = crashed ? 0.3 : 1;
    for (const rock of rocks) {
      if (!crashed || rock !== impact.rock) drawRock(rock, '#8a7565', '#c3ab95', 2);
    }
    ctx.globalAlpha = 1;
    if (crashed) {
      drawImpact();
      drawRock(impact.rock, '#c8553d', '#ffe0a3', 4);
    }
    drawShip(crashed);
    if (crashed) drawContact();
    ctx.restore();

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 150, 76, '#ffffff', '900');
      text('Dodge the falling rocks. Survive to score.', W / 2, 222, 22, '#aebbd6', 'normal');
      text('Move:  ← →  or  A D', W / 2, 282, 22, '#5ee7ff');
      text('Restart:  R', W / 2, 316, 22, '#5ee7ff');
      text('Press Enter or Space to start', W / 2, 388, 28, '#ffd23f');
      return;
    }

    if (state !== 'over') {
      text(`Points ${points}`, W / 2, 28, 26, '#ffffff');
    }

    // The panel stays in the upper part of the screen so the crash remains visible below it.
    if (state === 'over') {
      ctx.fillStyle = 'rgba(16, 24, 48, 0.92)';
      ctx.strokeStyle = '#5ee7ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 60, 440, 260, 16);
      ctx.fill();
      ctx.stroke();
      text('GAME OVER', W / 2, 112, 48, '#ff4d5e', '900');
      text(`Points: ${points}`, W / 2, 176, 36, '#ffffff');
      text(newBest ? 'New best!' : `Best: ${best}`, W / 2, 222, 22, '#aebbd6', 'normal');
      text('Press R to play again', W / 2, 280, 26, '#ffd23f');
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
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
