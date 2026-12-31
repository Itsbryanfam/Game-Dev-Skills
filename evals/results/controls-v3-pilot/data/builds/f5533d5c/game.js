"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 46;
  const SHIP_SPEED = 460;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // The frozen crash is shown alone for this long before the game-over panel fades in.
  const MOMENT_SECONDS = 1.6;

  // Circles [dx, dy, r] that follow the drawn hull, so a hit is only scored on visible contact.
  const HULL = [[0, -13, 5], [0, -3, 9], [0, 9, 11], [-15, 13, 6], [15, 13, 6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title"; // title | playing | over
  let ship = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let overFor = 0;
  let impact = null;
  let clock = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship = { x: W / 2, y: SHIP_Y };
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    overFor = 0;
    impact = null;
    telemetry("start");
    points = 0;
    telemetry("points", { v: points });
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.22
      ? ship.x + (Math.random() - 0.5) * 60
      : r + Math.random() * (W - 2 * r);
    const baseSpeed = Math.min(170 + elapsed * 6, 520);
    const corners = 11;
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.88 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function findContact(rock) {
    for (const [dx, dy, r] of HULL) {
      const cx = ship.x + dx;
      const cy = ship.y + dy;
      const gapX = rock.x - cx;
      const gapY = rock.y - cy;
      const dist = Math.hypot(gapX, gapY);
      if (dist < r + rock.r * 0.92) {
        const t = dist ? Math.min(r / dist, 1) : 0;
        return { x: cx + gapX * t, y: cy + gapY * t };
      }
    }
    return null;
  }

  function endRound(rock, contact) {
    state = "over";
    overFor = 0;
    best = Math.max(best, points);
    const sparks = Array.from({ length: 26 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 200;
      return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.5 };
    });
    impact = { rock, x: contact.x, y: contact.y, sparks };
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;
    if (state === "over") {
      overFor += dt;
      return;
    }
    for (const s of stars) {
      s.y = (s.y + s.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, ship.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      const gap = Math.max(0.23, 0.75 - elapsed * 0.009);
      spawnIn += gap * (0.7 + Math.random() * 0.6);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    for (const rock of rocks) {
      const contact = findContact(rock);
      if (contact) {
        endRound(rock, contact);
        return;
      }
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, isCulprit) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = isCulprit ? "#e0533d" : "#8a7f78";
    ctx.fill();
    ctx.lineWidth = isCulprit ? 4 : 2;
    ctx.strokeStyle = isCulprit ? "#fff1a8" : "#c9beb4";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    for (const [fx, fy, fr] of [[-0.3, -0.2, 0.2], [0.35, 0.15, 0.14], [-0.05, 0.42, 0.11]]) {
      ctx.beginPath();
      ctx.arc(fx * rock.r, fy * rock.r, fr * rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawShip(x, y, crashed) {
    ctx.save();
    ctx.translate(x, y);
    if (!crashed) {
      const flame = 8 + Math.sin(clock * 40) * 3;
      tracePolygon([[-6, 15], [0, 15 + flame], [6, 15]]);
      ctx.fillStyle = "#ffb43a";
      ctx.fill();
    }
    tracePolygon([[0, -20], [9, -4], [22, 18], [6, 14], [-6, 14], [-22, 18], [-9, -4]]);
    const flashing = crashed && overFor < MOMENT_SECONDS && Math.floor(overFor * 8) % 2 === 0;
    ctx.fillStyle = crashed ? (flashing ? "#ffffff" : "#ff7a66") : "#59e1ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -1, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#10233f";
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y, sparks } = impact;
    const pulse = 1 + Math.sin(overFor * 9) * 0.08;
    const radius = (overFor < 0.3 ? 20 + (0.3 - overFor) * 260 : 34) * pulse;

    ctx.save();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#ffe14d";
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (radius + 6), y + Math.sin(a) * (radius + 6));
      ctx.lineTo(x + Math.cos(a) * (radius + 20), y + Math.sin(a) * (radius + 20));
      ctx.stroke();
    }

    ctx.fillStyle = "#ffd27a";
    for (const s of sparks) {
      const t = Math.min(overFor, s.life);
      if (overFor < s.life) ctx.fillRect(x + s.vx * t - 2, y + s.vy * t - 2, 4, 4);
    }

    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    const labelX = Math.max(50, Math.min(W - 50, x));
    ctx.font = "bold 34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#05060f";
    ctx.strokeText("HIT!", labelX, y - 72);
    ctx.fillStyle = "#ffe14d";
    ctx.fillText("HIT!", labelX, y - 72);
    ctx.restore();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.save();
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);

    if (state === "over" && overFor < 0.35) {
      const shake = (0.35 - overFor) * 24;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = "#8d97c4";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 180, 76, "#59e1ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 232, 22, "#c9d2ff");
      text("\u2190 \u2192  or  A D  to move     R  to restart", W / 2, 298, 20, "#8d97c4");
      text("Press Enter or Space to start", W / 2, 370, 26, "#ffe14d");
      drawShip(ship.x, ship.y, false);
    } else {
      const over = state === "over";
      ctx.globalAlpha = over ? 0.35 : 1;
      for (const rock of rocks) {
        if (!over || rock !== impact.rock) drawRock(rock, false);
      }
      ctx.globalAlpha = 1;
      if (over) {
        drawRock(impact.rock, true);
        drawShip(ship.x, ship.y, true);
        drawImpact();
      } else {
        drawShip(ship.x, ship.y, false);
      }
      text(`Points: ${points}`, 20, 36, 24, "#ffffff", "left");
    }
    ctx.restore();

    if (state === "over" && overFor >= MOMENT_SECONDS) drawGameOver();
  }

  // Sits in the upper half so the ship and the rock that hit it stay uncovered.
  function drawGameOver() {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (overFor - MOMENT_SECONDS) / 0.3);
    ctx.fillStyle = "rgba(16, 20, 44, 0.92)";
    ctx.strokeStyle = "#59e1ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 210, 70, 420, 230, 16);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 130, 46, "#ff7a66");
    text(`Points: ${points}`, W / 2, 190, 34, "#ffffff");
    text(`Best: ${best}`, W / 2, 226, 18, "#8d97c4");
    text("Press R to play again", W / 2, 272, 22, "#ffe14d");
    ctx.restore();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (code.startsWith("Arrow") || code === "Space") event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (code === "KeyR") {
      startRound();
    } else if (state === "title" && (code === "Enter" || code === "NumpadEnter" || code === "Space")) {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or hidden tab cannot jump rocks into the ship.
    pending += Math.max(0, Math.min((now - last) / 1000, 0.1));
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
