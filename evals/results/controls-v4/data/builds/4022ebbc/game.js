(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  // Outline relative to the ship's centre, used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [9, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-9, -6]];
  const POINTS_PER_SECOND = 10;
  // How long the frozen crash stays uncovered before the game-over panel appears.
  const CRASH_HOLD = 1.6;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  let state = "title"; // title | playing | crashed | over
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let crash = null;
  let clock = 0;
  const held = new Set();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    crash = null;
    telemetry("start");
    points = 0;
    telemetry("points", { v: 0 });
  }

  function spawnRock() {
    const r = 15 + Math.random() * 21;
    // Some rocks aim at the ship so that sitting still (or in a corner) is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed
      ? Math.min(W - r, Math.max(r, shipX + (Math.random() - 0.5) * 30))
      : r + Math.random() * (W - 2 * r);
    const baseSpeed = Math.min(600, 180 + elapsed * 6);
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x,
      y: -r,
      r,
      vy: baseSpeed * (0.9 + Math.random() * 0.25),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.86 + Math.random() * 0.16);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    const x = ax + dx * t;
    const y = ay + dy * t;
    return { d: Math.hypot(px - x, py - y), x, y };
  }

  // Returns the point of contact between a rock and the ship, or null.
  function contact(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    if (Math.abs(px) > rock.r + SHIP_HALF_W || Math.abs(py) > rock.r + 24) return null;
    let inside = false;
    let nearest = null;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      const hit = segmentDistance(px, py, ax, ay, bx, by);
      if (!nearest || hit.d < nearest.d) nearest = hit;
    }
    if (!inside && nearest.d > rock.r * 0.92) return null;
    return { x: shipX + nearest.x, y: SHIP_Y + nearest.y };
  }

  function endRound(rock, point) {
    state = "crashed";
    best = Math.max(best, points);
    crash = {
      rock,
      x: point.x,
      y: point.y,
      age: 0,
      sparks: Array.from({ length: 28 }, () => {
        const a = Math.random() * Math.PI * 2;
        const v = 60 + Math.random() * 220;
        return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 1.5 + Math.random() * 2.5 };
      }),
    };
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;
    if (state === "crashed" || state === "over") {
      crash.age += dt;
      if (state === "crashed" && crash.age >= CRASH_HOLD) state = "over";
      return;
    }

    for (const star of stars) {
      star.y += star.s * 22 * dt;
      if (star.y > H) {
        star.y = 0;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      const interval = Math.max(0.2, 0.75 / (1 + elapsed / 30));
      spawnIn += interval * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      const point = contact(rock);
      if (point) {
        endRound(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const earned = Math.floor(elapsed * POINTS_PER_SECOND);
    if (earned !== points) {
      points = earned;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = struck ? "#c4553a" : "#7d7468";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffe066" : "#b7ad9d";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (const [dx, dy, s] of [[-0.3, -0.2, 0.22], [0.35, 0.25, 0.16], [0.1, -0.45, 0.1]]) {
      ctx.beginPath();
      ctx.arc(dx * rock.r, dy * rock.r, s * rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (!struck) {
      const flame = 10 + Math.sin(clock * 40) * 4;
      tracePolygon([[-6, 12], [0, 14 + flame], [6, 12]]);
      ctx.fillStyle = "#ffa62b";
      ctx.fill();
    }
    tracePolygon(SHIP_SHAPE);
    const flashing = struck && Math.floor(crash.age * 10) % 2 === 0 && crash.age < CRASH_HOLD;
    ctx.fillStyle = struck ? (flashing ? "#ffffff" : "#ff3b4e") : "#4fd8ff";
    ctx.fill();
    ctx.lineWidth = struck ? 3 : 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.ellipse(0, -4, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y, age, sparks } = crash;
    const travel = Math.min(age, 0.5);
    ctx.fillStyle = "#ffd166";
    for (const p of sparks) {
      ctx.fillRect(x + p.vx * travel * 0.55, y + p.vy * travel * 0.55, p.s, p.s);
    }
    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 52 + Math.sin(age * 8) * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ctx.moveTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60);
      ctx.lineTo(x + Math.cos(a) * 76, y + Math.sin(a) * 76);
    }
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const crashed = state === "crashed" || state === "over";
    if (crashed && crash.age < 0.3) {
      const shake = (0.3 - crash.age) * 30;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = "#8a93c0";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (crashed) {
      // Everything except the two things that collided fades back.
      ctx.globalAlpha = 0.3;
      for (const rock of rocks) if (rock !== crash.rock) drawRock(rock, false);
      ctx.globalAlpha = 1;
      drawRock(crash.rock, true);
      drawShip(true);
      drawImpact();
    } else {
      for (const rock of rocks) drawRock(rock, false);
      drawShip(false);
    }
    ctx.restore();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#4fd8ff");
      text("Dodge the falling rocks. The longer you last, the more points you get.", W / 2, 228, 20, "#c9d1f5");
      text("Move: \u2190 \u2192  or  A D        Restart: R", W / 2, 272, 20, "#c9d1f5");
      text("Press Enter or Space to start", W / 2, 350, 28, "#ffe066");
      return;
    }

    if (state !== "over") {
      text(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");
    }

    if (state === "crashed") {
      text("HIT!", W / 2, 80, 56, "#ff5d6c");
    } else if (state === "over") {
      // The panel stays in the upper half so the crash remains visible below it.
      ctx.fillStyle = "rgba(20, 25, 54, 0.94)";
      ctx.strokeStyle = "#4fd8ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 210, 50, 420, 250, 14);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 98, 44, "#ff5d6c");
      text(`Points: ${points}`, W / 2, 162, 36, "#ffffff");
      text(`Best this visit: ${best}`, W / 2, 205, 18, "#c9d1f5");
      text("Press R, Enter or Space to play again", W / 2, 262, 20, "#ffe066");
    }
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !GAME_KEYS.has(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;
    const confirm = event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Space";
    if (event.code === "KeyR" && state !== "title") startRound();
    else if (confirm && (state === "title" || state === "over")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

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
