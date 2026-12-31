// Main loop: steer the ship to dodge falling rocks, score for surviving, and replay after a hit.
"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const MAX_FRAME_TIME = 0.1;

  const SHIP_Y = 495;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_HALF_HEIGHT = 20;
  const SHIP_SPEED = 420;

  const RAMP_SECONDS = 90;
  const FALL_SPEED = { start: 180, end: 520 };
  const SPAWN_INTERVAL = { start: 0.75, end: 0.2 };
  const ROCK_RADIUS = { min: 14, max: 32 };
  const FIRST_SPAWN_DELAY = 0.5;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");
  const heldKeys = new Set();
  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
  }));

  let state = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnTimer = 0;
  let lastTime = null;
  let accumulator = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function logEvent(e, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    steps = 0;
    spawnTimer = FIRST_SPAWN_DELAY;
    accumulator = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function ramp({ start, end }) {
    const progress = Math.min(1, (steps * STEP) / RAMP_SECONDS);
    return start + (end - start) * progress;
  }

  function spawnRock() {
    const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    rocks.push({
      // Spawning partly off screen keeps the edges as dangerous as the middle.
      x: randomBetween(-radius / 2, WIDTH + radius / 2),
      y: -radius,
      radius,
      speed: ramp(FALL_SPEED) * randomBetween(0.85, 1.15),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-2, 2),
      shape: Array.from({ length: 10 }, () => randomBetween(0.92, 1.06)),
    });
  }

  function shipCorners() {
    return [
      { x: shipX, y: SHIP_Y - SHIP_HALF_HEIGHT },
      { x: shipX + SHIP_HALF_WIDTH, y: SHIP_Y + SHIP_HALF_HEIGHT },
      { x: shipX - SHIP_HALF_WIDTH, y: SHIP_Y + SHIP_HALF_HEIGHT },
    ];
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function touchesShip(rock) {
    const corners = shipCorners();
    const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
    // Corners run clockwise on screen, so an inside point is on the positive side of every edge.
    const inside = edges.every(
      ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0
    );
    return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) <= rock.radius);
  }

  function isHeld(codes) {
    return codes.some((code) => heldKeys.has(code));
  }

  function update() {
    const direction = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    shipX = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, shipX + direction * SHIP_SPEED * STEP)
    );

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += ramp(SPAWN_INTERVAL);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    steps += 1;
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function drawPolygon(corners, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const { x, y } of corners) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }

  function drawRock(rock) {
    const corners = rock.shape.map((scale, i) => {
      const angle = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      return {
        x: rock.x + Math.cos(angle) * rock.radius * scale,
        y: rock.y + Math.sin(angle) * rock.radius * scale,
      };
    });
    drawPolygon(corners, "#a68a6d");
  }

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56607f";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawPolygon(shipCorners(), state === "over" ? "#ff5d5d" : "#5de4ff");

    if (state === "title") {
      drawText("ROCK DODGE", 180, 72, "#ffd166");
      drawText("Left / Right or A / D to move", 280, 24);
      drawText("R restarts the round", 316, 24);
      drawText("Press Enter or Space to start", 390, 28, "#5de4ff");
    } else if (state === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#fff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 200, 64, "#ff5d5d");
      drawText(`Points: ${points}`, 280, 36);
      drawText("Press R to play again", 360, 28, "#5de4ff");
    }
  }

  function frame(time) {
    const elapsed = lastTime === null ? 0 : (time - lastTime) / 1000;
    lastTime = time;
    if (state === "playing") {
      accumulator += Math.min(elapsed, MAX_FRAME_TIME);
      while (accumulator >= STEP && state === "playing") {
        update();
        accumulator -= STEP;
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code, repeat } = event;
    if ([...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS].includes(code)) event.preventDefault();
    heldKeys.add(code);
    if (repeat) return;
    if (state === "title" && START_KEYS.includes(code)) startRound();
    else if (state !== "title" && code === "KeyR") startRound();
  });
  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
