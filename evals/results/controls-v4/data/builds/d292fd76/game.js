(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 460;
  const SHIP_HALF_W = 22;
  const SHIP_HALF_H = 24;
  const SHIP_Y = H - 46;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    player.x = W / 2;
    log("start");
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  function difficulty() {
    return Math.min(elapsed / RAMP_SECONDS, 1);
  }

  function spawnRock() {
    const d = difficulty();
    const r = 14 + Math.random() * 22;
    // Some rocks aim at the ship so that standing still is never safe.
    const x = Math.random() < 0.2 ? player.x : r + Math.random() * (W - 2 * r);
    const corners = 9;
    rocks.push({
      x: Math.min(Math.max(x, r), W - r),
      y: -r,
      r,
      speed: (170 + 330 * d) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const k = r * (0.82 + Math.random() * 0.25);
        return [Math.cos(a) * k, Math.sin(a) * k];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  // Circle against the ship's triangular hull, so near misses past the nose don't count.
  function touchesShip(rock) {
    const reach = rock.r * 0.88;
    const nose = [player.x, player.y - SHIP_HALF_H];
    const right = [player.x + SHIP_HALF_W, player.y + SHIP_HALF_H * 0.75];
    const left = [player.x - SHIP_HALF_W, player.y + SHIP_HALF_H * 0.75];
    const edges = [[nose, right], [right, left], [left, nose]];
    const inside = edges.every(([a, b]) =>
      (b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) >= 0);
    return inside || edges.some(([a, b]) =>
      distanceToSegment(rock.x, rock.y, a[0], a[1], b[0], b[1]) < reach);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.min(Math.max(player.x, SHIP_HALF_W), W - SHIP_HALF_W);

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += 0.8 - 0.55 * difficulty();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb341";
      ctx.beginPath();
      ctx.moveTo(-8, 16);
      ctx.lineTo(0, 30 + Math.random() * 8);
      ctx.lineTo(8, 16);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d6c" : "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -SHIP_HALF_H);
    ctx.lineTo(SHIP_HALF_W, SHIP_HALF_H * 0.75);
    ctx.lineTo(0, SHIP_HALF_H * 0.45);
    ctx.lineTo(-SHIP_HALF_W, SHIP_HALF_H * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b2a45";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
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
    ctx.fillStyle = "#8a7d72";
    ctx.strokeStyle = "#cbbdae";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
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
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#7f8bb3";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Left / Right or A / D to move", 270, 24, "#aab4d6");
      text("R restarts at any time", 306, 24, "#aab4d6");
      text("Press Enter or Space to start", 380, 28, "#5ee7ff");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 180, 64, "#ff5d6c");
      text(`Points: ${points}`, 270, 36, "#ffffff");
      text("Press R to play again", 360, 28, "#5ee7ff");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const code = event.code;
    if (["ArrowLeft", "ArrowRight", "Space"].includes(code)) event.preventDefault();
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
    // Capped so a backgrounded tab resumes where it left off instead of jumping ahead.
    pending += Math.min(Math.max((now - last) / 1000, 0), 0.1);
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
