'use strict';

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const SHIP_Y = 495;
  const POINTS_PER_SECOND = 10;
  // Hull triangle relative to the ship's position; used for drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_W, 18], [-SHIP_HALF_W, 18]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Map();
  let state = 'title';
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let overFor = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 40,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry('points', { v: points });
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    ship.x = W / 2;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    overFor = 0;
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const fall = Math.min(600, 170 + elapsed * 4.5);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      // Spanning the full width keeps the screen edges from being safe spots.
      x: Math.random() * W,
      y: -r,
      r,
      speed: fall * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, () => 0.85 + Math.random() * 0.2),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const radius = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= radius) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const dirs = new Set(held.values());
    return (dirs.has(1) ? 1 : 0) - (dirs.has(-1) ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state === 'over') overFor += dt;
    if (state !== 'playing') return;

    elapsed += dt;
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.85 - elapsed * 0.0085);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function path(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color = '#fff', align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === 'playing') {
      path([[-9, 18], [9, 18], [0, 30 + Math.random() * 10]]);
      ctx.fillStyle = '#ff9f1c';
      ctx.fill();
    }
    path(HULL);
    ctx.fillStyle = state === 'over' ? '#ff4d5a' : '#4de1ff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 1, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#0b1026';
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    path(rock.shape.map((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      return [Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale];
    }));
    ctx.fillStyle = '#8d7b6a';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d3bfa8';
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = '#0b1026';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#56608f';
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 160, 72, '#4de1ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 240, 22);
      text('Left / Right or A / D to move    R to restart', W / 2, 280, 20, '#aab3d9');
      text('Press Enter or Space to start', W / 2, 350, 28, '#ffd166');
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'playing') {
      text(`Points: ${points}`, 20, 30, 24, '#fff', 'left');
      return;
    }

    ctx.fillStyle = 'rgba(5, 8, 20, 0.72)';
    ctx.fillRect(0, 0, W, H);
    text('GAME OVER', W / 2, 180, 64, '#ff4d5a');
    text(`Points: ${points}`, W / 2, 265, 36);
    text('Press R, Enter or Space to play again', W / 2, 350, 24, '#ffd166');
  }

  function directionFor(key) {
    if (key === 'arrowleft' || key === 'a') return -1;
    if (key === 'arrowright' || key === 'd') return 1;
    return 0;
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const dir = directionFor(key);
    const confirm = key === 'enter' || key === ' ';
    if (dir || confirm) event.preventDefault();

    // Keyed by physical key so a Shift change mid-press can't leave a key stuck.
    if (dir) held.set(event.code || key, dir);
    if (event.repeat) return;

    if (key === 'r') {
      startRound();
    } else if (confirm) {
      // The delay stops a press meant for the round just lost from skipping the score.
      if (state === 'title' || (state === 'over' && overFor > 0.5)) startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener('blur', () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so returning to a background tab doesn't fast-forward the round.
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
