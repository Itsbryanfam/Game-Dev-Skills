"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_Y = HEIGHT - 44;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_SPEED = 440;
  // Circles relative to the ship's centre, kept slightly inside the drawn hull
  // so that near misses never count as hits.
  const SHIP_HITBOX = [
    { x: 0, y: -11, r: 6 },
    { x: 0, y: 4, r: 10 },
    { x: -12, y: 12, r: 6 },
    { x: 12, y: 12, r: 6 },
  ];

  const ROCK_MIN_RADIUS = 15;
  const ROCK_MAX_RADIUS = 34;
  const ROCK_START_SPEED = 190;
  const ROCK_MAX_SPEED = 600;
  const ROCK_ACCELERATION = 7;
  const SPAWN_START_INTERVAL = 0.85;
  const SPAWN_MIN_INTERVAL = 0.22;
  const SPAWN_RAMP = 0.011;
  // Every nth rock falls on the ship's current column, so no spot is safe.
  const AIMED_EVERY = 4;

  const POINTS_PER_SECOND = 10;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const RESTART_KEY = "KeyR";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
    speed: 12 + Math.random() * 30,
  }));

  let screen = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawnCount = 0;
  let pending = 0;
  let lastFrame = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function startRound() {
    screen = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.4;
    spawnCount = 0;
    pending = 0;
    logEvent("start");
  }

  function endRound() {
    screen = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const aimed = spawnCount % AIMED_EVERY === 0;
    const x = aimed ? ship.x : randomBetween(radius, WIDTH - radius);
    const baseSpeed = Math.min(ROCK_MAX_SPEED, ROCK_START_SPEED + ROCK_ACCELERATION * elapsed);
    const corners = 11;
    rocks.push({
      x: clamp(x, radius, WIDTH - radius),
      y: -radius,
      radius,
      speed: baseSpeed * randomBetween(0.9, 1.1),
      angle: Math.random() * Math.PI * 2,
      spin: randomBetween(-1.5, 1.5),
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = radius * randomBetween(0.86, 1.08);
        return { x: Math.cos(a) * d, y: Math.sin(a) * d };
      }),
    });
  }

  function isShipHit(rock) {
    return SHIP_HITBOX.some((part) => {
      const dx = rock.x - (ship.x + part.x);
      const dy = rock.y - (ship.y + part.y);
      const reach = rock.radius * 0.9 + part.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function updateRound(dt) {
    const direction = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    ship.x = clamp(ship.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH, WIDTH - SHIP_HALF_WIDTH);

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(SPAWN_MIN_INTERVAL, SPAWN_START_INTERVAL - SPAWN_RAMP * elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(isShipHit)) {
      endRound();
      return;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      logEvent("points", { v: points });
    }
  }

  function updateStars(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
  }

  function drawText(text, x, y, size, color = "#e8ecff", align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  }

  function drawBackground() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56608f";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function drawPolygon(vertices, fill, stroke) {
    ctx.beginPath();
    for (const point of vertices) {
      ctx.lineTo(point.x, point.y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (screen === "playing") {
      const flicker = 6 + Math.random() * 6;
      drawPolygon([{ x: -6, y: 14 }, { x: 6, y: 14 }, { x: 0, y: 16 + flicker }], "#ffb23e");
    }
    drawPolygon(
      [{ x: 0, y: -22 }, { x: SHIP_HALF_WIDTH, y: 18 }, { x: 0, y: 11 }, { x: -SHIP_HALF_WIDTH, y: 18 }],
      screen === "over" ? "#ff5a5a" : "#4fe3ff",
      "#ffffff",
    );
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    drawPolygon(rock.shape, "#8a7565", "#d2bba6");
    ctx.restore();
  }

  function drawPanel(top, height) {
    ctx.fillStyle = "rgba(5, 6, 15, 0.82)";
    ctx.fillRect(WIDTH / 2 - 270, top, 540, height);
  }

  function drawTitle() {
    drawText("ROCK DODGE", WIDTH / 2, 150, 72, "#4fe3ff");
    drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 230, 22);
    drawText("Move: Left / Right or A / D", WIDTH / 2, 290, 20, "#aab3dd");
    drawText("Restart: R", WIDTH / 2, 322, 20, "#aab3dd");
    drawText("Press Enter or Space to start", WIDTH / 2, 400, 26, "#ffd75e");
  }

  function drawGameOver() {
    drawPanel(130, 260);
    drawText("GAME OVER", WIDTH / 2, 185, 52, "#ff5a5a");
    drawText(`Points: ${points}`, WIDTH / 2, 265, 34);
    drawText("Press R to play again", WIDTH / 2, 345, 24, "#ffd75e");
  }

  function draw() {
    drawBackground();
    rocks.forEach(drawRock);
    drawShip();
    if (screen === "title") {
      drawTitle();
      return;
    }
    drawText(`Points: ${points}`, 16, 24, 22, "#e8ecff", "left");
    if (screen === "over") {
      drawGameOver();
    }
  }

  function frame(now) {
    const dt = lastFrame === null ? 0 : clamp((now - lastFrame) / 1000, 0, MAX_FRAME);
    lastFrame = now;

    if (screen !== "over") {
      updateStars(dt);
    }
    if (screen === "playing") {
      pending += dt;
      while (pending >= STEP && screen === "playing") {
        pending -= STEP;
        updateRound(STEP);
      }
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R and Cmd+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const { code } = event;
    const isMove = LEFT_KEYS.includes(code) || RIGHT_KEYS.includes(code);
    if (!isMove && !START_KEYS.includes(code) && code !== RESTART_KEY) {
      return;
    }
    event.preventDefault();

    if (isMove) {
      heldKeys.add(code);
    } else if (!event.repeat && (code === RESTART_KEY || screen === "title")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.code);
  });

  window.addEventListener("blur", () => {
    heldKeys.clear();
  });

  requestAnimationFrame(frame);
})();
