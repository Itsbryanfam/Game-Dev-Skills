(() => {
  'use strict';

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 22;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const ship = { x: WIDTH / 2, y: HEIGHT - 44 };
  let state = 'title';
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let spawnCount = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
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
    spawnCount = 0;
    ship.x = WIDTH / 2;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    spawnCount += 1;
    // Every third rock targets the ship so that sitting still is never safe.
    const aimed = spawnCount % 3 === 0;
    const x = aimed ? ship.x : Math.random() * WIDTH;
    const speed = Math.min(600, 190 + elapsed * 4.5) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, () => 0.85 + Math.random() * 0.2),
    });
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const top = ship.y - SHIP_HALF_H;
    const bottom = ship.y + SHIP_HALF_H;
    const left = ship.x - SHIP_HALF_W;
    const right = ship.x + SHIP_HALF_W;
    const radius = rock.r * 0.92;
    const inside =
      rock.y >= top && rock.y <= bottom &&
      Math.abs(rock.x - ship.x) <= SHIP_HALF_W * (rock.y - top) / (bottom - top);
    return inside ||
      segmentDistance(rock.x, rock.y, ship.x, top, left, bottom) < radius ||
      segmentDistance(rock.x, rock.y, ship.x, top, right, bottom) < radius ||
      segmentDistance(rock.x, rock.y, left, bottom, right, bottom) < radius;
  }

  const held = new Map();

  function keyName(event) {
    const key = event.key.toLowerCase();
    // Non-Latin layouts report other letters, so fall back to the physical key.
    if (key.length === 1 && key.charCodeAt(0) > 127 && /^Key[ADR]$/.test(event.code)) {
      return event.code.slice(3).toLowerCase();
    }
    return key;
  }

  function direction() {
    let left = false;
    let right = false;
    for (const name of held.values()) {
      if (name === 'arrowleft' || name === 'a') left = true;
      if (name === 'arrowright' || name === 'd') right = true;
    }
    return Number(right) - Number(left);
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (['arrowleft', 'arrowright', 'a', 'd', 'r', 'enter', ' '].includes(name)) {
      event.preventDefault();
    }
    held.set(event.code || name, name);
    if (event.repeat) return;
    if (name === 'r' || (state === 'title' && (name === 'enter' || name === ' '))) {
      startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code || keyName(event));
  });

  window.addEventListener('blur', () => held.clear());

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== 'playing') return;

    elapsed += dt;
    const moved = ship.x + direction() * SHIP_SPEED * dt;
    ship.x = Math.min(WIDTH - SHIP_HALF_W, Math.max(SHIP_HALF_W, moved));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.008);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(hitsShip)) endRound();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === 'playing') {
      ctx.fillStyle = '#ff9f43';
      ctx.beginPath();
      ctx.moveTo(-8, SHIP_HALF_H - 4);
      ctx.lineTo(0, SHIP_HALF_H + 10 + Math.random() * 7);
      ctx.lineTo(8, SHIP_HALF_H - 4);
      ctx.fill();
    }
    ctx.fillStyle = state === 'over' ? '#ff5d5d' : '#58e1ff';
    ctx.beginPath();
    ctx.moveTo(0, -SHIP_HALF_H);
    ctx.lineTo(SHIP_HALF_W, SHIP_HALF_H);
    ctx.lineTo(0, SHIP_HALF_H - 8);
    ctx.lineTo(-SHIP_HALF_W, SHIP_HALF_H);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#05070f';
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fillStyle = '#8d7b6c';
    ctx.strokeStyle = '#c9b8a6';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6d5e52';
    ctx.beginPath();
    ctx.arc(-rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = WIDTH / 2, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#6f7da8';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', 170, 76, '#ffffff');
      text('Steer with ← → or A / D. Don\u2019t get hit.', 258, 24, '#b8c4e8');
      text('Press Enter or Space to start', 330, 28, '#58e1ff');
      text('R restarts at any time', 376, 18, '#8290ba');
      return;
    }

    if (state === 'playing') {
      text(`Points: ${points}`, 30, 24, '#ffffff', 20, 'left');
      return;
    }

    ctx.fillStyle = 'rgba(5, 7, 15, 0.72)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text('GAME OVER', 180, 68, '#ff5d5d');
    text(`Points: ${points}`, 268, 40, '#ffffff');
    text('Press R to play again', 390, 28, '#58e1ff');
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(WIDTH * ratio);
    canvas.height = Math.round(HEIGHT * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  window.addEventListener('resize', resize);
  resize();

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Cap the gap so a backgrounded tab does not jump the round forward.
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
