(() => {
  'use strict';

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const POINTS_PER_SECOND = 10;
  // Circles [dx, dy, radius] approximating the ship's outline.
  const HITBOX = [[0, -13, 5], [0, 2, 10], [-12, 11, 6], [12, 11, 6]];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const player = { x: WIDTH / 2, y: HEIGHT - 40 };
  const held = new Map();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = 'title';
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;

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
    spawnIn = 0.6;
    player.x = WIDTH / 2;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x + (Math.random() - 0.5) * 40 : Math.random() * WIDTH;
    const baseSpeed = Math.min(600, 180 + elapsed * 6);
    const corners = 9;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r * 1.1,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.23);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function hitsShip(rock) {
    return HITBOX.some(([dx, dy, radius]) =>
      Math.hypot(rock.x - player.x - dx, rock.y - player.y - dy) < radius + rock.r * 0.9);
  }

  function direction() {
    const dirs = new Set(held.values());
    return (dirs.has(1) ? 1 : 0) - (dirs.has(-1) ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    player.x = Math.min(WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.22, 0.85 - elapsed * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);

    // The epsilon stops floating-point drift from delaying a point by one step.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));

    if (rocks.some(hitsShip)) endRound();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === 'playing') {
      ctx.fillStyle = '#ff9d3c';
      ctx.beginPath();
      ctx.moveTo(-6, 11);
      ctx.lineTo(0, 22 + Math.random() * 8);
      ctx.lineTo(6, 11);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5b5b' : '#5ce1e6';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 17);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_WIDTH, 17);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#05060f';
    ctx.beginPath();
    ctx.arc(0, -3, 4, 0, Math.PI * 2);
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
    ctx.fillStyle = '#8a7b6d';
    ctx.strokeStyle = '#d3c3ae';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6d6055';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = WIDTH / 2, align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#8890b5';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', 180, 72, '#5ce1e6');
      text('Dodge the falling rocks. Survive to score.', 260, 22, '#d5d9ee');
      text('Move: Left / Right or A / D     Restart: R', 300, 18, '#8890b5');
      text('Press Enter or Space to start', 380, 26, '#ffd166');
    } else if (state === 'playing') {
      text(`Points: ${points}`, 28, 24, '#ffffff', 18, 'left');
    } else {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.72)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text('GAME OVER', 180, 64, '#ff5b5b');
      text(`Points: ${points}`, 270, 36, '#ffffff');
      text('Press R to play again', 360, 26, '#ffd166');
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT) || 1;
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
    draw();
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const id = event.code || key;

    if (key === 'arrowleft' || key === 'a' || event.code === 'KeyA') {
      held.set(id, -1);
    } else if (key === 'arrowright' || key === 'd' || event.code === 'KeyD') {
      held.set(id, 1);
    } else if (key === 'r' || event.code === 'KeyR') {
      if (!event.repeat) startRound();
    } else if (key === 'enter' || key === ' ') {
      if (!event.repeat && state === 'title') startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('resize', resize);

  let last = null;
  let pending = 0;

  // Fixed steps keep the game identical at any display refresh rate.
  function frame(now) {
    if (last !== null) pending += Math.min(0.25, (now - last) / 1000);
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
