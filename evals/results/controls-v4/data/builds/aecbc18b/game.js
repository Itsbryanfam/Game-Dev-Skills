"use strict";

// Main loop: steer the ship to dodge falling rocks, scoring for every moment
// survived while they speed up, until one hits; then play again.
(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME_TIME = 0.25;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const SHIP = { halfWidth: 18, halfHeight: 20, speed: 420, y: HEIGHT - 40 };
  const ROCK = {
    minRadius: 14,
    maxRadius: 32,
    startSpeed: 190,
    endSpeed: 540,
    startInterval: 0.8,
    endInterval: 0.22,
    speedJitter: 0.12,
  };

  const LEFT_KEYS = ["arrowleft", "a"];
  const RIGHT_KEYS = ["arrowright", "d"];
  const START_KEYS = ["enter", " "];
  const RESTART_KEY = "r";

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const heldKeys = new Set();
  const ship = { x: WIDTH / 2, y: SHIP.y };
  let rocks = [];
  let state = "title";
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;

  function logEvent(name, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = ROCK.startInterval;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function lerp(from, to, t) {
    return from + (to - from) * t;
  }

  function spawnRock() {
    const difficulty = Math.min(elapsed / RAMP_SECONDS, 1);
    const radius = lerp(ROCK.minRadius, ROCK.maxRadius, Math.random());
    const jitter = 1 + (Math.random() * 2 - 1) * ROCK.speedJitter;
    const corners = 10;

    rocks.push({
      // Centres may sit on the screen edge so that hugging a wall is not safe.
      x: Math.random() * WIDTH,
      y: -radius,
      radius,
      speed: lerp(ROCK.startSpeed, ROCK.endSpeed, difficulty) * jitter,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() * 2 - 1) * 2,
      outline: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * lerp(0.85, 1.1, Math.random());
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });

    spawnTimer += lerp(ROCK.startInterval, ROCK.endInterval, difficulty);
  }

  function distanceToSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }

  function shipCorners() {
    return [
      { x: ship.x, y: ship.y - SHIP.halfHeight },
      { x: ship.x + SHIP.halfWidth, y: ship.y + SHIP.halfHeight },
      { x: ship.x - SHIP.halfWidth, y: ship.y + SHIP.halfHeight },
    ];
  }

  function hitsShip(rock) {
    const corners = shipCorners();
    const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
    // Corners run clockwise on screen, so inside means right of every edge.
    const inside = edges.every(
      ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0
    );
    return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) <= rock.radius * 0.92);
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function update(dt) {
    if (state !== "playing") return;

    const direction = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    const nextX = ship.x + direction * SHIP.speed * dt;
    ship.x = Math.max(SHIP.halfWidth, Math.min(WIDTH - SHIP.halfWidth, nextX));

    spawnTimer -= dt;
    if (spawnTimer <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }

    elapsed += dt;
    // The epsilon keeps accumulated float error from delaying a point by a step.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
    ctx.closePath();
  }

  function drawBackground() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6b7699";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);
  }

  function drawShip() {
    tracePolygon(shipCorners());
    ctx.fillStyle = state === "over" ? "#ff5a4e" : "#5ce1e6";
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(ship.x, ship.y + 4, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRocks() {
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d0bba6";
    ctx.lineWidth = 2;
    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      tracePolygon(rock.outline);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawText(text, x, y, size, color = "#ffffff", align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  }

  function render() {
    drawBackground();
    drawRocks();
    drawShip();

    if (state === "playing") {
      drawText(`Points ${points}`, 20, 28, 24, "#ffffff", "left");
    } else if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#5ce1e6");
      drawText("Dodge the falling rocks", WIDTH / 2, 250, 24);
      drawText("Move: Left / Right or A / D    Restart: R", WIDTH / 2, 295, 20, "#aab4d4");
      drawText("Press Enter or Space to start", WIDTH / 2, 380, 28, "#ffd166");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff5a4e");
      drawText(`Points ${points}`, WIDTH / 2, 275, 36);
      drawText("Press R to play again", WIDTH / 2, 370, 28, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();

    if (LEFT_KEYS.includes(key) || RIGHT_KEYS.includes(key)) {
      heldKeys.add(key);
    } else if (key === RESTART_KEY) {
      if (!event.repeat) startRound();
    } else if (START_KEYS.includes(key)) {
      if (state === "title" && !event.repeat) startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.key.toLowerCase());
  });

  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => heldKeys.clear());

  let lastTime = null;
  let unsimulated = 0;

  function frame(time) {
    if (lastTime !== null) {
      unsimulated += Math.min((time - lastTime) / 1000, MAX_FRAME_TIME);
    }
    lastTime = time;
    while (unsimulated >= STEP) {
      update(STEP);
      unsimulated -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
