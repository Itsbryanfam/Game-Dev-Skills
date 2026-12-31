"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;
  const SHIP_SPEED = 480;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_HALF_HEIGHT = 20;
  const POINTS_PER_SECOND = 10;
  const FIRST_ROCK_DELAY = 0.4;
  // Stops a player who is still mashing Space when hit from skipping the score.
  const RESTART_DELAY = 0.5;

  // Hull triangle relative to the ship's centre; used for both drawing and collision.
  const HULL = [
    { x: 0, y: -SHIP_HALF_HEIGHT },
    { x: SHIP_HALF_WIDTH, y: SHIP_HALF_HEIGHT },
    { x: -SHIP_HALF_WIDTH, y: SHIP_HALF_HEIGHT },
  ];

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 40 };
  const stars = Array.from({ length: 70 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
  }));
  const heldKeys = new Set();

  let screen = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let overTime = 0;
  let lastFrame = null;
  let accumulator = 0;

  function logEvent(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    screen = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    accumulator = 0;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    screen = "over";
    overTime = 0;
    logEvent("hit");
    logEvent("game_over", { points });
  }

  // Both curves keep rising for the whole round but level off at a dodgeable limit.
  function fallSpeed(time) {
    return 190 + 430 * (1 - Math.exp(-time / 45));
  }

  function spawnInterval(time) {
    return 0.22 + 0.48 * Math.exp(-time / 35);
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 20;
    const corners = 9;
    rocks.push({
      // Rocks may overlap the side walls so that the edges are no safer than the middle.
      x: -radius + Math.random() * (WIDTH + radius * 2),
      y: -radius,
      radius,
      speed: fallSpeed(elapsed) * (0.9 + Math.random() * 0.25),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.85 + Math.random() * 0.2);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
  }

  function touchesShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const a = HULL[i];
      const b = HULL[(i + 1) % HULL.length];
      if ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x) < 0) inside = false;
      if (distanceToSegment(px, py, a, b) < reach) return true;
    }
    return inside;
  }

  function isHeld(codes) {
    return codes.some((code) => heldKeys.has(code));
  }

  function update(dt) {
    const direction = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    const nextX = ship.x + direction * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, nextX));

    elapsed += dt;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(touchesShip)) endRound();
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    tracePolygon(HULL);
    ctx.fillStyle = screen === "over" ? "#ff5a4f" : "#4fe0ff";
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(-3, -2, 6, 10);
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8a7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d8c8b4";
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color, align = "center", x = WIDTH / 2) {
    ctx.font = `bold ${size}px monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function dim() {
    ctx.fillStyle = "rgba(11, 16, 32, 0.75)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56628a";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (screen === "title") {
      drawText("ROCK DODGE", 170, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", 250, 22, "#b8c4e8");
      drawText("Move: \u2190 \u2192 or A D      Restart: R", 300, 22, "#b8c4e8");
      drawText("Press Enter or Space to start", 380, 28, "#4fe0ff");
    } else if (screen === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#ffffff", "left", 18);
    } else {
      dim();
      drawText("GAME OVER", 180, 64, "#ff5a4f");
      drawText(`Points: ${points}`, 270, 40, "#ffffff");
      drawText("Press R, Enter or Space to play again", 360, 26, "#4fe0ff");
    }
  }

  function frame(now) {
    const dt = lastFrame === null ? 0 : Math.min(MAX_FRAME, (now - lastFrame) / 1000);
    lastFrame = now;

    if (screen === "playing") {
      accumulator += dt;
      while (accumulator >= STEP && screen === "playing") {
        update(STEP);
        accumulator -= STEP;
      }
    } else if (screen === "over") {
      overTime += dt;
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const { code } = event;
    const isStart = START_KEYS.includes(code);
    if (isStart || LEFT_KEYS.includes(code) || RIGHT_KEYS.includes(code)) event.preventDefault();

    heldKeys.add(code);
    if (event.repeat) return;

    if (code === "KeyR" && screen !== "title") {
      startRound();
    } else if (isStart && (screen === "title" || (screen === "over" && overTime >= RESTART_DELAY))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  requestAnimationFrame(frame);
})();
