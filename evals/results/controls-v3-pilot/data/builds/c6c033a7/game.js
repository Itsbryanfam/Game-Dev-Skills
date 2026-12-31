(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen hit is shown before the game-over panel may cover anything.
  const HIT_HOLD = 1.6;

  // Ship outline relative to its position; drawing and collision share it.
  const HULL = [[0, -24], [9, -6], [22, 12], [8, 9], [0, 14], [-8, 9], [-22, 12], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: H - 40 };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let hit = null;
  let clock = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: Math.random() * 1.4 + 0.4,
    v: Math.random() * 30 + 10,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    spawnCount = 0;
    hit = null;
    ship.x = W / 2;
    telemetry("start");
    if (points !== 0) {
      points = 0;
      telemetry("points", { v: points });
    }
  }

  const rand = (a, b) => a + Math.random() * (b - a);

  function spawnRock() {
    spawnCount++;
    const r = rand(15, 36);
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const x = spawnCount % 4 === 0 ? ship.x : rand(r, W - r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      vy: Math.min(620, 180 + elapsed * 6) * rand(0.9, 1.1),
      angle: rand(0, Math.PI * 2),
      spin: rand(-1.8, 1.8),
      shape: Array.from({ length: sides }, (_, i) => ({
        a: (i / sides) * Math.PI * 2,
        d: r * rand(0.76, 1.08),
      })),
    });
  }

  const rockPoints = (rock) =>
    rock.shape.map((p) => [
      rock.x + Math.cos(p.a + rock.angle) * p.d,
      rock.y + Math.sin(p.a + rock.angle) * p.d,
    ]);

  const shipPoints = () => HULL.map(([x, y]) => [ship.x + x, ship.y + y]);

  function inside([px, py], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) result = !result;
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

  function contact(rock) {
    if (Math.hypot(rock.x - ship.x, rock.y - ship.y) > rock.r * 1.08 + 26) return null;
    const a = shipPoints();
    const b = rockPoints(rock);
    const found = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = crossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) {
      found.push(...a.filter((p) => inside(p, b)), ...b.filter((p) => inside(p, a)));
    }
    if (!found.length) return null;
    return {
      x: found.reduce((s, p) => s + p[0], 0) / found.length,
      y: found.reduce((s, p) => s + p[1], 0) / found.length,
    };
  }

  function update(dt) {
    clock += dt;
    if (state === "hit" || state === "over") {
      hit.age += dt;
      if (state === "hit" && hit.age >= HIT_HOLD) state = "over";
      return;
    }

    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) {
        s.y = 0;
        s.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    elapsed += dt;
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, ship.x + (right - left) * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.85 - elapsed * 0.01) * rand(0.8, 1.2);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      const at = contact(rock);
      if (at) {
        state = "hit";
        hit = { rock, x: at.x, y: at.y, age: 0 };
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function path(pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, deadly) {
    path(rockPoints(rock));
    ctx.fillStyle = deadly ? "#d9482b" : "#7d7468";
    ctx.fill();
    ctx.lineWidth = deadly ? 4 : 2;
    ctx.strokeStyle = deadly ? "#ffe066" : "#b9ae9d";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (const [dx, dy, s] of [[-0.3, -0.2, 0.2], [0.35, 0.15, 0.14], [-0.05, 0.42, 0.11]]) {
      const c = Math.cos(rock.angle);
      const n = Math.sin(rock.angle);
      ctx.beginPath();
      ctx.arc(rock.x + (dx * c - dy * n) * rock.r, rock.y + (dx * n + dy * c) * rock.r, s * rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawShip(damaged) {
    if (!damaged) {
      ctx.fillStyle = "#ff9f1c";
      const flame = 10 + Math.sin(clock * 40) * 4;
      path([[ship.x - 6, ship.y + 11], [ship.x, ship.y + 14 + flame], [ship.x + 6, ship.y + 11]]);
      ctx.fill();
    }
    path(shipPoints());
    ctx.fillStyle = damaged && Math.floor(hit.age * 8) % 2 === 0 ? "#ffffff" : "#4cc9f0";
    ctx.fill();
    ctx.lineWidth = damaged ? 3 : 2;
    ctx.strokeStyle = damaged ? "#ff2e4d" : "#d7f6ff";
    ctx.stroke();
    ctx.fillStyle = "#0b2a45";
    ctx.beginPath();
    ctx.ellipse(ship.x, ship.y - 5, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawImpact() {
    const burst = Math.min(1, hit.age / 0.25);
    ctx.save();
    ctx.translate(hit.x, hit.y);

    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 4;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const from = 24 + burst * 16;
      const to = from + 6 + (i % 2) * 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * from, Math.sin(a) * from);
      ctx.lineTo(Math.cos(a) * to, Math.sin(a) * to);
      ctx.stroke();
    }

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 64 + Math.sin(hit.age * 7) * 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    if (state === "hit" && hit.age < 0.3) {
      const k = (1 - hit.age / 0.3) * 9;
      ctx.translate(Math.sin(hit.age * 90) * k, Math.cos(hit.age * 70) * k);
    }

    ctx.fillStyle = "#8f9bd6";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.r, s.r);

    for (const rock of rocks) if (!hit || rock !== hit.rock) drawRock(rock, false);

    if (hit) {
      // Dim the bystanders so only the ship and the rock that hit it stay bright.
      ctx.fillStyle = "rgba(5,6,15,0.6)";
      ctx.fillRect(-20, -20, W + 40, H + 40);
      drawRock(hit.rock, true);
      drawShip(true);
      drawImpact();
    } else if (state === "playing") {
      drawShip(false);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#ffe066");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 24, "#d7f6ff");
      text("Move:  \u2190 \u2192  or  A / D          Restart:  R", W / 2, 285, 22, "#8f9bd6");
      text("Press ENTER or SPACE to start", W / 2, 370, 30, "#ffffff");
      drawShip(false);
      return;
    }

    text(`POINTS  ${points}`, 20, 30, 26, "#ffffff", "left");

    if (state === "hit" && hit.age < HIT_HOLD) {
      const x = Math.min(W - 70, Math.max(70, hit.x));
      text("HIT!", x, hit.y - 100, 40, "#ff5d73");
    }

    if (state === "over") {
      // The panel stays well above the ship so the crash remains on screen.
      ctx.fillStyle = "rgba(16,20,44,0.94)";
      ctx.strokeStyle = "#4cc9f0";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 240, 70, 480, 260, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 125, 52, "#ff5d73");
      text(`Points: ${points}`, W / 2, 200, 36, "#ffffff");
      text("Press R, ENTER or SPACE to play again", W / 2, 280, 22, "#ffe066");
    }
  }

  window.addEventListener("keydown", (event) => {
    const code = event.code || "";
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;

    const confirm = code === "Enter" || code === "NumpadEnter" || code === "Space";
    // Enter and Space are ignored during the hit moment so it cannot be skipped by accident.
    if (code === "KeyR" || (confirm && (state === "title" || state === "over"))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min(0.1, (now - last) / 1000);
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
