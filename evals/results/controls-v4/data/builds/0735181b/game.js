(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const PLAYER_Y = 492;
  const PLAYER_SPEED = 430;
  const PLAYER_HALF_WIDTH = 20;
  const POINTS_PER_SECOND = 10;

  // Smaller than the drawn ship so that grazes feel fair.
  const HITBOX = [
    { dx: 0, dy: -9, r: 7 },
    { dx: -9, dy: 8, r: 8 },
    { dx: 9, dy: 8, r: 8 },
  ];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 10 + Math.random() * 35,
  }));

  const player = { x: W / 2, y: PLAYER_Y };
  const held = new Map();

  let state = 'title';
  let rocks = [];
  let elapsed = 0;
  let ticks = 0;
  let points = 0;
  let spawnTimer = 0;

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
    ticks = 0;
    spawnTimer = 0.6;
    player.x = W / 2;
    telemetry('start');
    setPoints(0);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? player.x : r + Math.random() * (W - 2 * r);
    const baseSpeed = Math.min(720, 180 + elapsed * 6);
    const sides = 8 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, () => 0.8 + Math.random() * 0.25),
    });
  }

  function collides(rock) {
    return HITBOX.some((c) => {
      const dx = rock.x - (player.x + c.dx);
      const dy = rock.y - (player.y + c.dy);
      const reach = rock.r * 0.9 + c.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function direction() {
    const actions = new Set(held.values());
    return (actions.has('right') ? 1 : 0) - (actions.has('left') ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== 'playing') return;

    ticks += 1;
    elapsed = ticks * STEP;

    player.x += direction() * PLAYER_SPEED * dt;
    player.x = Math.min(W - PLAYER_HALF_WIDTH, Math.max(PLAYER_HALF_WIDTH, player.x));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      const interval = Math.max(0.16, 0.85 / (1 + elapsed / 25));
      spawnTimer += interval * (0.8 + Math.random() * 0.4);
    }

    setPoints(Math.floor(ticks / (1 / STEP / POINTS_PER_SECOND)));

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (collides(rock)) {
        state = 'over';
        telemetry('hit');
        telemetry('game_over', { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (state === 'playing') {
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(6, 14);
      ctx.fill();
    }

    ctx.fillStyle = state === 'over' ? '#ff5d5d' : '#5ee7ff';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(20, 17);
    ctx.lineTo(0, 10);
    ctx.lineTo(-20, 17);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0b2a3a';
    ctx.beginPath();
    ctx.arc(0, -3, 4.5, 0, Math.PI * 2);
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
    ctx.fillStyle = '#8b7364';
    ctx.strokeStyle = '#d2bba8';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6b564a';
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#7f8db3';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === 'title') {
      text('ROCK DODGE', 170, 72, '#ffffff');
      text('Move with \u2190 \u2192 or A / D', 270, 24, '#b8c4e6');
      text('R restarts the round', 305, 24, '#b8c4e6');
      text('Press Enter or Space to start', 380, 28, '#5ee7ff');
    } else if (state === 'playing') {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`Points: ${points}`, 16, 14);
    } else {
      ctx.fillStyle = 'rgba(5, 7, 15, 0.7)';
      ctx.fillRect(0, 0, W, H);
      text('GAME OVER', 190, 64, '#ff5d5d');
      text(`Points: ${points}`, 270, 36, '#ffffff');
      text('Press R to play again', 355, 28, '#5ee7ff');
    }
  }

  function keyAction(event) {
    switch (event.key.length === 1 ? event.key.toLowerCase() : event.key) {
      case 'ArrowLeft':
      case 'a':
        return 'left';
      case 'ArrowRight':
      case 'd':
        return 'right';
      case 'Enter':
      case ' ':
        return 'start';
      case 'r':
        return 'restart';
      default:
        return null;
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = keyAction(event);
    if (!action) return;
    event.preventDefault();

    if (action === 'left' || action === 'right') {
      held.set(event.code || event.key.toLowerCase(), action);
    } else if (!event.repeat) {
      if (action === 'start' && state === 'title') startRound();
      else if (action === 'restart' && state !== 'title') startRound();
    }
  });

  window.addEventListener('keyup', (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });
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
