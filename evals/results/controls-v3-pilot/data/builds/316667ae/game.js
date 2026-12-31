(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 60;
  const TICKS_PER_POINT = 6;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  // Hull outline relative to the ship's centre; shared by drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_WIDTH, 18], [0, 10], [-SHIP_HALF_WIDTH, 18]];
  const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const player = { x: W / 2, y: H - 40 };
  const held = new Map();
  let state = 'title';
  let rocks = [];
  let ticks = 0;
  let points = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    const previousPoints = points;
    state = 'playing';
    player.x = W / 2;
    rocks = [];
    ticks = 0;
    points = 0;
    spawnIn = 0.4;
    telemetry('start');
    if (previousPoints !== 0) telemetry('points', { v: 0 });
  }

  const fallSpeed = (t) => Math.min(180 + 5 * t, 640);
  const spawnInterval = (t) => Math.max(0.17, 0.75 / (1 + t / 35));

  function spawnRock(t) {
    const r = 14 + Math.random() * 20;
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      // Centres reach the screen edges so that hugging a wall is not safe.
      x: Math.random() * W,
      y: -r,
      r,
      speed: fallSpeed(t) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - k * dx, py - ay - k * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[j];
      const [bx, by] = HULL[i];
      if (distanceToSegment(px, py, HULL[j], HULL[i]) < reach) return true;
      if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function direction() {
    let left = false;
    let right = false;
    for (const action of held.values()) {
      if (action === 'left') left = true;
      if (action === 'right') right = true;
    }
    return right - left;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== 'playing') return;

    ticks += 1;
    const t = ticks * STEP;

    player.x = Math.max(SHIP_HALF_WIDTH,
      Math.min(W - SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(t);
      spawnIn += spawnInterval(t) * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    // Collision uses the unrotated radius, so the spin is purely cosmetic.
    if (rocks.some(touchesShip)) {
      state = 'over';
      telemetry('hit');
      telemetry('game_over', { points });
      return;
    }

    const total = Math.floor(ticks / TICKS_PER_POINT);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }
  }

  function tracePath(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === 'playing') {
      ctx.fillStyle = '#ff9f43';
      tracePath([[-7, 13], [0, 24 + Math.random() * 9], [7, 13]]);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5468' : '#5ee7ff';
    tracePath(HULL);
    ctx.fill();
    ctx.fillStyle = '#0b2a3a';
    ctx.beginPath();
    ctx.arc(0, -2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePath(rock.shape);
    ctx.fillStyle = '#8a7b6c';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#c9b8a4';
    ctx.stroke();
    ctx.fillStyle = '#6b5e52';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.3, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, weight = 400) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = '#0a0d1f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#56618c';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    ctx.textBaseline = 'middle';
    if (state === 'playing') {
      ctx.textAlign = 'left';
      ctx.font = `600 24px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`Points: ${points}`, 18, 28);
      return;
    }

    ctx.textAlign = 'center';
    if (state === 'title') {
      text('ROCK DODGE', 170, 72, '#ffffff', 800);
      text('Dodge the falling rocks. Survive to score.', 240, 22, '#aab4d8');
      text('Move with \u2190 \u2192 or A D', 290, 22, '#aab4d8');
      text('Press Enter or Space to start', 370, 28, '#5ee7ff', 600);
      text('R restarts a round at any time', 412, 18, '#7b86ad');
    } else {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.7)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', 180, 64, '#ff5468', 800);
      text(`Points: ${points}`, 270, 40, '#ffffff', 600);
      text('Press R to play again', 370, 28, '#5ee7ff', 600);
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H) || 1;
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }

  function actionFor(event) {
    switch (event.key.length === 1 ? event.key.toLowerCase() : event.key) {
      case 'ArrowLeft':
      case 'a':
        return 'left';
      case 'ArrowRight':
      case 'd':
        return 'right';
      case 'Enter':
      case ' ':
        return 'confirm';
      case 'r':
        return 'restart';
      default:
        return null;
    }
  }

  window.addEventListener('keydown', (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionFor(event);
    if (!action) return;
    event.preventDefault();
    // Keyed by physical key so a Shift change mid-press cannot leave it stuck.
    held.set(event.code || event.key.toLowerCase(), action);
    if (event.repeat) return;
    if (action === 'confirm' && state === 'title') startRound();
    else if (action === 'restart' && state !== 'title') startRound();
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('resize', resize);

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max(now - last, 0) / 1000, 0.25);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
