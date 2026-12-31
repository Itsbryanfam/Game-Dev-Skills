(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;
  const SHIP_SPEED = 440;
  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 20;
  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -22], [SHIP_HALF_WIDTH, 16], [0, 8], [-SHIP_HALF_WIDTH, 16]];
  const POINTS_PER_SECOND = 10;
  const FIRST_ROCK_DELAY = 0.5;
  const AIMED_ROCK_CHANCE = 0.25;
  const DIRECTION_BY_KEY = { arrowleft: -1, a: -1, arrowright: 1, d: 1 };
  const START_KEYS = ["enter", " "];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");
  const heldKeys = new Map();
  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 24,
  }));
  const ship = { x: WIDTH / 2, y: SHIP_Y };

  let mode = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;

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
    mode = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    mode = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  // Both curves keep rising for the whole round but level off at a playable limit.
  function fallSpeed(time) {
    return 180 + 420 * (time / (time + 45));
  }

  function spawnInterval(time) {
    return 0.18 + 0.62 * (30 / (time + 30));
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    const aimed = Math.random() < AIMED_ROCK_CHANCE;
    const x = aimed ? ship.x : Math.random() * WIDTH;
    const corners = 10;
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed: fallSpeed(elapsed) * (0.9 + Math.random() * 0.2),
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.86 + Math.random() * 0.14);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.92;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const a = SHIP_SHAPE[i];
      const b = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, a, b) <= reach) return true;
      if (a[1] > py !== b[1] > py && px < a[0] + ((py - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) {
        inside = !inside;
      }
    }
    return inside;
  }

  function moveDirection() {
    const directions = new Set(heldKeys.values());
    return (directions.has(1) ? 1 : 0) - (directions.has(-1) ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (mode !== "playing") return;

    elapsed += dt;
    ship.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + moveDirection() * SHIP_SPEED * dt),
    );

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

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(hitsShip)) endRound();
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    for (const [x, y] of shape) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    tracePolygon(SHIP_SHAPE);
    ctx.fillStyle = mode === "over" ? "#ff5a4f" : "#5ee6ff";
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

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56628a";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    rocks.forEach(drawRock);
    drawShip();

    if (mode === "title") {
      drawText("ROCK DODGE", 160, 72, "#5ee6ff");
      drawText("Dodge the falling rocks. Survive to score.", 240, 22);
      drawText("Move: \u2190 \u2192 or A D     Restart: R", 290, 22, "#aab4d4");
      drawText("Press Enter or Space to start", 370, 28, "#ffd866");
    } else if (mode === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#fff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 180, 64, "#ff5a4f");
      drawText(`Points: ${points}`, 272, 40);
      drawText("Press R to play again", 364, 28, "#ffd866");
    }
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key in DIRECTION_BY_KEY) {
      heldKeys.set(event.code || key, DIRECTION_BY_KEY[key]);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (START_KEYS.includes(key)) {
      if (!event.repeat && mode === "title") startRound();
    } else {
      return;
    }
    event.preventDefault();
  }

  function onKeyUp(event) {
    heldKeys.delete(event.code || event.key.toLowerCase());
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => heldKeys.clear());

  let previousTime = null;
  let pending = 0;

  function frame(time) {
    if (previousTime !== null) {
      pending += Math.min(MAX_FRAME, (time - previousTime) / 1000);
    }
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
