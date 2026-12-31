(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 22;
  const SHIP_Y = HEIGHT - 48;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 36,
  }));

  const held = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  // Both curves keep getting harder for the whole round but level off, so a
  // long round never turns into an unavoidable wall.
  const fallSpeed = (t) => 190 + 450 * (1 - Math.exp(-t / 60));
  const spawnInterval = (t) => 0.17 + 0.55 * Math.exp(-t / 45);

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.4;
    points = 0;
    ship.x = WIDTH / 2;
    telemetry("start");
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    const corners = 9;
    rocks.push({
      x: Math.random() * WIDTH,
      y: -radius,
      radius,
      speed: fallSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.8 + Math.random() * 0.25);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const top = [ship.x, ship.y - SHIP_HALF_HEIGHT];
    const right = [ship.x + SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT];
    const left = [ship.x - SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT];
    const edges = [[top, right], [right, left], [left, top]];
    const inside = edges.every(
      ([a, b]) => (b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) >= 0,
    );
    // Slightly smaller than drawn, so a grazing near miss is not a hit.
    const reach = rock.radius * 0.85;
    return inside || edges.some(([a, b]) => distanceToSegment(rock.x, rock.y, ...a, ...b) < reach);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (hitsShip(rock)) {
        state = "over";
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);
  }

  function polygon(verts, fill, stroke) {
    ctx.beginPath();
    verts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function text(value, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    const { x, y } = ship;
    const w = SHIP_HALF_WIDTH;
    const h = SHIP_HALF_HEIGHT;
    if (state === "playing") {
      const flame = 10 + Math.random() * 8;
      polygon([[x - 7, y + h - 4], [x + 7, y + h - 4], [x, y + h + flame]], "#ffb347");
    }
    polygon([[x, y - h], [x + w, y + h], [x, y + h - 8], [x - w, y + h]], "#6ee7ff", "#e6fbff");
    polygon([[x, y - 8], [x + 5, y + 6], [x - 5, y + 6]], "#0b2a44");
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape, "#8a7f78", "#c9bdb3");
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0a0f1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#7d8bb3";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks for as long as you can", 244, 22, "#aab6d8");
      text("Move: Left / Right or A / D     Restart: R", 290, 20, "#aab6d8");
      text("Press Enter or Space to start", 370, 28, "#ffd166");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text("GAME OVER", 180, 64, "#ff6b6b");
    text(`Points: ${points}`, 270, 36, "#ffffff");
    text("Press R to play again", 360, 28, "#ffd166");
  }

  function keyCode(event) {
    if (event.code) return event.code === "NumpadEnter" ? "Enter" : event.code;
    const key = event.key;
    if (key === " ") return "Space";
    return key.length === 1 ? "Key" + key.toUpperCase() : key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const code = keyCode(event);
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (state === "title" && (code === "Enter" || code === "Space")) startRound();
    else if (state !== "title" && code === "KeyR") startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyCode(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Cap the catch-up so a stalled or hidden tab does not fast-forward the round.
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
