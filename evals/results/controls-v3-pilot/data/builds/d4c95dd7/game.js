(() => {
  'use strict';

  const W = 960;
  const H = 540;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;

  const MAX_SPEED = 360;
  const STEP_MS = 1000 / 120;
  const STEP = STEP_MS / 1000;
  const MAX_CATCH_UP_MS = 250;
  const POINTS_PER_SECOND = 10;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HIT_RADIUS = 15;

  const KEYS = {
    arrowleft: 'left', a: 'a', keya: 'a',
    arrowright: 'right', d: 'd', keyd: 'd',
    enter: 'enter', numpadenter: 'enter',
    ' ': 'space', space: 'space',
    r: 'r', keyr: 'r',
  };

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const ship = { x: W / 2, y: H - 48, vx: 0, decel: 0 };
  const queue = [];
  const pressed = new Set();
  const held = new Set();

  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;
  let direction = 0;
  let gameOverAt = 0;
  let simTime = performance.now();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function keyName(event) {
    return KEYS[String(event.key).toLowerCase()] || KEYS[String(event.code).toLowerCase()];
  }

  function enqueue(key, down) {
    const at = performance.now();
    queue.push({ key, down, pressedAt: at, applyAt: at + INPUT_DELAY_MS });
  }

  window.addEventListener('keydown', (event) => {
    const key = keyName(event);
    if (!key || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || pressed.has(key)) return;
    pressed.add(key);
    enqueue(key, true);
  });

  window.addEventListener('keyup', (event) => {
    const key = keyName(event);
    if (!key || !pressed.delete(key)) return;
    event.preventDefault();
    enqueue(key, false);
  });

  // Keyup never arrives for keys released while the window is unfocused.
  window.addEventListener('blur', () => {
    pressed.forEach((key) => enqueue(key, false));
    pressed.clear();
  });

  function applyInput({ key, down, pressedAt }) {
    if (down) held.add(key);
    else held.delete(key);

    const left = held.has('left') || held.has('a');
    const right = held.has('right') || held.has('d');
    const next = Number(right) - Number(left);
    if (next !== direction) {
      direction = next;
      if (direction === 0) ship.decel = Math.abs(ship.vx) / DECEL_TIME;
    }

    if (!down) return;
    if (key === 'r') {
      startRound();
    } else if (key === 'enter' || key === 'space') {
      // A press made while still flying must not skip the game-over screen.
      if (state === 'title' || (state === 'over' && pressedAt >= gameOverAt)) startRound();
    }
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    spawned = 0;
    ship.x = W / 2;
    ship.vx = 0;
    ship.decel = 0;
    telemetry('start');
  }

  function moveShip() {
    if (direction !== 0) {
      const accel = MAX_SPEED / ACCEL_TIME;
      ship.vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, ship.vx + direction * accel * STEP));
    } else if (ship.vx !== 0) {
      const drop = ship.decel * STEP;
      ship.vx = Math.abs(ship.vx) <= drop + 1e-6 ? 0 : ship.vx - Math.sign(ship.vx) * drop;
    }
    ship.x += ship.vx * STEP;
    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function spawnRock() {
    spawned += 1;
    const r = 14 + Math.random() * 18;
    // Every third rock is aimed at the ship so that sitting still is never safe.
    const x = spawned % 3 === 0
      ? ship.x + (Math.random() - 0.5) * 60
      : r + Math.random() * (W - 2 * r);
    const fallSpeed = Math.min(520, 150 + elapsed * 2.4) * (0.9 + Math.random() * 0.2);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      fallSpeed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: 10 }, () => 0.8 + Math.random() * 0.25),
    });
  }

  function update() {
    for (const star of stars) {
      star.y += star.speed * STEP;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== 'playing') return;

    moveShip();
    elapsed += STEP;

    const total = Math.floor(elapsed * POINTS_PER_SECOND + 1e-6);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }

    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.35, 1.1 - elapsed * 0.008) * (0.8 + Math.random() * 0.4);
    }

    for (const rock of rocks) {
      rock.y += rock.fallSpeed * STEP;
      rock.angle += rock.spin * STEP;
      if (Math.hypot(rock.x - ship.x, rock.y - ship.y) < rock.r * 0.88 + SHIP_HIT_RADIUS) {
        state = 'over';
        gameOverAt = performance.now();
        telemetry('hit');
        telemetry('game_over', { points });
        break;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate((ship.vx / MAX_SPEED) * 0.22);

    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.moveTo(-7, 14);
    ctx.lineTo(0, 24 + Math.random() * 8);
    ctx.lineTo(7, 14);
    ctx.fill();

    if (direction !== 0) {
      ctx.beginPath();
      ctx.moveTo(-direction * 14, 4);
      ctx.lineTo(-direction * (30 + Math.random() * 6), 9);
      ctx.lineTo(-direction * 14, 13);
      ctx.fill();
    }

    ctx.fillStyle = '#7fe3ff';
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0b2a45';
    ctx.beginPath();
    ctx.arc(0, -4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = '#8b7d72';
    ctx.strokeStyle = '#c9b9a8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6a5e55';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(value, W / 2, y);
  }

  function render() {
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#5a6788';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', 190, 72, '#ffffff');
      text('Move with \u2190 \u2192 or A / D', 270, 24, '#c8d4f0');
      text('Your ship is heavy: controls respond after a short delay, so plan ahead', 306, 18, '#8fa0c8');
      text('R restarts at any time', 338, 18, '#8fa0c8');
      text('Press Enter or Space to start', 400, 28, '#7fe3ff');
      return;
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Points ${points}`, 18, 34);

    if (state === 'over') {
      ctx.fillStyle = 'rgba(5, 7, 15, 0.7)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', 210, 64, '#ff7a6b');
      text(`Points: ${points}`, 285, 36, '#ffffff');
      text('Press Enter, Space or R to play again', 360, 24, '#7fe3ff');
    }
  }

  function frame() {
    const now = performance.now();
    simTime = Math.max(simTime, now - MAX_CATCH_UP_MS);
    while (simTime + STEP_MS <= now) {
      simTime += STEP_MS;
      while (queue.length && queue[0].applyAt <= simTime) applyInput(queue.shift());
      update();
    }
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
