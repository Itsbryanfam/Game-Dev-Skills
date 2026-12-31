(() => {
  'use strict';

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 494;
  const SHIP_SPEED = 430;
  // Outline relative to the ship's centre; used for both drawing and collision.
  const HULL = [[0, -24], [9, -6], [22, 12], [21, 18], [7, 13], [-7, 13], [-21, 18], [-22, 12], [-9, -6]];
  const MOMENT = 1.6;

  const ctx = document.getElementById('screen').getContext('2d');
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.8 + 0.4,
  }));

  let state = 'title';
  let shipX = W / 2;
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let hit = null;
  let sinceHit = 0;
  let clock = 0;
  const held = new Set();

  function telemetry(e, fields) {
    console.log('TELEMETRY ' + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function startRound() {
    state = 'playing';
    shipX = W / 2;
    rocks = [];
    points = 0;
    elapsed = 0;
    spawnIn = 0.6;
    hit = null;
    sinceHit = 0;
    telemetry('start');
  }

  function spawnRock() {
    const r = 16 + Math.random() * 20;
    // Some rocks are aimed at the ship so that standing still is never safe.
    const aim = Math.random() < 0.25 ? shipX : r + Math.random() * (W - 2 * r);
    const speed = Math.min(170 + elapsed * 6, 540) * (0.9 + Math.random() * 0.2);
    rocks.push({
      x: Math.max(r, Math.min(W - r, aim)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: 11 }, () => 0.86 + Math.random() * 0.18),
    });
  }

  // Returns the point of the hull touching the rock, or null if they are apart.
  function contact(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    let inside = false;
    let best = Infinity;
    let bx = 0;
    let by = 0;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[j];
      const [cx, cy] = HULL[i];
      const dx = cx - ax;
      const dy = cy - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
      const qx = ax + dx * t;
      const qy = ay + dy * t;
      const d = Math.hypot(px - qx, py - qy);
      if (d < best) { best = d; bx = qx; by = qy; }
      if ((cy > py) !== (ay > py) && px < (dx * (py - ay)) / dy + ax) inside = !inside;
    }
    return inside || best <= rock.r * 0.93 ? { x: shipX + bx, y: SHIP_Y + by } : null;
  }

  function update(dt) {
    clock += dt;
    if (state === 'dying') {
      sinceHit += dt;
      if (sinceHit >= MOMENT) state = 'over';
      return;
    }
    if (state === 'over') return;

    for (const star of stars) star.y = (star.y + star.s * 14 * dt) % H;
    if (state !== 'playing') return;

    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    shipX = Math.max(22, Math.min(W - 22, shipX + (right - left) * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.24, 0.85 - elapsed * 0.011);
    }

    const total = Math.floor(elapsed * 10);
    if (total !== points) {
      points = total;
      telemetry('points', { v: points });
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const point = contact(rock);
      if (point) {
        hit = { rock, ...point };
        state = 'dying';
        telemetry('hit');
        telemetry('game_over', { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function drawRock(rock, fill, stroke, width) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawShip(x, y, damaged) {
    ctx.save();
    ctx.translate(x, y);
    if (!damaged) {
      ctx.fillStyle = '#ffb14a';
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 24 + Math.sin(clock * 40) * 4);
      ctx.lineTo(6, 13);
      ctx.fill();
    }
    ctx.beginPath();
    for (const [px, py] of HULL) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fillStyle = damaged && (state === 'over' || Math.floor(sinceHit * 8) % 2 === 0) ? '#ff4d5e' : '#6fe7ff';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = damaged ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = '#10305a';
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawHit() {
    const { rock, x, y } = hit;
    drawRock(rock, '#c2453d', '#ffe66d', 4);
    drawShip(shipX, SHIP_Y, true);

    const grow = Math.min(1, sinceHit / 0.25);
    ctx.strokeStyle = '#ffe66d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 62 + (1 - grow) * 60, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 68, y + Math.sin(a) * 68);
      ctx.lineTo(x + Math.cos(a) * (68 + 18 * grow), y + Math.sin(a) * (68 + 18 * grow));
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();

    const labelX = Math.max(50, Math.min(W - 50, x));
    text('HIT!', labelX, Math.min(y, rock.y) - 100, 36, '#ffe66d');
  }

  function text(value, x, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = '#0b0e1f';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#7d86b5';
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === 'title') {
      text('ROCK DODGE', W / 2, 160, 72, '#6fe7ff');
      text('Dodge the falling rocks. Survive to score.', W / 2, 240, 22, '#e8ebff');
      text('Move: Left / Right or A / D    Restart: R', W / 2, 284, 20, '#aab2dd');
      text('Press Enter or Space to start', W / 2, 364, 28, '#ffe66d');
      drawShip(shipX, SHIP_Y, false);
      return;
    }

    ctx.save();
    if (state === 'dying' && sinceHit < 0.3) {
      const shake = 8 * (1 - sinceHit / 0.3);
      ctx.translate(Math.sin(sinceHit * 90) * shake, Math.cos(sinceHit * 70) * shake);
    }
    for (const rock of rocks) {
      if (hit && rock === hit.rock) continue;
      ctx.globalAlpha = hit ? 0.35 : 1;
      drawRock(rock, '#8a7a6d', '#c9b8a6', 2);
    }
    ctx.globalAlpha = 1;
    if (hit) drawHit();
    else drawShip(shipX, SHIP_Y, false);
    ctx.restore();

    if (state === 'over') {
      // High enough to leave the ship and the rock that hit it uncovered.
      const top = 80;
      ctx.fillStyle = 'rgba(20, 25, 55, 0.92)';
      ctx.fillRect(W / 2 - 220, top, 440, 210);
      text('GAME OVER', W / 2, top + 48, 48, '#ff6b78');
      text(`Points: ${points}`, W / 2, top + 114, 34, '#ffffff');
      text('Press R to play again', W / 2, top + 172, 24, '#ffe66d');
    } else {
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`Points: ${points}`, 18, 14);
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (['ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (code === 'KeyR') startRound();
    else if (state === 'title' && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space')) startRound();
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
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
