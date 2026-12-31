(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 40;
  const SHIP_HALF = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  // Hit circles relative to the ship's centre, kept just inside the drawn hull.
  const SHIP_HITBOX = [
    { dx: 0, dy: -13, r: 6 },
    { dx: 0, dy: 3, r: 11 },
    { dx: -13, dy: 11, r: 6 },
    { dx: 13, dy: 11, r: 6 },
  ];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;
  let points = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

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
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.6;
    spawnCount = 0;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function spawnRock() {
    spawnCount += 1;
    const r = 14 + Math.random() * 24;
    // Every fourth rock aims at the ship so that sitting still is never safe.
    const aimed = spawnCount % 4 === 0;
    const x = aimed ? shipX : r + Math.random() * (W - 2 * r);
    const fall = Math.min(190 + elapsed * 6, 560);
    const sides = 9;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      vy: fall * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.25);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some((c) => {
      const dx = rock.x - (shipX + c.dx);
      const dy = rock.y - (SHIP_Y + c.dy);
      const reach = rock.r * 0.9 + c.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function update(dt) {
    for (const s of stars) {
      s.y += s.speed * dt;
      if (s.y > H) s.y -= H;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, shipX));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.17, 0.75 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    // The epsilon keeps accumulated float error from delaying a whole point by a step.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
    if (rocks.some(touchesShip)) endRound();
  }

  function drawPolygon(vertices, fill, stroke) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === 'playing') {
      const flame = 24 + Math.random() * 8;
      drawPolygon([[-6, 12], [0, flame], [6, 12]], '#ffb13b');
    }
    drawPolygon([[0, -22], [8, -4], [22, 16], [6, 12], [-6, 12], [-22, 16], [-8, -4]], '#58d6ff', '#d8f6ff');
    drawPolygon([[0, -11], [4, 0], [-4, 0]], '#0b2a4a');
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    drawPolygon(rock.shape, '#8b7766', '#c9b39c');
    ctx.fillStyle = '#6a594c';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = W / 2, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#070b18';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#56628a';
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', 180, 76, '#ffffff');
      text('Move with \u2190 \u2192 or A / D. R restarts.', 275, 24, '#a9b6de');
      text('Press Enter or Space to start', 345, 30, '#ffd166');
    } else if (state === 'playing') {
      text(`Points: ${points}`, 30, 26, '#ffffff', 20, 'left');
    } else {
      ctx.fillStyle = 'rgba(7, 11, 24, 0.75)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', 170, 68, '#ff6b6b');
      text(`Points: ${points}`, 260, 40, '#ffffff');
      text('Press R, Enter or Space to play again', 385, 28, '#ffd166');
    }
  }

  // Replay tools may send events carrying only `key`, so fall back to it.
  function keyName(event) {
    if (event.code) return event.code;
    const k = event.key || '';
    if (k === ' ') return 'Space';
    return k.length === 1 ? 'Key' + k.toUpperCase() : k;
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (['ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'NumpadEnter'].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    const confirm = key === 'Enter' || key === 'NumpadEnter' || key === 'Space';
    if (key === 'KeyR' || (confirm && state !== 'playing')) startRound();
  });
  window.addEventListener('keyup', (event) => held.delete(keyName(event)));
  window.addEventListener('blur', () => held.clear());

  let last = performance.now();
  let backlog = 0;
  function frame(now) {
    // Capped so that returning to a background tab does not fast-forward the round.
    backlog += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (backlog >= STEP) {
      update(STEP);
      backlog -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
