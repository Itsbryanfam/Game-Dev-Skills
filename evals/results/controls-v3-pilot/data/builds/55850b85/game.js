(() => {
  'use strict';

  const WIDTH = 960;
  const HEIGHT = 540;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME_S = 1.5;
  const DECEL_TIME_S = 1.5;
  const MAX_SPEED = 420;

  const STEP_MS = 1000 / 120;
  const STEP_S = STEP_MS / 1000;
  const MAX_CATCH_UP_MS = 250;

  const SHIP_Y = 490;
  const SHIP_HALF_WIDTH = 22;
  // Circles approximating the hull, as offsets from the ship's position.
  const HULL = [
    { dx: 0, dy: -13, r: 7 },
    { dx: 0, dy: 1, r: 11 },
    { dx: -13, dy: 9, r: 8 },
    { dx: 13, dy: 9, r: 8 },
  ];
  const POINTS_PER_SECOND = 10;

  const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
  const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
  const START_KEYS = ['Enter', 'NumpadEnter', 'Space'];
  const GAME_KEYS = [...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, 'KeyR'];

  const ctx = document.getElementById('game').getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 50,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const inputQueue = [];
  const physicallyDown = new Set();
  const held = new Set();

  let state = 'title';
  let shipX = WIDTH / 2;
  let velocity = 0;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let simTime = performance.now();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  function queueInput(code, down) {
    inputQueue.push({ code, down, due: performance.now() + INPUT_DELAY_MS });
  }

  window.addEventListener('keydown', (event) => {
    if (!GAME_KEYS.includes(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || physicallyDown.has(event.code)) return;
    physicallyDown.add(event.code);
    queueInput(event.code, true);
  });

  window.addEventListener('keyup', (event) => {
    if (!physicallyDown.delete(event.code)) return;
    event.preventDefault();
    queueInput(event.code, false);
  });

  // Keyup is never delivered for keys let go while the window is unfocused.
  window.addEventListener('blur', () => {
    for (const code of physicallyDown) queueInput(code, false);
    physicallyDown.clear();
  });

  function applyInput({ code, down }) {
    if (!down) {
      held.delete(code);
      return;
    }
    held.add(code);
    if (code === 'KeyR' && state !== 'title') startRound();
    else if (START_KEYS.includes(code) && state === 'title') startRound();
  }

  function startRound() {
    state = 'playing';
    shipX = WIDTH / 2;
    velocity = 0;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    telemetry('start');
    telemetry('points', { v: points });
  }

  function endRound() {
    state = 'over';
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function moveShip() {
    const direction = (RIGHT_KEYS.some((k) => held.has(k)) ? 1 : 0)
      - (LEFT_KEYS.some((k) => held.has(k)) ? 1 : 0);
    const target = direction * MAX_SPEED;
    const speedingUp = direction !== 0 && velocity * direction >= 0;
    const rate = MAX_SPEED / (speedingUp ? ACCEL_TIME_S : DECEL_TIME_S);
    const previous = velocity;

    if (velocity < target) velocity = Math.min(target, velocity + rate * STEP_S);
    else if (velocity > target) velocity = Math.max(target, velocity - rate * STEP_S);

    shipX += ((previous + velocity) / 2) * STEP_S;

    const min = SHIP_HALF_WIDTH;
    const max = WIDTH - SHIP_HALF_WIDTH;
    if (shipX <= min || shipX >= max) {
      shipX = Math.min(max, Math.max(min, shipX));
      velocity = 0;
    }
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25
      ? shipX
      : radius + Math.random() * (WIDTH - 2 * radius);
    const speed = Math.min(520, 150 + elapsed * 5) * (0.85 + Math.random() * 0.3);
    const corners = 9;
    const shape = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = radius * (0.82 + Math.random() * 0.26);
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed,
      shape,
      angle: 0,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function touchesShip(rock) {
    return HULL.some(({ dx, dy, r }) =>
      Math.hypot(rock.x - (shipX + dx), rock.y - (SHIP_Y + dy)) < rock.radius * 0.92 + r);
  }

  function step() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP_S) % HEIGHT;
    }
    if (state !== 'playing') return;

    elapsed += STEP_S;
    moveShip();

    spawnIn -= STEP_S;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.22, 0.9 - elapsed * 0.011);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP_S;
      rock.angle += rock.spin * STEP_S;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    const earned = Math.floor(elapsed * POINTS_PER_SECOND);
    if (earned !== points) {
      points = earned;
      telemetry('points', { v: points });
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    ctx.rotate((velocity / MAX_SPEED) * 0.18);

    if (state === 'playing') {
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 10);
      ctx.lineTo(7, 14);
      ctx.fill();
    }

    ctx.fillStyle = state === 'over' ? '#ff5964' : '#6fe7ff';
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#05060f';
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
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
    ctx.fillStyle = '#8a7f78';
    ctx.strokeStyle = '#c9bcae';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = '#f4f7ff', x = WIDTH / 2, align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = '#7d86b0';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === 'title') {
      text('ROCK DODGE', 160, 72, '#6fe7ff');
      text('Dodge the falling rocks. Survive to score.', 240, 24);
      text('Move: Left / Right or A / D', 300, 22, '#aab3d6');
      text('Restart: R', 332, 22, '#aab3d6');
      text('The ship is heavy: steer early', 364, 22, '#aab3d6');
      text('Press Enter or Space to start', 422, 28, '#ffd166');
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    text(`Points: ${points}`, 30, 26, '#f4f7ff', 20, 'left');

    if (state === 'over') {
      ctx.fillStyle = 'rgba(5, 6, 15, 0.72)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text('GAME OVER', 190, 64, '#ff5964');
      text(`Points: ${points}`, 270, 36);
      text('Press R to play again', 350, 28, '#ffd166');
    }
  }

  function frame() {
    const now = performance.now();
    simTime = Math.max(simTime, now - MAX_CATCH_UP_MS);
    while (simTime + STEP_MS <= now) {
      simTime += STEP_MS;
      while (inputQueue.length && inputQueue[0].due <= simTime) applyInput(inputQueue.shift());
      step();
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
