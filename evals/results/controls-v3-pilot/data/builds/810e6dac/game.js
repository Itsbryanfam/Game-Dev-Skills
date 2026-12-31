(() => {
  'use strict';

  const WIDTH = 960;
  const HEIGHT = 540;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;
  const MAX_SPEED = 480;

  const STEP_MS = 1000 / 120;
  const MAX_CATCH_UP_MS = 250;

  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = HEIGHT - 44;
  const POINTS_PER_SECOND = 10;

  const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
  const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
  const START_KEYS = ['Enter', 'NumpadEnter', 'Space'];
  const RESTART_KEY = 'KeyR';
  const GAME_KEYS = new Set([...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, RESTART_KEY]);

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const ship = { x: WIDTH / 2, y: SHIP_Y, vx: 0 };
  const held = new Set();
  const inputQueue = [];
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
    speed: 12 + Math.random() * 40,
  }));

  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let coastRate = 0;
  let simTime = performance.now();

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
    spawnIn = 0.8;
    ship.x = WIDTH / 2;
    ship.vx = 0;
    coastRate = 0;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    best = Math.max(best, points);
    telemetry('hit');
    telemetry('game_over', { points });
  }

  // Browser key events only enter the queue; nothing reacts until they come due.
  function queueKey(event, down) {
    if (!GAME_KEYS.has(event.code)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (down) return;
    } else {
      event.preventDefault();
    }
    if (down && event.repeat) return;
    inputQueue.push({ code: event.code, down, due: performance.now() + INPUT_DELAY_MS });
  }

  function applyKey({ code, down }) {
    if (!down) {
      held.delete(code);
      return;
    }
    held.add(code);
    if (code === RESTART_KEY) startRound();
    else if (START_KEYS.includes(code) && state !== 'playing') startRound();
  }

  function moveShip(dt) {
    const right = RIGHT_KEYS.some((k) => held.has(k));
    const left = LEFT_KEYS.some((k) => held.has(k));
    const target = (right - left) * MAX_SPEED;
    let rate;
    if (target === 0) {
      // A release takes the full DECEL_TIME to stop, whatever the speed was.
      coastRate ||= Math.abs(ship.vx) / DECEL_TIME;
      rate = coastRate;
    } else {
      coastRate = 0;
      rate = MAX_SPEED / (ship.vx * target >= 0 ? ACCEL_TIME : DECEL_TIME);
    }
    const before = ship.vx;

    if (ship.vx < target) ship.vx = Math.min(target, ship.vx + rate * dt);
    else if (ship.vx > target) ship.vx = Math.max(target, ship.vx - rate * dt);

    ship.x += ((before + ship.vx) / 2) * dt;

    const clamped = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 18;
    const aimed = Math.random() < 0.25;
    const x = aimed
      ? ship.x + (Math.random() - 0.5) * 80
      : Math.random() * WIDTH;
    const baseSpeed = 140 + Math.min(elapsed * 3.2, 300);
    const corners = 9;

    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.82 + Math.random() * 0.22);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function touchesShip(rock) {
    const hits = (dx, dy, r) =>
      Math.hypot(rock.x - (ship.x + dx), rock.y - (ship.y + dy)) < r + rock.radius * 0.88;
    return hits(0, 6, 14) || hits(0, -10, 7) || hits(-13, 11, 7) || hits(13, 11, 7);
  }

  function step(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > HEIGHT) {
        star.y -= HEIGHT;
        star.x = Math.random() * WIDTH;
      }
    }

    if (state !== 'playing') return;

    elapsed += dt;
    moveShip(dt);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.28, 1.0 - elapsed * 0.009);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    if (rocks.some(touchesShip)) endRound();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    const thrust = Math.abs(ship.vx) / MAX_SPEED;
    if (thrust > 0.02) {
      const side = -Math.sign(ship.vx);
      ctx.fillStyle = '#ff9d3c';
      ctx.beginPath();
      ctx.moveTo(side * 14, 4);
      ctx.lineTo(side * (18 + 24 * thrust + Math.random() * 4), 10);
      ctx.lineTo(side * 16, 15);
      ctx.fill();
    }

    ctx.fillStyle = state === 'over' ? '#ff5a5a' : '#6fe7ff';
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(SHIP_HALF_WIDTH, 18);
    ctx.lineTo(0, 10);
    ctx.lineTo(-SHIP_HALF_WIDTH, 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0b2a3a';
    ctx.beginPath();
    ctx.arc(0, -1, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fillStyle = '#8a7768';
    ctx.strokeStyle = '#c9b5a3';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = '#f2f5ff', x = WIDTH / 2, align = 'center') {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = '#59618a';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', 150, 72, '#6fe7ff');
      text('Steer with \u2190 \u2192 or A D', 250, 24);
      text('Your ship is heavy: it answers late and drifts. Plan ahead.', 292, 18, '#aab3d6');
      text('Press Enter or Space to start', 370, 26, '#ffd36b');
      text('R restarts at any time', 410, 16, '#aab3d6');
      return;
    }

    text(`Points ${points}`, 28, 22, '#f2f5ff', 18, 'left');

    if (state === 'over') {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.72)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text('GAME OVER', 170, 64, '#ff5a5a');
      text(`Points: ${points}`, 260, 36);
      text(`Best: ${best}`, 306, 20, '#aab3d6');
      text('Press R, Enter or Space to play again', 390, 24, '#ffd36b');
    }
  }

  function frame() {
    const now = performance.now();
    if (now - simTime > MAX_CATCH_UP_MS) simTime = now - MAX_CATCH_UP_MS;

    while (simTime + STEP_MS <= now) {
      simTime += STEP_MS;
      while (inputQueue.length && inputQueue[0].due <= simTime) applyKey(inputQueue.shift());
      step(STEP_MS / 1000);
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener('keydown', (event) => queueKey(event, true));
  window.addEventListener('keyup', (event) => queueKey(event, false));
  // Key releases are not delivered to an unfocused window.
  window.addEventListener('blur', () => {
    const due = performance.now() + INPUT_DELAY_MS;
    for (const code of GAME_KEYS) inputQueue.push({ code, down: false, due });
  });

  requestAnimationFrame(frame);
})();
