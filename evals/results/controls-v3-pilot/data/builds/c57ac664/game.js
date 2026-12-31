(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 40;
  // Relative to the ship's centre; used both to draw the hull and to detect hits.
  const SHIP_HULL = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 18 },
    { x: -SHIP_HALF_WIDTH, y: 18 },
  ];

  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  const FALL_SPEED = { start: 190, end: 520 };
  const SPAWN_INTERVAL = { start: 0.85, end: 0.24 };
  const ROCK_RADIUS = { min: 16, max: 34 };
  // Every Nth rock drops on the ship's position, so no spot stays safe.
  const AIMED_EVERY = 4;
  const FIRST_ROCK_DELAY = 0.4;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 70 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
    speed: 12 + Math.random() * 28,
  }));

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    spawnCount = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function ramp(range) {
    const progress = Math.min(elapsed / RAMP_SECONDS, 1);
    return range.start + (range.end - range.start) * progress;
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = ROCK_RADIUS.min + Math.random() * (ROCK_RADIUS.max - ROCK_RADIUS.min);
    const x = spawnCount % AIMED_EVERY === 0
      ? ship.x
      : radius + Math.random() * (WIDTH - radius * 2);
    const corners = 10;

    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: ramp(FALL_SPEED) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.82 + Math.random() * 0.18);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.9;
    let inside = true;

    for (let i = 0; i < SHIP_HULL.length; i++) {
      const a = SHIP_HULL[i];
      const b = SHIP_HULL[(i + 1) % SHIP_HULL.length];
      if (distanceToSegment(px, py, a, b) <= reach) return true;
      if ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x) < 0) inside = false;
    }
    return inside;
  }

  function steering() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    ship.x = Math.min(
      Math.max(ship.x + steering() * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += ramp(SPAWN_INTERVAL);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb23e";
      tracePolygon([{ x: -8, y: 18 }, { x: 8, y: 18 }, { x: 0, y: 27 + Math.random() * 8 }]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#4fe3ff";
    tracePolygon(SHIP_HULL);
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(0, 3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d2c0ad";
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56638f";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 160, 72, "#4fe3ff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 240, 22, "#e8ecff");
      drawText("Move: \u2190 \u2192 or A D     Restart: R", WIDTH / 2, 286, 20, "#9aa5cf");
      drawText("Press Enter or Space to start", WIDTH / 2, 370, 26, "#ffd166");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    drawText(`Points ${points}`, 20, 30, 24, "#e8ecff", "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 8, 18, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5d5d");
      drawText(`Points: ${points}`, WIDTH / 2, 270, 36, "#e8ecff");
      drawText("Press R to play again", WIDTH / 2, 360, 26, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "enter" || key.startsWith("arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    if (state === "title" && (key === "enter" || key === " ")) startRound();
    else if (state !== "title" && key === "r") startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max(now - previous, 0) / 1000, MAX_FRAME);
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
