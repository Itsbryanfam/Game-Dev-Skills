'use strict';

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;

  const STEP = 1 / 120;
  const MAX_FRAME_TIME = 0.1;
  const STEPS_PER_POINT = 12;

  const SHIP_SPEED = 460;
  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 20;
  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_HULL = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 16 },
    { x: 0, y: 8 },
    { x: -SHIP_HALF_WIDTH, y: 16 },
  ];

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  const ROCK_HIT_SCALE = 0.92;
  const FIRST_ROCK_DELAY = 0.5;

  const rockSpeedAt = (time) => Math.min(520, 160 + 5 * time);
  const rockIntervalAt = (time) => Math.max(0.2, 0.9 - 0.011 * time);

  const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
  const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
  const START_KEYS = ['Enter', 'NumpadEnter', 'Space'];
  const RESTART_KEY = 'KeyR';

  const canvas = document.getElementById('screen');
  const context = canvas.getContext('2d');
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = WIDTH * pixelRatio;
  canvas.height = HEIGHT * pixelRatio;
  context.scale(pixelRatio, pixelRatio);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const heldKeys = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let screen = 'title';
  let points = 0;
  let steps = 0;
  let nextRockIn = FIRST_ROCK_DELAY;
  let accumulator = 0;
  let previousFrame = null;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function logEvent(name, fields = {}) {
    console.log('TELEMETRY ' + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent('points', { v: points });
  }

  function startRound() {
    screen = 'playing';
    player.x = WIDTH / 2;
    rocks = [];
    steps = 0;
    nextRockIn = FIRST_ROCK_DELAY;
    accumulator = 0;
    logEvent('start');
    setPoints(0);
  }

  function endRound() {
    screen = 'gameOver';
    logEvent('hit');
    logEvent('game_over', { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function createRock(time) {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const corners = 11;
    return {
      // Spawning partly off-screen keeps the edges as dangerous as the middle.
      x: randomBetween(-radius, WIDTH + radius),
      y: -radius,
      radius,
      speed: rockSpeedAt(time) * randomBetween(0.85, 1.15),
      angle: 0,
      spin: randomBetween(-1.8, 1.8),
      outline: Array.from({ length: corners }, (_, i) => {
        const direction = (i / corners) * Math.PI * 2;
        const length = radius * randomBetween(0.84, 1.04);
        return { x: Math.cos(direction) * length, y: Math.sin(direction) * length };
      }),
    };
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function isInsidePolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function rockHitsShip(rock) {
    const center = { x: rock.x - player.x, y: rock.y - player.y };
    const reach = rock.radius * ROCK_HIT_SCALE;
    return isInsidePolygon(center, SHIP_HULL) ||
      SHIP_HULL.some((a, i) =>
        distanceToSegment(center, a, SHIP_HULL[(i + 1) % SHIP_HULL.length]) <= reach);
  }

  function isHeld(codes) {
    return codes.some((code) => heldKeys.has(code));
  }

  function update() {
    steps += 1;
    const time = steps * STEP;

    const direction = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    player.x = Math.max(SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, player.x + direction * SHIP_SPEED * STEP));

    nextRockIn -= STEP;
    if (nextRockIn <= 0) {
      rocks.push(createRock(time));
      nextRockIn += rockIntervalAt(time) * randomBetween(0.7, 1.3);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(rockHitsShip)) {
      endRound();
      return;
    }

    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function tracePolygon(vertices) {
    context.beginPath();
    for (const vertex of vertices) context.lineTo(vertex.x, vertex.y);
    context.closePath();
  }

  function drawShip() {
    context.save();
    context.translate(player.x, player.y);
    if (screen === 'playing') {
      context.fillStyle = '#ffb347';
      tracePolygon([{ x: -7, y: 12 }, { x: 0, y: 22 + Math.random() * 10 }, { x: 7, y: 12 }]);
      context.fill();
    }
    context.fillStyle = screen === 'gameOver' ? '#ff5d5d' : '#6fe3ff';
    tracePolygon(SHIP_HULL);
    context.fill();
    context.restore();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    tracePolygon(rock.outline);
    context.fillStyle = '#8d7b6c';
    context.fill();
    context.strokeStyle = '#c9b7a5';
    context.lineWidth = 2;
    context.stroke();
    context.restore();
  }

  function drawText(text, x, y, size, color = '#f4f6ff', align = 'center') {
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = 'middle';
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function draw() {
    context.fillStyle = '#05060f';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = '#5a6290';
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (screen === 'title') {
      drawText('ROCK DODGE', WIDTH / 2, 170, 72, '#6fe3ff');
      drawText('Dodge the falling rocks for as long as you can', WIDTH / 2, 250, 24);
      drawText('Move: Left / Right or A / D     Restart: R', WIDTH / 2, 300, 20, '#aab2d5');
      drawText('Press Enter or Space to start', WIDTH / 2, 380, 28, '#ffd166');
      return;
    }

    if (screen === 'playing') {
      drawText(`Points: ${points}`, 20, 28, 24, '#f4f6ff', 'left');
      return;
    }

    context.fillStyle = 'rgba(5, 6, 15, 0.72)';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawText('GAME OVER', WIDTH / 2, 190, 64, '#ff5d5d');
    drawText(`Points: ${points}`, WIDTH / 2, 275, 36);
    drawText('Press R to play again', WIDTH / 2, 360, 28, '#ffd166');
  }

  function frame(now) {
    const elapsed = previousFrame === null ? 0 : (now - previousFrame) / 1000;
    previousFrame = now;

    if (screen === 'playing') {
      accumulator += Math.min(elapsed, MAX_FRAME_TIME);
      while (accumulator >= STEP && screen === 'playing') {
        accumulator -= STEP;
        update();
      }
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    const isMove = LEFT_KEYS.includes(code) || RIGHT_KEYS.includes(code);
    const isStart = START_KEYS.includes(code);
    if (!isMove && !isStart && code !== RESTART_KEY) return;
    event.preventDefault();

    if (isMove) {
      heldKeys.add(code);
    } else if (!event.repeat && (code === RESTART_KEY || screen === 'title')) {
      startRound();
    }
  });

  window.addEventListener('keyup', (event) => heldKeys.delete(event.code));
  window.addEventListener('blur', () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
