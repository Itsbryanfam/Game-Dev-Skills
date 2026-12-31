// Main loop: steer the ship left and right to dodge falling rocks, which come
// faster and more often the longer you survive, earning points until one hits.
(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const MAX_FRAME = 0.1;

  const SHIP = { halfWidth: 22, halfHeight: 20, y: HEIGHT - 40, speed: 420 };
  const ROCK = { minRadius: 14, maxRadius: 30, speedJitter: 0.12 };
  const FALL_SPEED = { start: 180, perSecond: 5, max: 600 };
  const SPAWN_INTERVAL = { start: 0.8, perSecond: -0.007, min: 0.2 };
  const POINTS_PER_SECOND = 10;

  const LEFT_KEYS = ["arrowleft", "a"];
  const RIGHT_KEYS = ["arrowright", "d"];
  const START_KEYS = ["enter", " "];

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");
  const heldKeys = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnTimer = 0;
  let pendingTime = 0;
  let lastFrameTime = null;

  window.getPlayer = () => ({ x: shipX, y: SHIP.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    steps = 0;
    spawnTimer = SPAWN_INTERVAL.start;
    pendingTime = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function ramp({ start, perSecond, min = -Infinity, max = Infinity }, seconds) {
    return Math.min(max, Math.max(min, start + perSecond * seconds));
  }

  function createRock(seconds) {
    const radius = ROCK.minRadius + Math.random() * (ROCK.maxRadius - ROCK.minRadius);
    const jitter = 1 + (Math.random() * 2 - 1) * ROCK.speedJitter;
    const corners = 10;
    return {
      // Centers may sit on the very edge so the corners of the screen are not safe spots.
      x: Math.random() * WIDTH,
      y: -radius * 1.2,
      radius,
      speed: ramp(FALL_SPEED, seconds) * jitter,
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
      outline: Array.from({ length: corners }, (_, i) => {
        const direction = (i / corners) * Math.PI * 2;
        const reach = radius * (0.88 + Math.random() * 0.24);
        return { x: Math.cos(direction) * reach, y: Math.sin(direction) * reach };
      }),
    };
  }

  function shipCorners() {
    return [
      { x: shipX, y: SHIP.y - SHIP.halfHeight },
      { x: shipX + SHIP.halfWidth, y: SHIP.y + SHIP.halfHeight },
      { x: shipX - SHIP.halfWidth, y: SHIP.y + SHIP.halfHeight },
    ];
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
  }

  function touchesShip(rock) {
    const corners = shipCorners();
    const edges = corners.map((corner, i) => [corner, corners[(i + 1) % corners.length]]);
    const inside = edges.every(
      ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0,
    );
    return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) <= rock.radius);
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function updateStars() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
  }

  function updateRound() {
    steps += 1;
    const seconds = steps * STEP;

    const direction = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    shipX = Math.max(
      SHIP.halfWidth,
      Math.min(WIDTH - SHIP.halfWidth, shipX + direction * SHIP.speed * STEP),
    );

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      rocks.push(createRock(seconds));
      spawnTimer += ramp(SPAWN_INTERVAL, seconds);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.2 < HEIGHT);

    setPoints(Math.floor((steps * POINTS_PER_SECOND) / 60));

    if (rocks.some(touchesShip)) endRound();
  }

  function tracePolygon(corners) {
    context.beginPath();
    corners.forEach(({ x, y }, i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.closePath();
  }

  function drawShip() {
    if (state === "playing") {
      context.fillStyle = "#ffb03a";
      tracePolygon([
        { x: shipX - 9, y: SHIP.y + SHIP.halfHeight },
        { x: shipX + 9, y: SHIP.y + SHIP.halfHeight },
        { x: shipX, y: SHIP.y + SHIP.halfHeight + 8 + Math.random() * 8 },
      ]);
      context.fill();
    }
    context.fillStyle = state === "over" ? "#ff5d5d" : "#5ce1ff";
    tracePolygon(shipCorners());
    context.fill();
    context.fillStyle = "#05070f";
    context.beginPath();
    context.arc(shipX, SHIP.y + 4, 5, 0, Math.PI * 2);
    context.fill();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    tracePolygon(rock.outline);
    context.fillStyle = "#8d7b6c";
    context.fill();
    context.strokeStyle = "#c9b8a6";
    context.lineWidth = 2;
    context.stroke();
    context.restore();
  }

  function drawText(text, x, y, size, color = "#ffffff", align = "center") {
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function draw() {
    context.fillStyle = "#05070f";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#6c7799";
    for (const star of stars) context.fillRect(star.x, star.y, 2, 2);

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 180, 72, "#5ce1ff");
      drawText("Dodge the falling rocks for as long as you can", WIDTH / 2, 260, 24);
      drawText("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 305, 20, "#aab4d4");
      drawText("Press Enter or Space to start", WIDTH / 2, 380, 28, "#ffd45c");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      drawText(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");
      return;
    }

    context.fillStyle = "rgba(5, 7, 15, 0.75)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff5d5d");
    drawText(`Points: ${points}`, WIDTH / 2, 275, 36);
    drawText("Press R to play again", WIDTH / 2, 355, 28, "#ffd45c");
  }

  function frame(time) {
    if (lastFrameTime !== null) {
      pendingTime += Math.min(MAX_FRAME, (time - lastFrameTime) / 1000);
    }
    lastFrameTime = time;

    while (pendingTime >= STEP) {
      pendingTime -= STEP;
      if (state !== "over") updateStars();
      if (state === "playing") updateRound();
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const key = event.key.toLowerCase();
    const isStartKey = START_KEYS.includes(key);
    if (!isStartKey && key !== "r" && !LEFT_KEYS.includes(key) && !RIGHT_KEYS.includes(key)) return;

    event.preventDefault();
    heldKeys.add(key);
    if (event.repeat) return;

    if (key === "r" || (isStartKey && state === "title")) startRound();
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
