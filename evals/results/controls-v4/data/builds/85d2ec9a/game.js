"use strict";

// Main loop: steer the ship to dodge falling rocks, score for as long as you survive, then try again.
(() => {
  const WIDTH = 960;
  const HEIGHT = 540;

  const STEPS_PER_SECOND = 120;
  const STEP = 1 / STEPS_PER_SECOND;
  const MAX_FRAME_TIME = 0.25;
  const STEPS_PER_POINT = 12;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_Y = HEIGHT - 40;
  // Outline relative to the ship's centre, used for both drawing and collision.
  const SHIP_OUTLINE = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 18 },
    { x: 0, y: 10 },
    { x: -SHIP_HALF_WIDTH, y: 18 },
  ];

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  const ROCK_START_SPEED = 190;
  const ROCK_SPEED_GAIN = 6;
  const ROCK_MAX_SPEED = 620;
  const SPAWN_START_INTERVAL = 0.8;
  const SPAWN_MIN_INTERVAL = 0.2;
  const SPAWN_RAMP_SECONDS = 40;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const RESTART_KEY = "KeyR";

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const heldKeys = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let scene = "title";
  let points = 0;
  let steps = 0;
  let spawnTimer = 0;
  let accumulator = 0;
  let lastFrameTime = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    scene = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    steps = 0;
    spawnTimer = SPAWN_START_INTERVAL;
    accumulator = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    scene = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock(elapsed) {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const baseSpeed = ROCK_START_SPEED + ROCK_SPEED_GAIN * elapsed;
    const corners = 11;
    rocks.push({
      // Rocks may hang off either side so the screen edges are no safer than the middle.
      x: randomBetween(-radius / 2, WIDTH + radius / 2),
      y: -radius,
      radius,
      speed: Math.min(ROCK_MAX_SPEED, baseSpeed * randomBetween(0.9, 1.1)),
      angle: 0,
      spin: randomBetween(-1.5, 1.5),
      outline: Array.from({ length: corners }, (_, i) => {
        const direction = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.85, 1.1);
        return { x: Math.cos(direction) * reach, y: Math.sin(direction) * reach };
      }),
    });
  }

  function spawnInterval(elapsed) {
    const fade = Math.exp(-elapsed / SPAWN_RAMP_SECONDS);
    return SPAWN_MIN_INTERVAL + (SPAWN_START_INTERVAL - SPAWN_MIN_INTERVAL) * fade;
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function isInsidePolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if (a.y > point.y !== b.y > point.y &&
          point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function hitsShip(rock) {
    const centre = { x: rock.x - ship.x, y: rock.y - ship.y };
    if (isInsidePolygon(centre, SHIP_OUTLINE)) return true;
    return SHIP_OUTLINE.some((corner, i) => {
      const next = SHIP_OUTLINE[(i + 1) % SHIP_OUTLINE.length];
      return distanceToSegment(centre, corner, next) < rock.radius * 0.93;
    });
  }

  function direction() {
    const left = LEFT_KEYS.some((key) => heldKeys.has(key));
    const right = RIGHT_KEYS.some((key) => heldKeys.has(key));
    return Number(right) - Number(left);
  }

  function update() {
    steps += 1;
    const elapsed = steps * STEP;

    ship.x += direction() * SHIP_SPEED * STEP;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(elapsed);
      spawnTimer += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function tracePolygon(corners) {
    context.beginPath();
    for (const corner of corners) context.lineTo(corner.x, corner.y);
    context.closePath();
  }

  function drawShip() {
    context.save();
    context.translate(ship.x, ship.y);
    tracePolygon(SHIP_OUTLINE);
    context.fillStyle = scene === "over" ? "#ff5a4d" : "#5ee6ff";
    context.fill();
    context.restore();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    tracePolygon(rock.outline);
    context.fillStyle = "#8d7b6c";
    context.strokeStyle = "#d3c2b0";
    context.lineWidth = 2;
    context.fill();
    context.stroke();
    context.restore();
  }

  function drawText(text, y, size, color = "#fff") {
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, WIDTH / 2, y);
  }

  function draw() {
    context.fillStyle = "#0b0e1a";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#6f7ba6";
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (scene === "title") {
      drawText("ROCK DODGE", 170, 72, "#ffd166");
      drawText("Left / Right or A / D to move", 270, 24);
      drawText("R restarts the round", 306, 24);
      drawText("Press Enter or Space to start", 380, 28, "#5ee6ff");
    } else if (scene === "playing") {
      context.font = "bold 24px system-ui, sans-serif";
      context.textAlign = "left";
      context.textBaseline = "top";
      context.fillStyle = "#fff";
      context.fillText(`Points: ${points}`, 16, 14);
    } else {
      context.fillStyle = "rgba(0, 0, 0, 0.6)";
      context.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 190, 64, "#ff5a4d");
      drawText(`Points: ${points}`, 275, 36);
      drawText("Press R to play again", 360, 28, "#5ee6ff");
    }
  }

  function frame(time) {
    if (lastFrameTime !== null && scene === "playing") {
      accumulator += Math.min(MAX_FRAME_TIME, Math.max(0, time - lastFrameTime) / 1000);
      while (accumulator >= STEP && scene === "playing") {
        update();
        accumulator -= STEP;
      }
    }
    lastFrameTime = time;
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R and Alt+Left alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (LEFT_KEYS.includes(code) || RIGHT_KEYS.includes(code)) {
      event.preventDefault();
      heldKeys.add(code);
    } else if (START_KEYS.includes(code)) {
      event.preventDefault();
      if (scene === "title" && !event.repeat) startRound();
    } else if (code === RESTART_KEY && !event.repeat) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
