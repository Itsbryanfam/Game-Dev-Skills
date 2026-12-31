// Main loop: steer the ship left and right to dodge falling rocks, scoring
// points for as long as you survive while the rocks come faster and more often.
(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const MAX_FRAME = 0.1;

  const SHIP_SPEED = 420;
  const SHIP_Y = HEIGHT - 42;
  const SHIP_HALF_WIDTH = 20;
  // Relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 18 },
    { x: -SHIP_HALF_WIDTH, y: 18 },
  ];

  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  const ROCK_SPEED = { start: 170, end: 500 };
  const SPAWN_INTERVAL = { start: 0.85, end: 0.22 };
  const ROCK_RADIUS = { min: 16, max: 36 };

  const KEY_ACTIONS = {
    ArrowLeft: "left",
    KeyA: "left",
    a: "left",
    ArrowRight: "right",
    KeyD: "right",
    d: "right",
    Enter: "start",
    NumpadEnter: "start",
    Space: "start",
    " ": "start",
    KeyR: "restart",
    r: "restart",
  };

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  // Keyed by physical key so that releasing one of two held keys keeps the other.
  const heldKeys = new Map();

  let screen = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;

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
    screen = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    screen = "gameOver";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function lerp(range, t) {
    return range.start + (range.end - range.start) * t;
  }

  function spawnRock(speed) {
    const radius = ROCK_RADIUS.min + Math.random() * (ROCK_RADIUS.max - ROCK_RADIUS.min);
    const corners = 9;
    rocks.push({
      // Spawning past both edges keeps the corners from being safe spots.
      x: -radius + Math.random() * (WIDTH + radius * 2),
      y: -radius,
      radius,
      speed: speed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.85 + Math.random() * 0.15);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function distanceToSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }

  function hitsShip(rock) {
    const center = { x: rock.x - shipX, y: rock.y - SHIP_Y };
    const reach = rock.radius * 0.92;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const a = SHIP_SHAPE[i];
      const b = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(center, a, b) <= reach) return true;
      if ((b.x - a.x) * (center.y - a.y) - (b.y - a.y) * (center.x - a.x) < 0) inside = false;
    }
    return inside;
  }

  function isHeld(action) {
    return [...heldKeys.values()].includes(action);
  }

  function update(dt) {
    if (screen !== "playing") return;

    const direction = Number(isHeld("right")) - Number(isHeld("left"));
    shipX = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, shipX + direction * SHIP_SPEED * dt),
    );

    const difficulty = Math.min(1, elapsed / RAMP_SECONDS);
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock(lerp(ROCK_SPEED, difficulty));
      spawnTimer += lerp(SPAWN_INTERVAL, difficulty);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }

    elapsed += dt;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    shape.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (screen === "playing") {
      ctx.fillStyle = "#ff9d2e";
      tracePolygon([{ x: -8, y: 18 }, { x: 0, y: 28 + Math.random() * 8 }, { x: 8, y: 18 }]);
      ctx.fill();
    }
    ctx.fillStyle = screen === "gameOver" ? "#ff5a5a" : "#5fd7ff";
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = "#0b1022";
    ctx.beginPath();
    ctx.arc(0, 3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b8a6";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, x, y, size, color = "#fff", align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1022";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c7598";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (screen === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 180, 72, "#5fd7ff");
      drawText("Press Enter or Space to start", WIDTH / 2, 280, 28);
      drawText("Move: \u2190 \u2192 or A D      Restart: R", WIDTH / 2, 330, 20, "#aab3d6");
    } else if (screen === "playing") {
      drawText(`Points: ${points}`, 20, 30, 24, "#fff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5a5a");
      drawText(`Points: ${points}`, WIDTH / 2, 265, 36);
      drawText("Press R, Enter or Space to play again", WIDTH / 2, 340, 24, "#aab3d6");
    }
  }

  function actionFor(event) {
    return KEY_ACTIONS[event.code] || KEY_ACTIONS[event.key.toLowerCase()] || KEY_ACTIONS[event.key];
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionFor(event);
    if (!action) return;
    event.preventDefault();

    if (action === "left" || action === "right") {
      heldKeys.set(event.code || event.key.toLowerCase(), action);
    } else if (!event.repeat) {
      if (action === "restart" || screen !== "playing") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => heldKeys.clear());

  let previousTime = null;
  let pending = 0;

  function frame(time) {
    if (previousTime !== null) pending += Math.min(MAX_FRAME, (time - previousTime) / 1000);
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
