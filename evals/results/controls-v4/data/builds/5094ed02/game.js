(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;

  // Weighty controls: every press and release takes effect this long after it happens.
  const INPUT_DELAY_MS = 400;
  const RAMP_SECONDS = 1.5;
  const MAX_SPEED = 420;
  const ACCEL = MAX_SPEED / RAMP_SECONDS;

  const SHIP_Y = HEIGHT - 48;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HIT_RADIUS = 16;
  const POINTS_PER_SECOND = 10;

  const KEY_ACTIONS = {
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    Enter: "start",
    NumpadEnter: "start",
    Space: "start",
    KeyR: "restart",
  };

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y, vx: 0 };
  const inputQueue = [];
  const physicalKeys = new Set();
  const activeKeys = new Set();

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let simTime = performance.now();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function queueInput(code, down) {
    inputQueue.push({ code, down, due: performance.now() + INPUT_DELAY_MS });
  }

  window.addEventListener("keydown", (event) => {
    if (!KEY_ACTIONS[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || physicalKeys.has(event.code)) return;
    physicalKeys.add(event.code);
    queueInput(event.code, true);
  });

  window.addEventListener("keyup", (event) => {
    if (!physicalKeys.delete(event.code)) return;
    event.preventDefault();
    queueInput(event.code, false);
  });

  // Key releases are lost while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const code of physicalKeys) queueInput(code, false);
    physicalKeys.clear();
  });

  function applyInput({ code, down }) {
    if (!down) {
      activeKeys.delete(code);
      return;
    }
    activeKeys.add(code);
    const action = KEY_ACTIONS[code];
    if (action === "restart" || (action === "start" && state === "title")) {
      startRound();
    }
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.8;
    ship.x = WIDTH / 2;
    ship.vx = 0;
    telemetry("start");
  }

  function heldDirection() {
    let left = false;
    let right = false;
    for (const code of activeKeys) {
      if (KEY_ACTIONS[code] === "left") left = true;
      if (KEY_ACTIONS[code] === "right") right = true;
    }
    return Number(right) - Number(left);
  }

  function moveShip(dt) {
    const target = heldDirection() * MAX_SPEED;
    const change = ACCEL * dt;
    ship.vx += Math.max(-change, Math.min(change, target - ship.vx));
    ship.x += ship.vx * dt;

    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 20;
    // Some rocks fall on the ship's current position so that sitting still is never safe.
    const x = Math.random() < 0.25
      ? Math.max(radius, Math.min(WIDTH - radius, ship.x))
      : radius + Math.random() * (WIDTH - radius * 2);
    const baseSpeed = Math.min(400, 160 + elapsed * 4);
    const sides = 9;

    rocks.push({
      x,
      y: -radius,
      radius,
      speed: baseSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.8 + Math.random() * 0.25);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function endRound() {
    state = "over";
    ship.vx = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    moveShip(dt);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.28, 0.95 - elapsed * 0.011);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.hypot(rock.x - ship.x, rock.y - ship.y) < rock.radius * 0.9 + SHIP_HIT_RADIUS) {
        endRound();
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    const thrust = heldDirection();
    if (state === "playing" && thrust !== 0) {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-thrust * 18, 4);
      ctx.lineTo(-thrust * (32 + Math.random() * 8), 10);
      ctx.lineTo(-thrust * 18, 14);
      ctx.fill();
    }

    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#6ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 8);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, -4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b7a4";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x, y] of rock.shape) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#53608f";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
    ctx.fillRect(160, 100, WIDTH - 320, 300);

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 170, 72, "#6ee7ff");
      text("Dodge the falling rocks for as long as you can.", WIDTH / 2, 240, 22, "#d5dcf5");
      text("Move: \u2190 \u2192 or A / D     Restart: R", WIDTH / 2, 280, 22, "#d5dcf5");
      text("The ship is heavy: it answers late and drifts. Plan ahead.", WIDTH / 2, 320, 20, "#ffb347");
      text("Press Enter or Space to start", WIDTH / 2, 370, 28, "#ffffff");
    } else {
      text("GAME OVER", WIDTH / 2, 180, 64, "#ff5d5d");
      text(`Points: ${points}`, WIDTH / 2, 265, 40, "#ffffff");
      text("Press R to play again", WIDTH / 2, 345, 28, "#d5dcf5");
    }
  }

  function frame() {
    const now = performance.now();
    // After a stall (such as a hidden tab), drop the missed time instead of replaying it.
    if (now - simTime > 250) simTime = now - 250;

    while (simTime + STEP * 1000 <= now) {
      simTime += STEP * 1000;
      while (inputQueue.length && inputQueue[0].due <= simTime) {
        applyInput(inputQueue.shift());
      }
      update(STEP);
    }

    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
