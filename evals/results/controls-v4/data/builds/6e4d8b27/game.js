(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 40;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 18;
  const SHIP_SHAPE = [[0, -22], [SHIP_HALF_W, 16], [-SHIP_HALF_W, 16]];
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.2 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.4;
    points = 0;
    telemetry("start");
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const r = 14 + Math.random() * 20;
    const corners = 11;
    rocks.push({
      x: Math.random() * W,
      y: -r,
      r,
      vy: (170 + 390 * ramp) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.25);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
    spawnIn = (0.75 - 0.57 * ramp) * (0.7 + Math.random() * 0.6);
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    // Slightly smaller than the drawn rock so near misses feel fair.
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    shipX = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, shipX + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    if (rocks.some(hitsShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function polygon(vertices, fill, stroke) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      const flame = 8 + Math.random() * 8;
      polygon([[-7, 16], [7, 16], [0, 16 + flame]], "#ff9f43", "#ff6b35");
    }
    const hit = state === "over";
    polygon(SHIP_SHAPE, hit ? "#ff5a5f" : "#4dd8ff", hit ? "#ffd0d0" : "#d8f6ff");
    ctx.fillStyle = "#0b2a44";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0e1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8d9ac4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#8b7d72", "#c9b8a8");
      ctx.restore();
    }
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 22, "#ffffff", 20, "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 7, 15, 0.65)";
    ctx.fillRect(0, 0, W, H);
    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#4dd8ff");
      text("Dodge the falling rocks. Survive to score.", 260, 24, "#ffffff");
      text("Move: Left / Right arrows or A / D", 310, 20, "#aab4d6");
      text("Restart: R", 340, 20, "#aab4d6");
      text("Press Enter or Space to start", 410, 28, "#ffd166");
    } else {
      text("GAME OVER", 190, 64, "#ff5a5f");
      text(`Points: ${points}`, 275, 40, "#ffffff");
      text("Press R to play again", 360, 28, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat) return;

    if (event.key.toLowerCase() === "r") {
      startRound();
    } else if (state === "title" && (event.key === "Enter" || event.key === " ")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab does not jump the game forward.
    pending += Math.min((now - last) / 1000, 0.1);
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
