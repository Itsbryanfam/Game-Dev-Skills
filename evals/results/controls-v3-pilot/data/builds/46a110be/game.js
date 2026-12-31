"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_SPEED = 440;
  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_SHAPE = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 16 },
    { x: 0, y: 8 },
    { x: -SHIP_HALF_WIDTH, y: 16 },
  ];

  const POINTS_PER_SECOND = 10;
  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  // Slightly inside the drawn outline, so grazing a jagged corner is forgiven.
  const ROCK_HIT_SCALE = 0.9;
  // Every Nth rock falls on the ship's position, so no spot is safe to sit in.
  const AIMED_EVERY = 4;
  const FIRST_ROCK_DELAY = 0.5;

  const fallSpeed = (time) => Math.min(190 + time * 6, 800);
  const spawnInterval = (time) => Math.max(0.85 - time * 0.01, 0.13);

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
  }));

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let state = "title";
  let time = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    time = 0;
    points = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    spawnCount = 0;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const random = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

  function spawnRock() {
    spawnCount += 1;
    const radius = random(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const x = spawnCount % AIMED_EVERY === 0
      ? clamp(ship.x, radius, WIDTH - radius)
      : random(0, WIDTH);
    const corners = 10;
    rocks.push({
      x,
      y: -radius * 1.1,
      radius,
      speed: fallSpeed(time) * random(0.9, 1.1),
      angle: random(0, Math.PI * 2),
      spin: random(-2, 2),
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * random(0.88, 1.08);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = clamp(((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
    return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * ROCK_HIT_SCALE;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const a = SHIP_SHAPE[i];
      const b = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, a, b) <= reach) return true;
      if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
    return inside;
  }

  const movingLeft = () => held.has("arrowleft") || held.has("a");
  const movingRight = () => held.has("arrowright") || held.has("d");

  function moveStars(dt) {
    for (const star of stars) {
      star.y = (star.y + star.size * 20 * dt) % HEIGHT;
    }
  }

  function update(dt) {
    if (state === "over") return;
    moveStars(dt);
    if (state !== "playing") return;

    time += dt;
    const direction = Number(movingRight()) - Number(movingLeft());
    ship.x = clamp(ship.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH, WIDTH - SHIP_HALF_WIDTH);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval(time);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    const total = Math.floor(time * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    if (rocks.some(hitsShip)) endRound();
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    shape.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      tracePolygon([{ x: -6, y: 11 }, { x: 0, y: random(20, 30) }, { x: 6, y: 11 }]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d8c6b0";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6b769c";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", 160, 72, "#5ee7ff");
      drawText("Dodge the falling rocks. Survive to score.", 240, 22);
      drawText("Move: \u2190 \u2192 or A D     Restart: R", 290, 22, "#aab4d6");
      drawText("Press Enter or Space to start", 370, 28, "#ffd166");
    } else if (state === "playing") {
      drawText(`Points ${points}`, 28, 24, "#fff", 16, "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 180, 64, "#ff5d5d");
      drawText(`Points ${points}`, 265, 36);
      drawText("Press R to play again", 350, 28, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " ") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r") startRound();
    else if (state === "title" && (key === "enter" || key === " ")) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += clamp((now - last) / 1000, 0, MAX_FRAME);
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
