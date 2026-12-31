(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 24;
  const POINTS_PER_SECOND = 10;
  // How long the hit stays on screen alone before the game-over panel appears.
  const HIT_HOLD = 1.6;
  // Relative to the ship's position; used for both drawing and collision.
  const HULL = [[0, -26], [9, -6], [24, 14], [8, 10], [0, 18], [-8, 10], [-24, 14], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 110 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
    v: 8 + Math.random() * 30,
  }));

  const held = { left: new Set(), right: new Set() };

  let state = "title";
  let ship = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let hit = null;
  let hitTime = 0;
  let best = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship = { x: W / 2, y: SHIP_Y };
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    hit = null;
    hitTime = 0;
    telemetry("start");
    telemetry("points", { v: 0 });
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    // Some rocks aim near the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    let x = aimed ? ship.x + (Math.random() - 0.5) * 60 : r + Math.random() * (W - 2 * r);
    x = Math.max(r, Math.min(W - r, x));
    const base = Math.min(600, 180 + elapsed * 6);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x,
      y: -r - 4,
      r,
      vy: base * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.9 + Math.random() * 0.14),
    });
  }

  // Returns the hull point touching the circle, or null if they are apart.
  function contactWithShip(rock) {
    const radius = rock.r * 0.94;
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    let inside = false;
    let nearest = null;
    let nearestDist = Infinity;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[j];
      const [bx, by] = HULL[i];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
      const cx = ax + dx * t;
      const cy = ay + dy * t;
      const d = Math.hypot(px - cx, py - cy);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = { x: ship.x + cx, y: ship.y + cy };
      }
    }
    return inside || nearestDist <= radius ? nearest : null;
  }

  function update(dt) {
    if (state === "dying") {
      hitTime += dt;
      if (hitTime >= HIT_HOLD) state = "over";
      return;
    }
    if (state === "over") {
      hitTime += dt;
      return;
    }

    for (const star of stars) {
      star.y += star.v * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    const dir = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      const contact = contactWithShip(rock);
      if (contact) {
        state = "dying";
        hit = { rock, ...contact };
        hitTime = 0;
        best = Math.max(best, points);
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function rockPath(rock) {
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      const x = rock.x + Math.cos(a) * rock.r * k;
      const y = rock.y + Math.sin(a) * rock.r * k;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }

  function drawRock(rock, fill, stroke, width) {
    rockPath(rock);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(
      rock.x + Math.cos(rock.angle) * rock.r * 0.35,
      rock.y + Math.sin(rock.angle) * rock.r * 0.35,
      rock.r * 0.22, 0, Math.PI * 2
    );
    ctx.fill();
  }

  function drawShip(isHit) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (!isHit && state === "playing") {
      ctx.fillStyle = "#ffb43a";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 26 + Math.random() * 8);
      ctx.lineTo(6, 14);
      ctx.fill();
    }
    ctx.beginPath();
    HULL.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = isHit ? "#ff3b4e" : "#5ee7ff";
    ctx.fill();
    ctx.lineWidth = isHit ? 3 : 1.5;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#0b2a45";
    ctx.beginPath();
    ctx.ellipse(0, -4, 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { rock, x, y } = hit;
    drawRock(rock, "#d9822b", "#ffe14d", 4);
    drawShip(true);

    const grow = Math.min(1, hitTime / 0.25);
    const pulse = 0.5 + 0.5 * Math.sin(hitTime * 8);

    ctx.strokeStyle = `rgba(255,255,255,${0.55 + 0.45 * pulse})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc((rock.x + ship.x) / 2, (rock.y + ship.y) / 2, rock.r + 40 + 4 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#fff6a8";
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const len = (i % 2 ? 4 : 17) * grow;
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    }
    ctx.closePath();
    ctx.fill();
  }

  function draw() {
    ctx.fillStyle = "#070b18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8b98c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 140, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 215, 22, "#9fb0e0");
      text("Move:  \u2190 \u2192  or  A / D        Restart:  R", W / 2, 270, 20, "#9fb0e0");
      text("Press Enter or Space to start", W / 2, 350, 28, "#5ee7ff");
      drawShip(false);
      return;
    }

    const stopped = state !== "playing";
    for (const rock of rocks) {
      if (hit && rock === hit.rock) continue;
      ctx.globalAlpha = stopped ? 0.25 : 1;
      drawRock(rock, "#8a6f5c", "#c4a88f", 2);
    }
    ctx.globalAlpha = 1;

    if (stopped) drawImpact();
    else drawShip(false);

    text(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");

    // The panel stays in the upper part of the screen so the crash remains visible below it.
    if (state === "over") {
      ctx.fillStyle = "rgba(12,18,38,0.94)";
      ctx.strokeStyle = "#5ee7ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 70, 440, 250, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 120, 48, "#ff6b7a");
      text(`Points: ${points}`, W / 2, 182, 34, "#ffffff");
      text(`Best this visit: ${best}`, W / 2, 228, 18, "#9fb0e0");
      text("Press R to play again", W / 2, 280, 24, "#5ee7ff");
    }
  }

  function directionOf(event) {
    const key = event.key.toLowerCase();
    if (event.code === "ArrowLeft" || event.code === "KeyA" || key === "arrowleft" || key === "a") return "left";
    if (event.code === "ArrowRight" || event.code === "KeyD" || key === "arrowright" || key === "d") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = directionOf(event);
    const isStart = event.key === "Enter" || event.key === " " || event.code === "Space";
    if (dir || isStart) event.preventDefault();
    if (dir) held[dir].add(event.code || event.key.toLowerCase());
    if (event.repeat) return;
    if (event.code === "KeyR" || event.key.toLowerCase() === "r") startRound();
    else if (isStart && state === "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    const dir = directionOf(event);
    if (dir) held[dir].delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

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
