(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_NOSE = 22;
  const SHIP_TAIL = 16;

  const RAMP_SECONDS = 90;
  const FALL_SPEED = [170, 520];
  const SPAWN_GAP = [0.85, 0.2];
  // Some rocks drop straight at the ship so that sitting still is never safe.
  const AIMED_CHANCE = 0.22;

  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');

  const player = { x: W / 2, y: H - 40 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    depth: 0.3 + Math.random() * 0.7,
  }));

  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

  function emit(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    emit('points', { v });
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    player.x = W / 2;
    emit('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    emit('hit');
    emit('game_over', { points });
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function spawnRock() {
    const ramp = Math.min(1, elapsed / RAMP_SECONDS);
    const r = 14 + Math.random() * 22;
    const x = Math.random() < AIMED_CHANCE ? player.x : Math.random() * W;
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: clamp(x, r, W - r),
      y: -r,
      r,
      vy: lerp(FALL_SPEED[0], FALL_SPEED[1], ramp) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const tri = [
      [player.x, player.y - SHIP_NOSE],
      [player.x + SHIP_HALF_WIDTH, player.y + SHIP_TAIL],
      [player.x - SHIP_HALF_WIDTH, player.y + SHIP_TAIL],
    ];
    // Slightly smaller than drawn, so grazes that look like misses are misses.
    const reach = rock.r * 0.88;
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = tri[i];
      const [bx, by] = tri[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + 40 * star.depth * dt) % H;
    }
    if (state !== 'playing') return;

    elapsed += dt;

    const left = held.has('arrowleft') || held.has('a');
    const right = held.has('arrowright') || held.has('d');
    player.x = clamp(
      player.x + (right - left) * SHIP_SPEED * dt,
      SHIP_HALF_WIDTH,
      W - SHIP_HALF_WIDTH,
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      const ramp = Math.min(1, elapsed / RAMP_SECONDS);
      spawnIn += lerp(SPAWN_GAP[0], SPAWN_GAP[1], ramp);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === 'playing') {
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-7, SHIP_TAIL);
      ctx.lineTo(0, SHIP_TAIL + 10 + Math.random() * 7);
      ctx.lineTo(7, SHIP_TAIL);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5d5d' : '#5ee7ff';
    ctx.beginPath();
    ctx.moveTo(0, -SHIP_NOSE);
    ctx.lineTo(SHIP_HALF_WIDTH, SHIP_TAIL);
    ctx.lineTo(0, SHIP_TAIL - 7);
    ctx.lineTo(-SHIP_HALF_WIDTH, SHIP_TAIL);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0b1026';
    ctx.beginPath();
    ctx.arc(0, -2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    for (const [x, y] of rock.shape) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = '#8d7f74';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#c9bbae';
    ctx.stroke();
    ctx.fillStyle = '#6b5f57';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0b1026';
    ctx.fillRect(0, 0, W, H);
    for (const star of stars) {
      ctx.fillStyle = `rgba(255, 255, 255, ${star.depth * 0.7})`;
      ctx.fillRect(star.x, star.y, 2, 2);
    }
    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 170, 76, '#ffffff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 245, 22, '#aab4d8');
      text('Move: \u2190 \u2192 or A D     Restart: R', W / 2, 310, 22, '#aab4d8');
      text('Press Enter or Space to start', W / 2, 380, 28, '#5ee7ff');
    } else if (state === 'playing') {
      text(`Points: ${points}`, 20, 30, 24, '#ffffff', 'left');
    } else {
      ctx.fillStyle = 'rgba(5, 8, 20, 0.65)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', W / 2, 180, 68, '#ff5d5d');
      text(`Points: ${points}`, W / 2, 270, 38, '#ffffff');
      text('Press R to play again', W / 2, 360, 28, '#5ee7ff');
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (['arrowleft', 'arrowright', ' ', 'enter'].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === 'r' || (state === 'title' && (key === 'enter' || key === ' '))) {
      startRound();
    }
  });
  window.addEventListener('keyup', (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => held.clear());

  window.getPlayer = () => ({ x: player.x, y: player.y });

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that returning to a hidden tab does not fast-forward the round.
    pending += clamp((now - last) / 1000, 0, 0.1);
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
