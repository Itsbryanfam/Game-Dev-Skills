(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_Y = H - 46;
  const SHIP_HALF_W = 20;
  // Nose, right wing, left wing, relative to the ship's position. Used for drawing and collision.
  const HULL = [[0, -22], [SHIP_HALF_W, 16], [-SHIP_HALF_W, 16]];
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let spawned = 0;
  let clock = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    spawned = 0;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const r = 14 + Math.random() * 20;
    spawned += 1;
    // Every fourth rock is aimed at the ship, so sitting still is never safe.
    const x = spawned % 4 === 0 ? player.x : r + Math.random() * (W - 2 * r);
    const corners = 9;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      vy: (170 + 330 * ramp) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.18);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
    spawnIn = 0.75 - 0.53 * ramp;
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const a = HULL[i];
      const b = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, a, b) <= reach) return true;
      if ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    clock += dt;
    for (const s of stars) s.y = (s.y + s.speed * dt) % H;
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    player.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, player.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(hitsShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }
    // The epsilon absorbs float drift in the summed timestep.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-7, 16], [7, 16], [0, 28 + 5 * Math.sin(clock * 40)]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5c5c" : "#5ce1ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6a";
    ctx.strokeStyle = "#d8c6ae";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7aa8";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#5ce1ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22, "#d8d8e8");
      text("\u2190 \u2192 or A D to move    R to restart", W / 2, 292, 20, "#9aa3c7");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffd166");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points ${points}`, 20, 28, 24, "#ffffff", "left");
      return;
    }
    ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", W / 2, 190, 64, "#ff5c5c");
    text(`Points: ${points}`, W / 2, 275, 36, "#ffffff");
    text("Press R to play again", W / 2, 360, 28, "#ffd166");
  }

  // Some synthetic events carry only `key`, so derive the code from it when `code` is empty.
  function keyCode(event) {
    if (event.code) return event.code;
    const key = event.key || "";
    if (key === " ") return "Space";
    if (/^[adr]$/i.test(key)) return "Key" + key.toUpperCase();
    return key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const code = keyCode(event);
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    const startKey = code === "Enter" || code === "NumpadEnter" || code === "Space";
    if (code === "KeyR" || (state === "title" && startKey)) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyCode(event)));
  window.addEventListener("blur", () => held.clear());

  function fit() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
  }
  window.addEventListener("resize", fit);
  fit();

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or backgrounded tab doesn't jump the rocks forward on return.
    pending += Math.min(Math.max(now - last, 0) / 1000, 0.1);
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
