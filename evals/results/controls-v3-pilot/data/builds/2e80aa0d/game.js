(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;

  const INPUT_DELAY_MS = 400;
  const ACCEL_SECONDS = 1.5;
  const DECEL_SECONDS = 1.5;

  const MAX_SPEED = 420;
  const ACCEL = MAX_SPEED / ACCEL_SECONDS;
  const DECEL = MAX_SPEED / DECEL_SECONDS;

  const STEP = 1 / 120;
  const STEP_MS = STEP * 1000;
  const MAX_CATCH_UP_MS = 250;
  const POINTS_PER_SECOND = 10;

  const SHIP_Y = HEIGHT - 48;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HIT_RADIUS = 15;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const GAME_KEYS = new Set([...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, "KeyR"]);

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    depth: 0.25 + Math.random() * 0.75,
  }));

  const ship = { x: WIDTH / 2, vx: 0 };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let gameOverAt = 0;
  let simTime = performance.now();

  const inputQueue = [];
  const physicallyDown = new Set();
  const held = new Set();

  window.getPlayer = () => ({ x: ship.x, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    ship.x = WIDTH / 2;
    ship.vx = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    gameOverAt = simTime;
    ship.vx = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function queueInput(code, down) {
    const at = performance.now();
    inputQueue.push({ code, down, at, due: at + INPUT_DELAY_MS });
  }

  function applyInput({ code, down, at }) {
    if (!down) {
      held.delete(code);
      return;
    }
    held.add(code);
    if (code === "KeyR") {
      if (state !== "title") startRound();
    } else if (START_KEYS.includes(code)) {
      // A press made before the crash must not skip the game-over screen.
      if (state === "title" || (state === "over" && at > gameOverAt)) startRound();
    }
  }

  window.addEventListener("keydown", (event) => {
    if (!GAME_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || physicallyDown.has(event.code)) return;
    physicallyDown.add(event.code);
    queueInput(event.code, true);
  });

  window.addEventListener("keyup", (event) => {
    if (!physicallyDown.delete(event.code)) return;
    event.preventDefault();
    queueInput(event.code, false);
  });

  // Key releases are not delivered to an unfocused window.
  window.addEventListener("blur", () => {
    for (const code of physicallyDown) queueInput(code, false);
    physicallyDown.clear();
  });

  function approach(value, target, amount) {
    return value < target ? Math.min(value + amount, target) : Math.max(value - amount, target);
  }

  function moveShip() {
    const direction =
      Number(RIGHT_KEYS.some((k) => held.has(k))) - Number(LEFT_KEYS.some((k) => held.has(k)));
    const speedingUp = direction !== 0 && direction * ship.vx >= 0;
    ship.vx = approach(ship.vx, direction * MAX_SPEED, (speedingUp ? ACCEL : DECEL) * STEP);
    ship.x += ship.vx * STEP;

    const min = SHIP_HALF_WIDTH;
    const max = WIDTH - SHIP_HALF_WIDTH;
    if (ship.x < min || ship.x > max) {
      ship.x = Math.min(Math.max(ship.x, min), max);
      ship.vx = 0;
    }
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 20;
    // Some rocks aim near the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed ? ship.x + (Math.random() - 0.5) * 80 : Math.random() * WIDTH;
    const fallSpeed = Math.min(150 + elapsed * 3.5, 420);
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: fallSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: 9 }, () => 0.8 + Math.random() * 0.25),
    });
  }

  function step() {
    for (const star of stars) {
      star.y = (star.y + star.depth * 30 * STEP) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += STEP;
    moveShip();

    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(1.2 - elapsed * 0.014, 0.32);
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
      const reach = rock.radius * 0.9 + SHIP_HIT_RADIUS;
      if (Math.hypot(rock.x - ship.x, rock.y - SHIP_Y) < reach) {
        endRound();
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, SHIP_Y);
    ctx.rotate((ship.vx / MAX_SPEED) * 0.2);

    if (state === "playing" && ship.vx !== 0) {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(7, 14);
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
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.radius * scale, Math.sin(a) * rock.radius * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b6a3";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#f4f6ff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#ffffff";
    for (const star of stars) {
      ctx.globalAlpha = star.depth * 0.6;
      ctx.fillRect(star.x, star.y, 2, 2);
    }
    ctx.globalAlpha = 1;

    if (state === "title") {
      drawShip();
      text("ROCK DODGE", 160, 72, "#6ee7ff");
      text("Move with \u2190 \u2192 or A D", 260, 24);
      text("Your ship is heavy. It answers late and drifts, so steer early.", 298, 20, "#aab3d6");
      text("Press Enter or Space to start", 370, 28, "#ffd166");
      text("R restarts the round", 410, 18, "#aab3d6");
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    ctx.fillStyle = "#f4f6ff";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`Points ${points}`, 16, 14);

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 190, 64, "#ff7b7b");
      text(`Points: ${points}`, 270, 36);
      text("Press R, Enter or Space to play again", 350, 24, "#ffd166");
    }
  }

  function frame() {
    const now = performance.now();
    simTime = Math.max(simTime, now - MAX_CATCH_UP_MS);
    while (simTime + STEP_MS <= now) {
      while (inputQueue.length && inputQueue[0].due <= simTime) {
        applyInput(inputQueue.shift());
      }
      step();
      simTime += STEP_MS;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
