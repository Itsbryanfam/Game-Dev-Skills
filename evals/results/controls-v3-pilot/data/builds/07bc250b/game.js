(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_HALF = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  // Time the collision stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;
  const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

  const SHIP_SHAPE = [[0, -24], [9, -6], [22, 14], [8, 10], [0, 16], [-8, 10], [-22, 14], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.8 + 0.4,
  }));

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let hit = null;
  let clock = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    hit = null;
    log("start");
    if (points !== 0) {
      points = 0;
      log("points", { v: 0 });
    }
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    // Some rocks target the ship so that parking in one spot is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX + (Math.random() - 0.5) * 60 : Math.random() * W;
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.8 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function rockPoints(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([px, py]) => [rock.x + px * c - py * s, rock.y + px * s + py * c]);
  }

  function shipPoints() {
    return SHIP_SHAPE.map(([px, py]) => [shipX + px, SHIP_Y + py]);
  }

  function inside([x, y], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
    }
    return result;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  // Collides the exact outlines that are drawn, and returns where they touch.
  function contactPoint(rock) {
    if (Math.abs(rock.x - shipX) > rock.r + SHIP_HALF || Math.abs(rock.y - SHIP_Y) > rock.r + 26) return null;
    const a = shipPoints();
    const b = rockPoints(rock);
    const touches = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = crossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) touches.push(p);
      }
    }
    if (!touches.length) touches.push(...a.filter((p) => inside(p, b)), ...b.filter((p) => inside(p, a)));
    if (!touches.length) return null;
    return {
      x: touches.reduce((sum, p) => sum + p[0], 0) / touches.length,
      y: touches.reduce((sum, p) => sum + p[1], 0) / touches.length,
    };
  }

  function update(dt) {
    clock += dt;
    if (state === "hit") {
      hit.age += dt;
      if (hit.age >= HIT_HOLD) state = "over";
      return;
    }
    if (state === "over") {
      hit.age += dt;
      return;
    }

    for (const star of stars) star.y = (star.y + star.s * 18 * dt) % H;
    if (state !== "playing") return;

    const dir =
      (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) -
      (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
    shipX = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, shipX + dir * SHIP_SPEED * dt));

    elapsed += dt;
    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn = Math.max(0.2, 0.75 - elapsed * 0.009) * (0.7 + Math.random() * 0.6);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    for (const rock of rocks) {
      const at = contactPoint(rock);
      if (at) {
        state = "hit";
        hit = { rock, x: at.x, y: at.y, age: 0 };
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function trace(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, isCulprit) {
    trace(rockPoints(rock));
    ctx.fillStyle = isCulprit ? "#ff7a3d" : "#8b7f76";
    ctx.fill();
    ctx.lineWidth = isCulprit ? 4 : 2;
    ctx.strokeStyle = isCulprit ? "#ffe27a" : "#c4b7aa";
    ctx.stroke();
  }

  function drawShip(isHit) {
    if (state === "playing") {
      ctx.fillStyle = "#ffb13d";
      trace([
        [shipX - 6, SHIP_Y + 13],
        [shipX + 6, SHIP_Y + 13],
        [shipX, SHIP_Y + 26 + Math.sin(clock * 40) * 4],
      ]);
      ctx.fill();
    }
    const flash = isHit && hit.age < HIT_HOLD && Math.floor(hit.age * 8) % 2 === 0;
    trace(shipPoints());
    ctx.fillStyle = isHit ? (flash ? "#ffffff" : "#ff3b4e") : "#5fe3ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }

  function drawImpact() {
    ctx.save();
    ctx.translate(hit.x, hit.y);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 5, Math.sin(a) * 5);
      ctx.lineTo(Math.cos(a) * (i % 2 ? 10 : 15), Math.sin(a) * (i % 2 ? 10 : 15));
      ctx.stroke();
    }
    const grow = Math.min(1, hit.age / 0.5);
    ctx.strokeStyle = "#ff3b4e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 40 + grow * 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function text(str, x, y, size, color, weight = 700, align = "center") {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = "#070a18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7aa8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#ffffff", 800);
      text("Dodge the falling rocks. Survive to score.", W / 2, 220, 22, "#aab4dd", 400);
      text("Move:  ← →  or  A / D          Restart:  R", W / 2, 290, 20, "#aab4dd", 400);
      text("Press Enter or Space to start", W / 2, 370, 28, "#5fe3ff");
      drawShip(false);
      return;
    }

    const isHit = state !== "playing";
    ctx.globalAlpha = isHit ? 0.35 : 1;
    for (const rock of rocks) if (!isHit || rock !== hit.rock) drawRock(rock, false);
    ctx.globalAlpha = 1;
    if (isHit) drawRock(hit.rock, true);
    drawShip(isHit);
    if (isHit) drawImpact();

    text(`Points: ${points}`, 20, 30, 24, "#ffffff", 700, "left");

    // The panel stays well above the ship so the collision remains in view.
    if (state === "over") {
      ctx.fillStyle = "rgba(20, 26, 54, 0.94)";
      ctx.strokeStyle = "#5663a8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 84, 440, 240, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 135, 46, "#ff6675", 800);
      text(`Points: ${points}`, W / 2, 200, 34, "#ffffff");
      text("Press R, Enter or Space to play again", W / 2, 275, 20, "#5fe3ff", 400);
    }
  }

  window.addEventListener("keydown", (event) => {
    const { code } = event;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const confirm = code === "Enter" || code === "NumpadEnter" || code === "Space";
    if (code === "KeyR" || (confirm && (state === "title" || state === "over"))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a backgrounded tab does not jump rocks into the ship on return.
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
