// Main loop: steer left and right to dodge falling rocks, scoring while you survive, until one hits you.
(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME_TIME = 0.1;
  const POINTS_PER_SECOND = 10;

  const SHIP_SPEED = 460;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_Y = HEIGHT - 40;
  // Hit circles relative to the ship's centre, kept just inside the drawn outline.
  const SHIP_HITBOX = [
    { dy: -9, radius: 6 },
    { dy: 6, radius: 12 },
  ];

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 32;
  const FIRST_ROCK_DELAY = 0.6;

  const LEFT_KEYS = ["ArrowLeft", "KeyA", "a"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD", "d"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space", " "];
  const RESTART_KEYS = ["KeyR", "r"];

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const heldKeys = new Map();

  let state = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;
  let previousTime = null;
  let pendingTime = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function logTelemetry(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logTelemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    pendingTime = 0;
    logTelemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logTelemetry("hit");
    logTelemetry("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function fallSpeed(time) {
    return Math.min(180 + time * 6, 540);
  }

  function spawnInterval(time) {
    return Math.max(0.8 - time * 0.01, 0.22);
  }

  function spawnRock() {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const corners = 10;
    rocks.push({
      // Spawning slightly past the edges stops the corners from being safe spots.
      x: randomBetween(-ROCK_MIN_RADIUS, WIDTH + ROCK_MIN_RADIUS),
      y: -radius * 1.1,
      radius,
      speed: fallSpeed(elapsed) * randomBetween(0.85, 1.15),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
      outline: Array.from({ length: corners }, (_, i) => {
        const angle = (i / corners) * Math.PI * 2;
        const distance = radius * randomBetween(0.9, 1.1);
        return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
      }),
    });
  }

  function keyNames(event) {
    return [event.code, event.key.length === 1 ? event.key.toLowerCase() : event.key];
  }

  function heldKeyId(event) {
    const [code, key] = keyNames(event);
    return code || key;
  }

  function isHeld(keys) {
    for (const names of heldKeys.values()) {
      if (names.some((name) => keys.includes(name))) return true;
    }
    return false;
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some((circle) =>
      Math.hypot(rock.x - shipX, rock.y - (SHIP_Y + circle.dy)) < rock.radius * 0.93 + circle.radius
    );
  }

  function update(dt) {
    elapsed += dt;

    const direction = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    shipX = Math.min(Math.max(shipX + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH), WIDTH - SHIP_HALF_WIDTH);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval(elapsed);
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

    // The tolerance keeps accumulated floating-point error from delaying a point by one step.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function drawText(text, x, y, size, color, align = "center") {
    context.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillText(text, x, y);
  }

  function tracePolygon(vertices) {
    context.beginPath();
    for (const vertex of vertices) context.lineTo(vertex.x, vertex.y);
    context.closePath();
  }

  function drawBackground() {
    context.fillStyle = "#0b1020";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#5b678f";
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);
  }

  function drawShip() {
    context.save();
    context.translate(shipX, SHIP_Y);
    context.fillStyle = "#4de1ff";
    tracePolygon([
      { x: 0, y: -20 },
      { x: SHIP_HALF_WIDTH, y: 18 },
      { x: 0, y: 11 },
      { x: -SHIP_HALF_WIDTH, y: 18 },
    ]);
    context.fill();
    context.fillStyle = "#0b1020";
    context.beginPath();
    context.arc(0, 0, 4, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    context.fillStyle = "#8d7b6c";
    context.strokeStyle = "#d9c7b3";
    context.lineWidth = 2;
    tracePolygon(rock.outline);
    context.fill();
    context.stroke();
    context.restore();
  }

  function dimScreen() {
    context.fillStyle = "rgba(5, 8, 18, 0.7)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    drawBackground();
    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 22, "#c5cde6");
      drawText("Move: Left / Right or A / D     Restart: R", WIDTH / 2, 290, 20, "#8d99c0");
      drawText("Press Enter or Space to start", WIDTH / 2, 370, 26, "#ffd166");
    } else if (state === "playing") {
      drawText(`Points ${points}`, 20, 28, 24, "#ffffff", "left");
    } else {
      dimScreen();
      drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff6b6b");
      drawText(`Points ${points}`, WIDTH / 2, 270, 36, "#ffffff");
      drawText("Press R to play again", WIDTH / 2, 360, 26, "#ffd166");
    }
  }

  function frame(time) {
    if (previousTime !== null && state === "playing") {
      // Capped so that returning to a background tab does not skip the rocks ahead.
      pendingTime += Math.min(Math.max((time - previousTime) / 1000, 0), MAX_FRAME_TIME);
      while (pendingTime >= STEP && state === "playing") {
        update(STEP);
        pendingTime -= STEP;
      }
    }
    previousTime = time;
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const names = keyNames(event);
    const matches = (keys) => names.some((name) => keys.includes(name));

    if (matches(LEFT_KEYS) || matches(RIGHT_KEYS)) {
      heldKeys.set(heldKeyId(event), names);
    } else if (matches(RESTART_KEYS)) {
      if (!event.repeat) startRound();
    } else if (matches(START_KEYS)) {
      if (!event.repeat && state === "title") startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(heldKeyId(event));
  });

  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
