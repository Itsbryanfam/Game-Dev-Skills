"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_Y = HEIGHT - 44;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_SPEED = 440;
  // Circles as [dx, dy, radius], kept just inside the drawn hull so near misses stay misses.
  const SHIP_HITBOX = [[0, -10, 5], [0, 3, 10], [-13, 10, 6], [13, 10, 6]];

  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 60;
  const SPAWN_INTERVAL = { start: 0.85, end: 0.24 };
  const FALL_SPEED = { start: 180, end: 500 };
  const ROCK_RADIUS = { min: 16, max: 36 };

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const stars = Array.from({ length: 70 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.8 ? 1 : 2,
  }));
  const held = new Map();

  let screen = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    screen = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.4;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    screen = "gameOver";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function ramp({ start, end }) {
    return start + (end - start) * Math.min(elapsed / RAMP_SECONDS, 1);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    const corners = 11;
    rocks.push({
      // Centres may sit on the screen edge, so hugging a wall is not a safe spot.
      x: randomBetween(0, WIDTH),
      y: -radius * 1.1,
      radius,
      speed: ramp(FALL_SPEED) * randomBetween(0.9, 1.1),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
      outline: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * randomBetween(0.86, 1.08);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some(([dx, dy, radius]) =>
      Math.hypot(rock.x - (ship.x + dx), rock.y - (ship.y + dy)) < radius + rock.radius * 0.92);
  }

  function moveDirection() {
    const directions = [...held.values()];
    return Number(directions.includes(1)) - Number(directions.includes(-1));
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (screen !== "playing") return;

    elapsed += dt;
    ship.x = Math.max(SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + moveDirection() * SHIP_SPEED * dt));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += ramp(SPAWN_INTERVAL);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (screen === "playing") {
      ctx.fillStyle = "#ff9f43";
      tracePolygon([[-6, 12], [6, 12], [0, 22 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = screen === "gameOver" ? "#ff5a5f" : "#4de1ff";
    tracePolygon([[0, -18], [8, -2], [SHIP_HALF_WIDTH, 16], [6, 12], [-6, 12], [-SHIP_HALF_WIDTH, 16], [-8, -2]]);
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.outline);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3c2b0";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c7aa6";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (screen === "playing") {
      drawText(`Points: ${points}`, 28, 22, "#fff", 20, "left");
    } else if (screen === "title") {
      drawText("ROCK DODGE", 160, 72, "#4de1ff");
      drawText("Dodge the falling rocks. Survive to score.", 240, 22);
      drawText("Move: \u2190 \u2192 or A / D      Restart: R", 284, 20, "#aab4d6");
      drawText("Press Enter or Space to start", 360, 28, "#ffd166");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 180, 64, "#ff5a5f");
      drawText(`Points: ${points}`, 268, 40);
      drawText("Press R to play again", 356, 28, "#ffd166");
    }
  }

  function keyName(event) {
    // Letters follow the keyboard layout; non-Latin layouts fall back to the physical key.
    if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase();
    return event.code.startsWith("Key") ? event.code.slice(3).toLowerCase() : event.key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);

    if (key === "ArrowLeft" || key === "a") {
      held.set(event.code || key, -1);
    } else if (key === "ArrowRight" || key === "d") {
      held.set(event.code || key, 1);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "Enter" || key === " ") {
      if (screen === "title" && !event.repeat) startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || keyName(event));
  });

  window.addEventListener("blur", () => held.clear());

  let previous = null;
  let pending = 0;

  function frame(now) {
    if (previous !== null) pending += Math.min((now - previous) / 1000, MAX_FRAME);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  function resize() {
    const scale = Math.max(1, (canvas.clientWidth / WIDTH) * window.devicePixelRatio);
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(HEIGHT * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);
})();
