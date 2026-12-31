// Main loop: steer the ship left and right to dodge ever faster, ever more frequent
// falling rocks, earning points for survival until one hits, then play again.
"use strict";

(() => {
  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;

  const STEP = 1 / 60;
  const MAX_FRAME_TIME = 0.1;
  const STEPS_PER_POINT = 6;

  const SHIP_SPEED = 420;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_HALF_HEIGHT = 20;
  const SHIP_Y = HEIGHT - 40;

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 32;
  const ROCK_START_SPEED = 180;
  const ROCK_SPEED_GAIN = 6;
  const ROCK_MAX_SPEED = 540;
  const SPAWN_START_INTERVAL = 0.8;
  const SPAWN_INTERVAL_DROP = 0.01;
  const SPAWN_MIN_INTERVAL = 0.22;
  // Some rocks drop straight at the ship so that no spot, edges included, is safe to sit in.
  const AIMED_ROCK_CHANCE = 0.25;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const RESTART_KEY = "KeyR";

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const heldKeys = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let state = "title";
  let points = 0;
  let roundSteps = 0;
  let spawnTimer = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    roundSteps = 0;
    spawnTimer = SPAWN_START_INTERVAL;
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

  function spawnRock(elapsed) {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const targetX = Math.random() < AIMED_ROCK_CHANCE ? ship.x : randomBetween(0, WIDTH);
    const speed = Math.min(ROCK_MAX_SPEED, ROCK_START_SPEED + ROCK_SPEED_GAIN * elapsed);
    const corners = 9;

    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, targetX)),
      y: -radius,
      radius,
      speed: speed * randomBetween(0.9, 1.1),
      angle: 0,
      spin: randomBetween(-2, 2),
      outline: Array.from({ length: corners }, (_, i) => {
        const direction = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.85, 1.05);
        return { x: Math.cos(direction) * reach, y: Math.sin(direction) * reach };
      }),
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
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
  }

  function hitsShip(rock) {
    const corners = shipCorners();
    let inside = true;
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      if (distanceToSegment(rock, a, b) < rock.radius * 0.92) return true;
      if ((b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) < 0) inside = false;
    }
    return inside;
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function update() {
    if (state !== "playing") return;

    const direction = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    ship.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + direction * SHIP_SPEED * STEP),
    );

    roundSteps += 1;
    const elapsed = roundSteps * STEP;

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(elapsed);
      spawnTimer += Math.max(
        SPAWN_MIN_INTERVAL,
        SPAWN_START_INTERVAL - SPAWN_INTERVAL_DROP * elapsed,
      );
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    setPoints(Math.floor(roundSteps / STEPS_PER_POINT));

    if (rocks.some(hitsShip)) endRound();
  }

  function fillPolygon(corners, color) {
    ctx.beginPath();
    for (const corner of corners) ctx.lineTo(corner.x, corner.y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawText(text, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawShip() {
    fillPolygon(shipCorners(), state === "over" ? "#ff5c5c" : "#5ce1ff");
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(ship.x, ship.y + 4, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    fillPolygon(rock.outline, "#a08a75");
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d8c3a8";
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56607f";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", 160, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", 240, 22, "#b8c2e0");
      drawText("Move: Left / Right or A / D    Restart: R", 290, 20, "#b8c2e0");
      drawText("Press Enter or Space to start", 370, 26, "#ffd166");
      return;
    }

    drawText(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 180, 64, "#ff5c5c");
      drawText(`Points: ${points}`, 270, 36, "#ffffff");
      drawText("Press R to play again", 360, 26, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const { code } = event;
    const isMove = LEFT_KEYS.includes(code) || RIGHT_KEYS.includes(code);
    if (!isMove && !START_KEYS.includes(code) && code !== RESTART_KEY) return;

    event.preventDefault();
    if (isMove) heldKeys.add(code);
    if (event.repeat) return;

    if (code === RESTART_KEY || (state === "title" && START_KEYS.includes(code))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  let previousTime = null;
  let pendingTime = 0;

  function frame(time) {
    if (previousTime !== null) {
      pendingTime += Math.min(MAX_FRAME_TIME, (time - previousTime) / 1000);
    }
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
