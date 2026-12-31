(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 488;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen crash stays uncovered before the game-over panel fades in.
  const HIT_HOLD = 1.6;
  const PANEL_FADE = 0.35;

  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [
    [0, -24], [7, -8], [22, 12], [22, 18], [8, 13],
    [-8, 13], [-22, 18], [-22, 12], [-7, -8],
  ];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 40,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const held = new Map();
  const ship = { x: W / 2, y: SHIP_Y };

  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let crash = null;
  let clock = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    crash = null;
    ship.x = W / 2;
    telemetry('start');
    telemetry('points', { v: points });
  }

  function spawnRock() {
    const r = 16 + Math.random() * 20;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25
      ? Math.min(W - r, Math.max(r, ship.x))
      : r + Math.random() * (W - 2 * r);
    const baseSpeed = Math.min(620, 170 + elapsed * 4.5);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x,
      y: -r - 4,
      r,
      vy: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      radii: Array.from({ length: sides }, () => r * (0.8 + Math.random() * 0.2)),
    });
  }

  function rockPolygon(rock) {
    const n = rock.radii.length;
    return rock.radii.map((radius, i) => {
      const a = rock.angle + (i / n) * Math.PI * 2;
      return [rock.x + Math.cos(a) * radius, rock.y + Math.sin(a) * radius];
    });
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [ship.x + x, ship.y + y]);
  }

  function pointInPolygon([px, py], poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  // Returns the point of contact, or null if the outlines do not touch.
  function contactPoint(a, b) {
    const hits = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = segmentCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) hits.push(p);
      }
    }
    if (!hits.length) {
      if (pointInPolygon(a[0], b)) return a[0];
      if (pointInPolygon(b[0], a)) return b[0];
      return null;
    }
    return [
      hits.reduce((sum, p) => sum + p[0], 0) / hits.length,
      hits.reduce((sum, p) => sum + p[1], 0) / hits.length,
    ];
  }

  function hitShip(rock, at) {
    state = 'over';
    const sparks = Array.from({ length: 22 }, () => {
      const a = Math.random() * Math.PI * 2;
      return { dx: Math.cos(a), dy: Math.sin(a), reach: 24 + Math.random() * 56 };
    });
    crash = { rock, x: at[0], y: at[1], age: 0, sparks };
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function direction() {
    let left = false;
    let right = false;
    for (const dir of held.values()) {
      if (dir < 0) left = true;
      else right = true;
    }
    return Number(right) - Number(left);
  }

  function update(dt) {
    clock += dt;
    if (state === 'over') {
      crash.age += dt;
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    ship.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, ship.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn = Math.max(0.16, 0.75 * Math.exp(-elapsed / 55)) * (0.75 + Math.random() * 0.5);
    }

    const hull = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - ship.x) > rock.r + SHIP_HALF_W || Math.abs(rock.y - ship.y) > rock.r + 24) continue;
      const at = contactPoint(hull, rockPolygon(rock));
      if (at) {
        hitShip(rock, at);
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

  function tracePolygon(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    tracePolygon(rockPolygon(rock));
    ctx.fillStyle = struck ? '#c2412d' : '#77675c';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ffd166' : '#b9a594';
    ctx.stroke();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath();
    ctx.arc(
      rock.x + Math.cos(rock.angle) * rock.r * 0.35,
      rock.y + Math.sin(rock.angle) * rock.r * 0.35,
      rock.r * 0.22, 0, Math.PI * 2,
    );
    ctx.fill();
  }

  function drawShip(struck) {
    if (!struck && state === 'playing') {
      const flame = 10 + Math.sin(clock * 40) * 4;
      ctx.fillStyle = '#ff9f43';
      tracePolygon([[ship.x - 6, ship.y + 13], [ship.x + 6, ship.y + 13], [ship.x, ship.y + 17 + flame]]);
      ctx.fill();
    }
    tracePolygon(shipPolygon());
    ctx.fillStyle = struck ? '#ffffff' : '#4dd6ff';
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? '#ff3b5c' : '#d7f6ff';
    ctx.stroke();
    ctx.fillStyle = '#0b2545';
    ctx.beginPath();
    ctx.ellipse(ship.x, ship.y - 3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSparks() {
    const { x, y, age, sparks } = crash;
    const burst = Math.min(1, age / 0.5);
    const eased = 1 - (1 - burst) ** 3;

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffd166';
    ctx.beginPath();
    for (const spark of sparks) {
      const from = 8 + spark.reach * eased * 0.6;
      const to = 14 + spark.reach * eased;
      ctx.moveTo(x + spark.dx * from, y + spark.dy * from);
      ctx.lineTo(x + spark.dx * to, y + spark.dy * to);
    }
    ctx.stroke();
  }

  function drawImpactMarker() {
    const { x, y, age } = crash;
    ctx.strokeStyle = '#ff3b5c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 66 + Math.sin(age * 7) * 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  function text(value, x, y, size, color, weight = 700) {
    ctx.font = `${weight} ${size}px system-ui, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawTitle() {
    text('ROCK DODGE', W / 2, 150, 76, '#ffd166', 900);
    text('Dodge the falling rocks. Every moment you survive earns points.', W / 2, 225, 22, '#cfd8ff', 500);
    text('Move:  \u2190 \u2192  or  A D          Restart:  R', W / 2, 270, 20, '#8f9bc4', 500);
    text('Press Enter or Space to start', W / 2, 345, 28, '#ffffff');
  }

  // The panel stays in the upper part of the screen so the crash below remains visible.
  function drawGameOver(alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(14, 18, 40, 0.94)';
    ctx.strokeStyle = '#ff3b5c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 210, 80, 420, 240, 16);
    ctx.fill();
    ctx.stroke();
    text('GAME OVER', W / 2, 128, 44, '#ff6b81', 900);
    text('Points', W / 2, 174, 20, '#8f9bc4', 500);
    text(String(points), W / 2, 220, 56, '#ffd166', 900);
    text('Press R to play again', W / 2, 284, 24, '#ffffff');
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#56618f';
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    if (state === 'title') {
      drawTitle();
      drawShip(false);
      return;
    }

    ctx.save();
    if (crash && crash.age < 0.35) {
      const shake = 7 * (1 - crash.age / 0.35);
      ctx.translate(Math.sin(crash.age * 90) * shake, Math.cos(crash.age * 70) * shake);
    }

    for (const rock of rocks) {
      if (!crash || rock !== crash.rock) drawRock(rock, false);
    }

    if (crash) {
      // Dim everything else so the ship and the rock that hit it stand out.
      ctx.fillStyle = 'rgba(5, 6, 15, 0.6)';
      ctx.fillRect(-10, -10, W + 20, H + 20);
      drawSparks();
      drawShip(true);
      drawRock(crash.rock, true);
      // Re-outline the ship so the rock never hides it.
      tracePolygon(shipPolygon());
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      drawImpactMarker();
    } else {
      drawShip(false);
    }
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 24px system-ui, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`Points: ${points}`, 18, 14);

    if (crash && crash.age >= HIT_HOLD) {
      drawGameOver(Math.min(1, (crash.age - HIT_HOLD) / PANEL_FADE));
    }
  }

  function keyName(event) {
    return event.key.length === 1 ? event.key.toLowerCase() : event.key;
  }

  function moveDirection(event) {
    const key = keyName(event);
    if (key === 'ArrowLeft' || key === 'a' || event.code === 'KeyA') return -1;
    if (key === 'ArrowRight' || key === 'd' || event.code === 'KeyD') return 1;
    return 0;
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = moveDirection(event);
    if (dir) {
      held.set(event.code || keyName(event), dir);
      event.preventDefault();
      return;
    }

    const isStart = event.key === 'Enter' || event.key === ' ' || event.code === 'Space';
    const isRestart = keyName(event) === 'r' || event.code === 'KeyR';
    if (isStart || isRestart) event.preventDefault();
    if (event.repeat) return;
    if ((state === 'title' && isStart) || (state !== 'title' && isRestart)) startRound();
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code || keyName(event));
  });

  window.addEventListener('blur', () => held.clear());

  function fit() {
    const scale = Math.min(1, window.innerWidth / W, window.innerHeight / H) || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
  }
  window.addEventListener('resize', fit);
  fit();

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
