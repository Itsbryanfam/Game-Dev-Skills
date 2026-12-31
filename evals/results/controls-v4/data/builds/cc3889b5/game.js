(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 494;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  // Triangle relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [SHIP_HALF_W, 18], [-SHIP_HALF_W, 18]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 40,
  }));

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Set();

  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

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
    spawnIn = 0.5;
    spawned = 0;
    player.x = W / 2;
    telemetry('start');
    setPoints(0);
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    spawned += 1;
    // Every third rock aims at the ship, so no spot stays safe for long.
    const x = spawned % 3 === 0 ? player.x : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: Math.min(640, 180 + elapsed * 6) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.88 + Math.random() * 0.18);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < rock.r * 0.92) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  function update(dt) {
    if (state === 'over') return;

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    player.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, player.x + direction() * SHIP_SPEED * dt));
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 - elapsed * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      // Collision ignores spin: the outline is near enough to a circle.
      if (touchesShip(rock)) {
        state = 'over';
        telemetry('hit');
        telemetry('game_over', { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function polygon(points2d, fill, stroke) {
    ctx.beginPath();
    for (const [x, y] of points2d) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function text(value, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, W / 2, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === 'playing') {
      const flame = 30 + Math.random() * 10;
      polygon([[-9, 18], [0, flame], [9, 18]], '#ff9f43', '#ffd166');
    }
    polygon(SHIP_SHAPE, state === 'over' ? '#ff5d5d' : '#4dd8ff', '#e8fbff');
    ctx.fillStyle = '#0b1a33';
    ctx.beginPath();
    ctx.arc(0, 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = '#0a0f1f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#6f7fa8';
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    if (state === 'title') {
      text('ROCK DODGE', 170, 76, '#ffffff');
      text('Dodge the falling rocks. Survive to score.', 250, 24, '#a9b8de');
      text('Move: \u2190 \u2192 or A / D      Restart: R', 300, 22, '#a9b8de');
      text('Press Enter or Space to start', 380, 28, '#ffd166');
      drawShip();
      return;
    }

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, '#8a7565', '#c9b39d');
      ctx.restore();
    }
    drawShip();

    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`Points: ${points}`, 18, 16);

    if (state === 'over') {
      ctx.fillStyle = 'rgba(5, 7, 15, 0.72)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', 180, 64, '#ff6b6b');
      text(`Points: ${points}`, 265, 40, '#ffffff');
      text('Press R to play again', 350, 28, '#ffd166');
    }
  }

  const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyR', 'Space', 'Enter', 'NumpadEnter']);

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !GAME_KEYS.has(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;

    if (event.code === 'KeyR') {
      if (state !== 'title') startRound();
    } else if (state === 'title' && ['Space', 'Enter', 'NumpadEnter'].includes(event.code)) {
      startRound();
    }
  });

  window.addEventListener('keyup', (event) => held.delete(event.code));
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
