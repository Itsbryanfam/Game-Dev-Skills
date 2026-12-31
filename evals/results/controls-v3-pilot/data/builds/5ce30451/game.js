(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_Y = 494;
  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  // Used for both drawing and collision, so what the player sees is what can be hit.
  const SHIP_HULL = [[0, -24], [SHIP_HALF_WIDTH, 16], [0, 8], [-SHIP_HALF_WIDTH, 16]];

  const POINTS_PER_SECOND = 10;
  const FIRST_ROCK_DELAY = 0.5;
  const AIMED_EVERY = 4;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const RESTART_KEY = "KeyR";

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
    speed: 12 + Math.random() * 30,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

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
    elapsed = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    spawnCount = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  // Both curves keep rising for the whole round but level off below the ship's limits.
  function rockSpeed(time) {
    return 190 + 390 * (1 - Math.exp(-time / 45));
  }

  function spawnInterval(time) {
    return 0.24 + 0.56 * Math.exp(-time / 35);
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = 16 + Math.random() * 18;
    // Aimed rocks stop the player from surviving by standing still.
    const aimed = spawnCount % AIMED_EVERY === 0;
    const x = aimed ? ship.x : Math.random() * WIDTH;
    const corners = 11;
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: rockSpeed(elapsed) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.88 + Math.random() * 0.18);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0), 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function insidePolygon(px, py, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[j];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    return inside;
  }

  function touchesShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.94;
    return insidePolygon(px, py, SHIP_HULL) || SHIP_HULL.some(
      (point, i) => distanceToSegment(px, py, point, SHIP_HULL[(i + 1) % SHIP_HULL.length]) < reach
    );
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;

    const direction = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    ship.x = Math.min(
      Math.max(ship.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH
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

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(polygon) {
    ctx.beginPath();
    for (const [x, y] of polygon) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffa62b";
      tracePolygon([[-7, 12], [0, 24 + Math.random() * 8], [7, 12]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5f" : "#4de1ff";
    tracePolygon(SHIP_HULL);
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(0, -3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d9c7b2";
    ctx.lineWidth = 2;
    tracePolygon(rock.shape);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#7f8bb3";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 244, 22, "#b8c2e6");
      drawText("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 284, 22, "#b8c2e6");
      drawText("Press Enter or Space to start", WIDTH / 2, 360, 28, "#4de1ff");
    } else if (state === "playing") {
      drawText(`Points: ${points}`, 20, 30, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5a5f");
      drawText(`Points: ${points}`, WIDTH / 2, 262, 36, "#ffffff");
      drawText("Press R to play again", WIDTH / 2, 350, 28, "#4de1ff");
    }
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    const isStart = START_KEYS.includes(code);
    const isMove = LEFT_KEYS.includes(code) || RIGHT_KEYS.includes(code);
    if (!isStart && !isMove && code !== RESTART_KEY) return;
    event.preventDefault();

    if (isMove) {
      heldKeys.add(code);
    } else if (!event.repeat && (code === RESTART_KEY || state === "title")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  let lastTime = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max(now - lastTime, 0) / 1000, MAX_FRAME);
    lastTime = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
