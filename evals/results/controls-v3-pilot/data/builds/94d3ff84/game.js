(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 46;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  // Stops a player who is still pressing Space at the moment of impact from
  // skipping past the score.
  const REPLAY_DELAY = 0.6;

  // Two circles follow the ship's outline closely enough that near misses look fair.
  const SHIP_HITBOX = [
    { dy: -10, r: 7 },
    { dy: 7, r: 13 },
  ];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    depth: 0.25 + Math.random() * 0.75,
  }));

  let state = 'title';
  let rocks = [];
  let points = 0;
  let best = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let overFor = 0;

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry('points', { v });
  }

  function startRound() {
    state = 'playing';
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    ship.x = W / 2;
    telemetry('start');
    setPoints(0);
  }

  function endRound() {
    state = 'over';
    overFor = 0;
    best = Math.max(best, points);
    telemetry('hit');
    telemetry('game_over', { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks target the ship so that standing still is never safe. The rest
    // cover the full width, edges included, so the corners are no refuge.
    const x = Math.random() < 0.2
      ? ship.x + (Math.random() - 0.5) * 60
      : Math.random() * W;
    const sides = 9;
    rocks.push({
      x: Math.min(W, Math.max(0, x)),
      y: -r,
      r,
      speedScale: 0.85 + Math.random() * 0.3,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  const fallSpeed = (t) => Math.min(560, 170 + t * 5);
  const spawnInterval = (t) => Math.max(0.17, 0.75 / (1 + t / 28));

  function touchesShip(rock) {
    return SHIP_HITBOX.some(({ dy, r }) => {
      const reach = r + rock.r * 0.88;
      const dx = rock.x - ship.x;
      const ddy = rock.y - (ship.y + dy);
      return dx * dx + ddy * ddy < reach * reach;
    });
  }

  function update(dt) {
    const drift = state === 'playing' ? 1 + Math.min(elapsed / 30, 2) : 1;
    for (const star of stars) {
      star.y += star.depth * 40 * drift * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }

    if (state === 'over') overFor += dt;
    if (state !== 'playing') return;

    elapsed += dt;

    const right = held.has('arrowright') || held.has('d');
    const left = held.has('arrowleft') || held.has('a');
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, ship.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed) * (0.7 + Math.random() * 0.6);
    }

    for (const rock of rocks) {
      rock.y += fallSpeed(elapsed) * rock.speedScale * dt;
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
    ctx.translate(ship.x, ship.y);

    if (state === 'playing') {
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 10);
      ctx.lineTo(7, 14);
      ctx.fill();
    }

    ctx.fillStyle = '#4fd8ff';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(9, -2);
    ctx.lineTo(SHIP_HALF_WIDTH, 17);
    ctx.lineTo(0, 11);
    ctx.lineTo(-SHIP_HALF_WIDTH, 17);
    ctx.lineTo(-9, -2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#e8fbff';
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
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
    ctx.fillStyle = '#8a7566';
    ctx.strokeStyle = '#d2bba5';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6b594d';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.3, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color = '#f2f4ff', align = 'center') {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#cdd6ff';
    for (const star of stars) {
      ctx.globalAlpha = star.depth * 0.7;
      ctx.fillRect(star.x, star.y, 2, 2);
    }
    ctx.globalAlpha = 1;

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 160, 76, '#4fd8ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 235, 24);
      text('Move: ← → or A D      Restart: R', W / 2, 285, 20, '#9aa3c7');
      text('Press Enter or Space to start', W / 2, 365, 28, '#ffd166');
      return;
    }

    if (state === 'playing') {
      text(`Points: ${points}`, 20, 30, 26, '#f2f4ff', 'left');
      return;
    }

    ctx.fillStyle = 'rgba(5, 6, 15, 0.72)';
    ctx.fillRect(0, 0, W, H);
    text('GAME OVER', W / 2, 165, 68, '#ff6b6b');
    text(`Points: ${points}`, W / 2, 255, 40);
    text(`Best: ${best}`, W / 2, 305, 22, '#9aa3c7');
    text('Press R, Enter or Space to play again', W / 2, 385, 26, '#ffd166');
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();

    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(key)) {
      event.preventDefault();
    }
    held.add(key);
    if (event.repeat) return;

    if (key === 'r') {
      startRound();
    } else if (key === 'enter' || key === ' ') {
      if (state === 'title' || (state === 'over' && overFor >= REPLAY_DELAY)) {
        startRound();
      }
    }
  });

  window.addEventListener('keyup', (event) => held.delete(event.key.toLowerCase()));
  // Key releases are not delivered while the window is unfocused.
  window.addEventListener('blur', () => held.clear());

  function resize() {
    const scale = window.devicePixelRatio || 1;
    canvas.width = W * scale;
    canvas.height = H * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a background tab does not fast-forward the round.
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
