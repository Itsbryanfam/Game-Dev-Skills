// Main loop: steer the ship to dodge falling rocks, score by surviving, and try again after a hit.
"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const MAX_FRAME_TIME = 0.1;

  const SHIP_SPEED = 430;
  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_HALF_HEIGHT = 20;

  const POINTS_PER_SECOND = 10;
  // Seconds over which difficulty closes most of the gap to its limit.
  const RAMP_TIME = 45;
  const FALL_SPEED = { start: 180, limit: 560 };
  const SPAWN_INTERVAL = { start: 0.8, limit: 0.2 };
  const ROCK_RADIUS = { min: 14, max: 34 };
  // Every nth rock drops on the ship's position, so standing still is never safe.
  const AIMED_ROCK_EVERY = 4;

  const LEFT_KEYS = ["arrowleft", "a"];
  const RIGHT_KEYS = ["arrowright", "d"];

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");
  const heldKeys = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  let mode = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let points = 0;
  let survivedSteps = 0;
  let spawnCountdown = 0;
  let spawnCount = 0;

  function logEvent(name, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    mode = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    survivedSteps = 0;
    spawnCountdown = SPAWN_INTERVAL.start;
    spawnCount = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    mode = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function ramp(range, seconds) {
    return range.limit + (range.start - range.limit) * Math.exp(-seconds / RAMP_TIME);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function spawnRock(seconds) {
    spawnCount += 1;
    const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    const aimed = spawnCount % AIMED_ROCK_EVERY === 0;
    const x = aimed ? shipX : randomBetween(radius, WIDTH - radius);
    const corners = 11;
    rocks.push({
      x: clamp(x, radius, WIDTH - radius),
      y: -radius,
      radius,
      speed: ramp(FALL_SPEED, seconds) * randomBetween(0.9, 1.1),
      angle: 0,
      spin: randomBetween(-1.5, 1.5),
      shape: Array.from({ length: corners }, (_, i) => {
        const direction = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.85, 1.05);
        return [Math.cos(direction) * reach, Math.sin(direction) * reach];
      }),
    });
  }

  function shipHull() {
    return [
      [shipX, SHIP_Y - SHIP_HALF_HEIGHT],
      [shipX + SHIP_HALF_WIDTH, SHIP_Y + SHIP_HALF_HEIGHT],
      [shipX - SHIP_HALF_WIDTH, SHIP_Y + SHIP_HALF_HEIGHT],
    ];
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function rockHitsShip(rock) {
    const hull = shipHull();
    const edges = hull.map((corner, i) => [corner, hull[(i + 1) % hull.length]]);
    // Hull corners run clockwise on screen, so an inside point is on the same side of every edge.
    const inside = edges.every(([[ax, ay], [bx, by]]) =>
      (bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) >= 0);
    // Slightly forgiving, to match the jagged outline.
    const reach = rock.radius * 0.9;
    return inside || edges.some(([a, b]) => distanceToSegment(rock.x, rock.y, a, b) < reach);
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    if (mode !== "playing") return;

    const steer = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    shipX = clamp(shipX + steer * SHIP_SPEED * STEP, SHIP_HALF_WIDTH, WIDTH - SHIP_HALF_WIDTH);

    survivedSteps += 1;
    const seconds = survivedSteps * STEP;

    spawnCountdown -= STEP;
    if (spawnCountdown <= 0) {
      spawnRock(seconds);
      spawnCountdown += ramp(SPAWN_INTERVAL, seconds);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(rockHitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor((survivedSteps * POINTS_PER_SECOND) / 60));
  }

  function tracePolygon(corners) {
    context.beginPath();
    for (const [x, y] of corners) context.lineTo(x, y);
    context.closePath();
  }

  function drawShip() {
    if (mode === "playing") {
      context.fillStyle = "#ffab40";
      tracePolygon([
        [shipX - 7, SHIP_Y + SHIP_HALF_HEIGHT],
        [shipX + 7, SHIP_Y + SHIP_HALF_HEIGHT],
        [shipX, SHIP_Y + SHIP_HALF_HEIGHT + 8 + Math.random() * 8],
      ]);
      context.fill();
    }
    context.fillStyle = mode === "over" ? "#ff5252" : "#4dd0e1";
    tracePolygon(shipHull());
    context.fill();
    context.fillStyle = "#0b1026";
    context.beginPath();
    context.arc(shipX, SHIP_Y + 4, 5, 0, Math.PI * 2);
    context.fill();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    context.fillStyle = "#8d7b6c";
    context.strokeStyle = "#c9b8a6";
    context.lineWidth = 2;
    tracePolygon(rock.shape);
    context.fill();
    context.stroke();
    context.restore();
  }

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function draw() {
    context.fillStyle = "#0b1026";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#7e8bb8";
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);

    if (mode === "title") {
      drawText("ROCK DODGE", 170, 80, "#4dd0e1");
      drawText("Dodge the falling rocks. Survive to score.", 250, 24);
      drawText("Move: Left / Right or A / D      Restart: R", 300, 20, "#aab4d8");
      drawText("Press Enter or Space to start", 380, 28, "#ffd54f");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (mode === "playing") {
      drawText(`Points: ${points}`, 30, 24, "#fff", 20, "left");
      return;
    }

    context.fillStyle = "rgba(0, 0, 0, 0.6)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", 190, 72, "#ff5252");
    drawText(`Points: ${points}`, 280, 40);
    drawText("Press R to play again", 360, 28, "#ffd54f");
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if ([...LEFT_KEYS, ...RIGHT_KEYS, "r", "enter", " "].includes(key)) {
      event.preventDefault();
    }
    heldKeys.add(key);
    if (event.repeat) return;
    if (key === "r" || (mode === "title" && (key === "enter" || key === " "))) {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
  // Key releases are not delivered to an unfocused window.
  window.addEventListener("blur", () => heldKeys.clear());

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  let previousTime = performance.now();
  let pendingTime = 0;

  function frame(time) {
    pendingTime += clamp((time - previousTime) / 1000, 0, MAX_FRAME_TIME);
    previousTime = time;
    while (pendingTime >= STEP) {
      update();
      pendingTime -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
