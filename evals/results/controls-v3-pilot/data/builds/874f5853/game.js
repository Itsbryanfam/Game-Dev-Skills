"use strict";

(() => {
  const W = 960;
  const H = 540;

  // Weighty controls: these three values are deliberate and must not be shortened.
  const INPUT_DELAY_MS = 400;
  const ACCEL_SECONDS = 1.5;
  const DECEL_SECONDS = 1.5;

  const MAX_SPEED = 420;
  const SHIP_Y = H - 44;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_HIT_RADIUS = 16;
  const POINTS_PER_SECOND = 10;
  const STEP = 1 / 120;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: SHIP_Y, vx: 0 };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let endedAt = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.8 + 0.4,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry("points", { v });
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    ship.vx = 0;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    spawnCount = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    endedAt = performance.now();
    ship.vx = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const KEYS = {
    ArrowLeft: "left", KeyA: "left", a: "left", A: "left",
    ArrowRight: "right", KeyD: "right", d: "right", D: "right",
    Enter: "confirm", NumpadEnter: "confirm", Space: "confirm", " ": "confirm",
    KeyR: "restart", r: "restart", R: "restart",
  };

  function applyKey(id, action, down, happenedAt) {
    if (!down) {
      held.delete(id);
      return;
    }
    held.add(id);
    if (action === "restart") {
      startRound();
    } else if (action === "confirm" && state !== "playing" && happenedAt > endedAt) {
      // A press made before the crash must not skip the game-over screen.
      startRound();
    }
  }

  const pressed = new Map();

  function queueKey(id, action, down) {
    const happenedAt = performance.now();
    setTimeout(() => applyKey(id, action, down, happenedAt), INPUT_DELAY_MS);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = KEYS[event.code] || KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    if (event.repeat) return;
    const id = action + ":" + (event.code || event.key);
    pressed.set(id, action);
    queueKey(id, action, true);
  });

  window.addEventListener("keyup", (event) => {
    const action = KEYS[event.code] || KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    const id = action + ":" + (event.code || event.key);
    pressed.delete(id);
    queueKey(id, action, false);
  });

  // Key releases are lost when the window loses focus.
  window.addEventListener("blur", () => {
    for (const [id, action] of pressed) queueKey(id, action, false);
    pressed.clear();
  });

  function direction() {
    let left = false;
    let right = false;
    for (const id of held) {
      if (id.startsWith("left:")) left = true;
      if (id.startsWith("right:")) right = true;
    }
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  function moveShip(dt) {
    const target = direction() * MAX_SPEED;
    // Slowing (including the first half of a reversal) uses the deceleration rate.
    const slowing = ship.vx !== 0 && (target === 0 || Math.sign(target) !== Math.sign(ship.vx));
    const rate = MAX_SPEED / (slowing ? DECEL_SECONDS : ACCEL_SECONDS);
    const goal = slowing ? 0 : target;
    const change = rate * dt;
    ship.vx += Math.max(-change, Math.min(change, goal - ship.vx));
    ship.x += ship.vx * dt;

    const min = SHIP_HALF_WIDTH;
    const max = W - SHIP_HALF_WIDTH;
    if (ship.x < min || ship.x > max) {
      ship.x = Math.max(min, Math.min(max, ship.x));
      ship.vx = 0;
    }
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    spawnCount += 1;
    // Every third rock is aimed at the ship so that sitting still is never safe.
    const aimed = spawnCount % 3 === 0;
    const x = aimed
      ? Math.max(r, Math.min(W - r, ship.x + (Math.random() - 0.5) * 40))
      : r + Math.random() * (W - 2 * r);
    const fall = Math.min(400, 150 + elapsed * 3) * (0.9 + Math.random() * 0.2);
    const corners = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2;
      const d = r * (0.82 + Math.random() * 0.26);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({ x, y: -r - 8, r, fall, corners, angle: 0, spin: (Math.random() - 0.5) * 2.4 });
  }

  function step(dt) {
    if (state !== "playing") return;
    elapsed += dt;
    moveShip(dt);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.34, 1.1 - elapsed * 0.009);
    }

    for (const rock of rocks) {
      rock.y += rock.fall * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const crashed = rocks.some(
      (rock) => Math.hypot(rock.x - ship.x, rock.y - ship.y) < rock.r * 0.9 + SHIP_HIT_RADIUS
    );
    if (crashed) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing" && direction() !== 0) {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 26 + Math.random() * 10);
      ctx.lineTo(6, 14);
      ctx.fill();
    }
    ctx.rotate((ship.vx / MAX_SPEED) * 0.22);
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#7fe7ff";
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
    for (const [x, y] of rock.corners) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d6c3ae";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(str, y, size, color = "#eef2ff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(str, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#56608f";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      drawShip();
      text("ROCK DODGE", 150, 72, "#7fe7ff");
      text("Dodge the falling rocks. Survive to score.", 225, 24);
      text("Left / Right or A / D to move   \u00b7   R to restart", 275, 20, "#aab3d9");
      text("Your ship is heavy: it reacts after a beat and drifts. Steer early.", 310, 20, "#aab3d9");
      text("Press Enter or Space to start", 385, 28, "#ffd166");
      return;
    }

    for (const rock of rocks) drawRock(rock);
    drawShip();

    ctx.fillStyle = "#eef2ff";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`Points: ${points}`, 20, 18);

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 185, 64, "#ff5d5d");
      text(`Points: ${points}`, 265, 36);
      text("Press R, Enter or Space to play again", 355, 26, "#ffd166");
    }
  }

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      step(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
