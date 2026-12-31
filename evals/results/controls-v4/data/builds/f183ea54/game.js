(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_HALF_W = 22;
  const SHIP_HALF_H = 24;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 40,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    const baseSpeed = Math.min(170 + elapsed * 6, 520);
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.random() * W,
      y: -r * 1.2,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.27);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const pts = [
      [shipX, SHIP_Y - SHIP_HALF_H],
      [shipX + SHIP_HALF_W, SHIP_Y + SHIP_HALF_H * 0.75],
      [shipX - SHIP_HALF_W, SHIP_Y + SHIP_HALF_H * 0.75],
    ];
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, ax, ay, bx, by) <= rock.r * 0.92) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    if (rocks.some(touchesShip)) endRound();
  }

  function polygon(points_, fill, stroke) {
    ctx.beginPath();
    points_.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Courier New", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      const flame = 8 + Math.random() * 10;
      polygon([[-7, 16], [7, 16], [0, 18 + flame]], "#ff9f43");
    }
    polygon(
      [[0, -SHIP_HALF_H], [SHIP_HALF_W, 18], [0, 10], [-SHIP_HALF_W, 18]],
      "#4fd8ff",
      "#e8fbff",
    );
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8d99c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 76, "#ffd166");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22, "#e8ecff");
      text("Move: \u2190 \u2192 or A D     Restart: R", W / 2, 300, 20, "#8d99c4");
      text("Press ENTER or SPACE to start", W / 2, 375, 26, "#4fd8ff");
      drawShip();
      return;
    }

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#7d6b63", "#c4ada0");
      ctx.restore();
    }
    drawShip();
    text(`POINTS ${points}`, 20, 30, 24, "#ffffff", "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 8, 20, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 170, 66, "#ff6b6b");
      text(`Points: ${points}`, W / 2, 255, 36, "#ffffff");
      text(`Best: ${best}`, W / 2, 305, 22, "#8d99c4");
      text("Press R to play again", W / 2, 380, 26, "#4fd8ff");
    }
  }

  window.addEventListener("keydown", (event) => {
    const { code } = event;
    const modified = event.ctrlKey || event.metaKey || event.altKey;
    if (modified) return;
    if (/^(Arrow(Left|Right)|Space|Enter|NumpadEnter)$/.test(code)) event.preventDefault();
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

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a backgrounded tab resumes where it left off instead of jumping ahead.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
