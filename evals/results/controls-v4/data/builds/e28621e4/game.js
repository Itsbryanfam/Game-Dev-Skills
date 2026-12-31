(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;

  const MAX_SPEED = 420;
  const SHIP_Y = HEIGHT - 48;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_RADIUS = 15;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  const ship = { x: WIDTH / 2, vx: 0 };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: ship.x, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    ship.vx = 0;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 1;
    spawnCount = 0;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    ship.vx = 0;
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const HANDLED = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "Enter", "NumpadEnter", "Space", "KeyR"]);

  // Every press and release takes effect INPUT_DELAY_MS late. Equal-delay
  // timers fire in the order they were set, so this is a FIFO queue.
  function queueKey(code, down) {
    setTimeout(() => applyKey(code, down), INPUT_DELAY_MS);
  }

  function applyKey(code, down) {
    if (!down) {
      held.delete(code);
      return;
    }
    held.add(code);
    if (code === "KeyR" && state !== "title") startRound();
    else if (state === "title" && (code === "Enter" || code === "NumpadEnter" || code === "Space")) startRound();
  }

  const physicallyDown = new Set();

  window.addEventListener("keydown", (event) => {
    if (!HANDLED.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat) return;
    physicallyDown.add(event.code);
    queueKey(event.code, true);
  });

  window.addEventListener("keyup", (event) => {
    if (!physicallyDown.delete(event.code)) return;
    event.preventDefault();
    queueKey(event.code, false);
  });

  // Keyup events are lost while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const code of physicallyDown) queueKey(code, false);
    physicallyDown.clear();
  });

  function moveShip(dt) {
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    const target = (Number(right) - Number(left)) * MAX_SPEED;

    // Braking (including the first half of a reversal) uses the deceleration
    // rate; building up speed uses the acceleration rate.
    const braking = ship.vx !== 0 && (target === 0 || Math.sign(target) !== Math.sign(ship.vx));
    const rate = MAX_SPEED / (braking ? DECEL_TIME : ACCEL_TIME);
    const goal = braking ? 0 : target;
    const previous = ship.vx;
    ship.vx += Math.max(-rate * dt, Math.min(rate * dt, goal - ship.vx));
    ship.x += ((previous + ship.vx) / 2) * dt;

    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function spawnRock(difficulty) {
    const radius = 16 + Math.random() * 20;
    spawnCount += 1;
    // Every third rock aims at the ship so that sitting still is never safe.
    const x = spawnCount % 3 === 0 ? ship.x : radius + Math.random() * (WIDTH - radius * 2);
    const speed = (140 + 260 * difficulty) * (0.9 + Math.random() * 0.2);
    const corners = Array.from({ length: 9 }, () => 0.8 + Math.random() * 0.25);
    rocks.push({
      x: Math.max(radius, Math.min(WIDTH - radius, x)),
      y: -radius,
      radius,
      speed,
      corners,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2,
    });
  }

  function update(dt) {
    for (const star of stars) star.y = (star.y + star.speed * dt) % HEIGHT;
    if (state !== "playing") return;

    elapsed += dt;
    const difficulty = Math.min(1, elapsed / RAMP_SECONDS);
    moveShip(dt);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(difficulty);
      spawnIn += 1.1 - 0.75 * difficulty;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    const struck = rocks.some(
      (rock) => Math.hypot(rock.x - ship.x, rock.y - SHIP_Y) < rock.radius * 0.9 + SHIP_RADIUS
    );
    if (struck) endRound();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, SHIP_Y);

    const thrust = ship.vx / MAX_SPEED;
    ctx.fillStyle = "#ff9d3c";
    ctx.beginPath();
    ctx.moveTo(-7, 12);
    ctx.lineTo(-thrust * 14, 26 + Math.random() * 7);
    ctx.lineTo(7, 12);
    ctx.fill();

    ctx.rotate(thrust * 0.22);
    ctx.fillStyle = "#6fe3ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.corners.forEach((scale, i) => {
      const a = (i / rock.corners.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.radius * scale, Math.sin(a) * rock.radius * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8a7768";
    ctx.strokeStyle = "#cbb8a6";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#eef3ff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1c";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56618c";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#6fe3ff");
      text("Left / Right or A / D to steer", 280, 24);
      text("The ship is heavy: controls respond late and it drifts. Plan ahead.", 318, 20, "#aab4d6");
      text("Press Enter or Space to start", 400, 28, "#ffd166");
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    text(`Points ${points}`, 28, 24, "#eef3ff", 20, "left");
    text("R restart", 28, 18, "#aab4d6", WIDTH - 20, "right");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 13, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 190, 64, "#ff6b6b");
      text(`Points: ${points}`, 275, 36);
      text(`Best: ${best}`, 318, 22, "#aab4d6");
      text("Press R to play again", 390, 28, "#ffd166");
    }
  }

  let last = performance.now();
  let accumulator = 0;

  function frame(now) {
    // Cap the catch-up so a backgrounded tab does not jump straight into a rock.
    accumulator += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
