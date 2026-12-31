"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;

  const SHIP_SPEED = 520;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HALF_HEIGHT = 20;
  const SHIP_Y = HEIGHT - 40;

  const ROCK_MIN_RADIUS = 16;
  const ROCK_MAX_RADIUS = 32;
  const ROCK_START_SPEED = 200;
  const ROCK_MAX_SPEED = 640;
  const ROCK_ACCELERATION = 7;
  const SPAWN_START_INTERVAL = 0.85;
  const SPAWN_MIN_INTERVAL = 0.14;
  const SPAWN_INTERVAL_DECAY = 0.012;
  // Aimed rocks stop a player from surviving by sitting still.
  const AIMED_ROCK_EVERY = 4;

  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Set();
  const stars = Array.from({ length: 70 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
  }));

  let screen = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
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
    spawnCount = 0;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    screen = "gameOver";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const aimed = spawnCount % AIMED_ROCK_EVERY === 0;
    const x = aimed ? ship.x : randomBetween(radius, WIDTH - radius);
    const outline = Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2;
      const reach = radius * randomBetween(0.88, 1.08);
      return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
    });
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius * 1.1,
      radius,
      outline,
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
    });
  }

  function shipCorners() {
    return [
      { x: ship.x, y: ship.y - SHIP_HALF_HEIGHT },
      { x: ship.x + SHIP_HALF_WIDTH, y: ship.y + SHIP_HALF_HEIGHT },
      { x: ship.x - SHIP_HALF_WIDTH, y: ship.y + SHIP_HALF_HEIGHT },
    ];
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.min(Math.max(along, 0), 1);
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function rockHitsShip(rock) {
    const corners = shipCorners();
    let inside = true;
    for (let i = 0; i < corners.length; i += 1) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      if (distanceToSegment(rock, a, b) < rock.radius * 0.94) return true;
      if ((b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = heldKeys.has("arrowleft") || heldKeys.has("a");
    const right = heldKeys.has("arrowright") || heldKeys.has("d");
    return Number(right) - Number(left);
  }

  function update(dt) {
    if (screen !== "playing") return;

    elapsed += dt;

    ship.x += direction() * SHIP_SPEED * dt;
    ship.x = Math.min(Math.max(ship.x, SHIP_HALF_WIDTH), WIDTH - SHIP_HALF_WIDTH);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(SPAWN_MIN_INTERVAL, SPAWN_START_INTERVAL - SPAWN_INTERVAL_DECAY * elapsed);
    }

    const speed = Math.min(ROCK_MAX_SPEED, ROCK_START_SPEED + ROCK_ACCELERATION * elapsed);
    for (const rock of rocks) {
      rock.y += speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(rockHitsShip)) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(corners) {
    context.beginPath();
    for (const corner of corners) context.lineTo(corner.x, corner.y);
    context.closePath();
  }

  function drawShip() {
    if (screen === "playing") {
      context.fillStyle = "#ffa53b";
      tracePolygon([
        { x: ship.x - 8, y: ship.y + SHIP_HALF_HEIGHT },
        { x: ship.x + 8, y: ship.y + SHIP_HALF_HEIGHT },
        { x: ship.x, y: ship.y + SHIP_HALF_HEIGHT + randomBetween(8, 16) },
      ]);
      context.fill();
    }
    context.fillStyle = screen === "gameOver" ? "#ff5a5a" : "#5fe0ff";
    tracePolygon(shipCorners());
    context.fill();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    context.fillStyle = "#8d7b6c";
    context.strokeStyle = "#d3bfa8";
    context.lineWidth = 2;
    tracePolygon(rock.outline);
    context.fill();
    context.stroke();
    context.restore();
  }

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    context.font = `bold ${size}px monospace`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function draw() {
    context.fillStyle = "#0b1022";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#6f7aa8";
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (screen === "title") {
      drawText("ROCK DODGE", 170, 72, "#5fe0ff");
      drawText("Dodge the falling rocks. Survive to score.", 250, 22);
      drawText("Move: Left / Right or A / D", 305, 22, "#b8c0e0");
      drawText("Restart: R", 340, 22, "#b8c0e0");
      drawText("Press Enter or Space to start", 410, 28, "#ffd45f");
      return;
    }

    if (screen === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#fff", 20, "left");
      return;
    }

    context.fillStyle = "rgba(5, 8, 18, 0.65)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", 180, 64, "#ff5a5a");
    drawText(`Points: ${points}`, 265, 36);
    drawText("Press R to play again", 350, 28, "#ffd45f");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    heldKeys.add(key);
    if (event.repeat) return;

    if (screen === "title") {
      if (key === "enter" || key === " ") startRound();
    } else if (key === "r") {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => heldKeys.clear());

  let previousTime = null;
  let pending = 0;

  function frame(time) {
    // The cap keeps a backgrounded tab from fast-forwarding into a hit on return.
    if (previousTime !== null) pending += Math.min((time - previousTime) / 1000, 0.1);
    previousTime = time;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
