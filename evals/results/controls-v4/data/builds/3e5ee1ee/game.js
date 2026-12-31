(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;
  const MAX_SPEED = 420;
  const ACCEL = MAX_SPEED / ACCEL_TIME;
  const DECEL = MAX_SPEED / DECEL_TIME;

  const SHIP_Y = 490;
  const SHIP_HALF_W = 22;
  const SHIP_HITBOX = { halfW: 15, top: -16, bottom: 14 };
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: WIDTH / 2, y: SHIP_Y, vx: 0 };
  let state = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let endedAt = 0;

  const inputQueue = [];
  const held = new Set();

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  const KEY_ALIASES = {
    ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight",
    KeyA: "KeyA", KeyD: "KeyD", KeyR: "KeyR",
    Enter: "Enter", NumpadEnter: "Enter", Space: "Space",
    a: "KeyA", A: "KeyA", d: "KeyD", D: "KeyD", r: "KeyR", R: "KeyR", " ": "Space",
  };

  const keyName = (ev) => KEY_ALIASES[ev.code] || KEY_ALIASES[ev.key];

  function enqueue(key, down) {
    const pressedAt = performance.now();
    inputQueue.push({ key, down, pressedAt, applyAt: pressedAt + INPUT_DELAY_MS });
  }

  const physicallyDown = new Set();

  window.addEventListener("keydown", (ev) => {
    const key = keyName(ev);
    if (!key || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    ev.preventDefault();
    if (ev.repeat || physicallyDown.has(key)) return;
    physicallyDown.add(key);
    enqueue(key, true);
  });

  window.addEventListener("keyup", (ev) => {
    const key = keyName(ev);
    if (!key || !physicallyDown.delete(key)) return;
    enqueue(key, false);
  });

  // Keyup never arrives for keys released while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const key of physicallyDown) enqueue(key, false);
    physicallyDown.clear();
  });

  function applyInput({ key, down, pressedAt }) {
    if (!down) {
      held.delete(key);
      return;
    }
    held.add(key);
    if (key === "KeyR") {
      if (state !== "title") startRound();
    } else if (key === "Enter" || key === "Space") {
      const pressedAfterRoundEnded = state === "over" && pressedAt > endedAt;
      if (state === "title" || pressedAfterRoundEnded) startRound();
    }
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.8;
    player.x = WIDTH / 2;
    player.vx = 0;
    points = 0;
    telemetry("start");
    telemetry("points", { v: points });
  }

  function endRound() {
    state = "over";
    endedAt = performance.now();
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => lerp(a, b, Math.random());

  function spawnRock() {
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const r = rand(14, 32);
    // Some rocks target the ship so that sitting still is never safe.
    const x = Math.random() < 0.3 ? player.x : rand(r, WIDTH - r);
    const sides = 9;
    rocks.push({
      x: Math.min(Math.max(x, r), WIDTH - r),
      y: -r,
      r,
      vy: lerp(150, 340, ramp) * rand(0.9, 1.1),
      angle: rand(0, Math.PI * 2),
      spin: rand(-1.5, 1.5),
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * rand(0.78, 1.08);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function hitsShip(rock) {
    const nearestX = Math.min(Math.max(rock.x, player.x - SHIP_HITBOX.halfW), player.x + SHIP_HITBOX.halfW);
    const nearestY = Math.min(Math.max(rock.y, player.y + SHIP_HITBOX.top), player.y + SHIP_HITBOX.bottom);
    return Math.hypot(rock.x - nearestX, rock.y - nearestY) < rock.r * 0.85;
  }

  function moveShip(dt) {
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    const dir = (right ? 1 : 0) - (left ? 1 : 0);

    if (dir === 0) {
      player.vx = Math.sign(player.vx) * Math.max(Math.abs(player.vx) - DECEL * dt, 0);
    } else if (player.vx * dir < 0) {
      // Reversing has to shed the old momentum before building new speed.
      player.vx += dir * DECEL * dt;
    } else {
      player.vx = dir * Math.min(Math.abs(player.vx) + ACCEL * dt, MAX_SPEED);
    }

    player.x += player.vx * dt;
    const clamped = Math.min(Math.max(player.x, SHIP_HALF_W), WIDTH - SHIP_HALF_W);
    if (clamped !== player.x) {
      player.x = clamped;
      player.vx = 0;
    }
  }

  function update(dt) {
    if (state !== "playing") return;
    moveShip(dt);
    elapsed += dt;

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += lerp(1.0, 0.36, Math.min(elapsed / RAMP_SECONDS, 1)) * rand(0.8, 1.2);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    if (rocks.some(hitsShip)) endRound();
  }

  const stars = Array.from({ length: 90 }, () => ({
    x: rand(0, WIDTH), y: rand(0, HEIGHT), size: rand(1, 2.4), speed: rand(8, 40),
  }));

  function drawStars(dt) {
    ctx.fillStyle = "#6b739c";
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate((player.vx / MAX_SPEED) * 0.18);
    if (state === "playing") {
      ctx.fillStyle = "#ff9d3c";
      ctx.beginPath();
      ctx.moveTo(-8, 14);
      ctx.lineTo(0, 24 + Math.random() * 10);
      ctx.lineTo(8, 14);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee6ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_W, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_W, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRocks() {
    ctx.fillStyle = "#8d7b6a";
    ctx.strokeStyle = "#cdb9a3";
    ctx.lineWidth = 2;
    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      ctx.beginPath();
      for (const [x, y] of rock.shape) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function text(value, x, y, size, color = "#eef1ff", align = "center") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  function draw(dt) {
    ctx.fillStyle = "#0b0e1c";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawStars(dt);
    drawRocks();
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 150, 72, "#5ee6ff");
      text("Press Enter or Space to start", WIDTH / 2, 250, 28);
      text("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 310, 22, "#aab2d5");
      text("Your ship is heavy. Controls respond after a short delay, so steer early.", WIDTH / 2, 350, 20, "#ffcf6b");
      return;
    }

    text(`Points: ${points}`, 20, 28, 24, "#eef1ff", "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 13, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 180, 64, "#ff5d5d");
      text(`Points: ${points}`, WIDTH / 2, 265, 36);
      text("Press R, Enter or Space to play again", WIDTH / 2, 345, 24, "#aab2d5");
    }
  }

  let simTime = performance.now();
  let lastFrame = simTime;

  function frame() {
    const now = performance.now();
    // After a stall (such as a hidden tab), resume instead of fast-forwarding.
    if (now - simTime > 250) simTime = now - 250;
    while (simTime + STEP * 1000 <= now) {
      simTime += STEP * 1000;
      while (inputQueue.length && inputQueue[0].applyAt <= simTime) applyInput(inputQueue.shift());
      update(STEP);
    }
    draw(Math.min((now - lastFrame) / 1000, 0.05));
    lastFrame = now;
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
