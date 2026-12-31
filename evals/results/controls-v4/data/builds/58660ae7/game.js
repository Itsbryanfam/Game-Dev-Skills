(function () {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 44;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;

  // Collision triangle, relative to the ship's centre. The flame is not solid.
  const HULL = [
    [0, -SHIP_HALF_H],
    [SHIP_HALF_W, SHIP_HALF_H - 6],
    [-SHIP_HALF_W, SHIP_HALF_H - 6],
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Map();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;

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
    spawnIn = 0.6;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function fallSpeed() {
    return Math.min(190 + elapsed * 6, 620);
  }

  function spawnInterval() {
    return Math.max(0.85 - elapsed * 0.011, 0.17);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.82 + Math.random() * 0.24);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      // The full width, so hugging an edge is no safer than the middle.
      x: Math.random() * W,
      y: -r * 1.1,
      r,
      shape,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.92;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    let left = 0;
    let right = 0;
    for (const dir of held.values()) {
      if (dir < 0) left = 1;
      else right = 1;
    }
    return right - left;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    player.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, player.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function polygon(points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      polygon([[-7, 16], [7, 16], [0, 26 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    polygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b1630";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape);
    ctx.fillStyle = "#8d8079";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9bcb1";
    ctx.stroke();
    ctx.fillStyle = "#6b605b";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#080c1c";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7aa8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 160, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 235, 22, "#aab4dd");
      text("Move: \u2190 \u2192 or A D     Restart: R", W / 2, 285, 22, "#aab4dd");
      text("Press Enter or Space to start", W / 2, 360, 28, "#ffd166");
      return;
    }

    if (state === "playing") {
      text(`Points ${points}`, 20, 28, 24, "#ffffff", "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", W / 2, 180, 68, "#ff6b6b");
    text(`Points: ${points}`, W / 2, 270, 36, "#ffffff");
    text("Press R to play again", W / 2, 355, 28, "#ffd166");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const id = event.code || key;

    if (key === "arrowleft" || key === "a") {
      held.set(id, -1);
    } else if (key === "arrowright" || key === "d") {
      held.set(id, 1);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "enter" || key === " ") {
      if (!event.repeat && state === "title") startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => held.clear());

  window.getPlayer = () => ({ x: player.x, y: player.y });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a backgrounded tab resumes where it left off instead of jumping ahead.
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
