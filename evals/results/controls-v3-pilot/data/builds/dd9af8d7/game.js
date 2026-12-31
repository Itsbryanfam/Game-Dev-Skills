(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;

  const INPUT_DELAY_MS = 400;
  const ACCEL_SECONDS = 1.5;
  const DECEL_SECONDS = 1.5;
  const MAX_SPEED = 420;

  const SHIP_Y = HEIGHT - 48;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  const MAX_STEP = 1 / 120;
  const MAX_FRAME_MS = 250;

  const GAME_KEYS = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    Enter: "start", NumpadEnter: "start", Space: "start",
    KeyR: "restart",
  };

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y, vx: 0 };
  const held = new Set(); // direction keys, as of INPUT_DELAY_MS ago
  const pressed = new Set(); // keys physically down right now
  const queue = [];

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let simTime = performance.now();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 30,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function enqueue(code, down) {
    queue.push({ code, down, due: performance.now() + INPUT_DELAY_MS });
  }

  window.addEventListener("keydown", (event) => {
    if (!GAME_KEYS[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || pressed.has(event.code)) return;
    pressed.add(event.code);
    enqueue(event.code, true);
  });

  window.addEventListener("keyup", (event) => {
    if (!pressed.delete(event.code)) return;
    event.preventDefault();
    enqueue(event.code, false);
  });

  // Keyup never arrives for keys let go while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const code of pressed) enqueue(code, false);
    pressed.clear();
  });

  function applyInput({ code, down }) {
    const action = GAME_KEYS[code];
    if (action === "left" || action === "right") {
      if (down) held.add(code);
      else held.delete(code);
    } else if (down) {
      if (action === "start" && state === "title") startRound();
      if (action === "restart" && state !== "title") startRound();
    }
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    ship.x = WIDTH / 2;
    ship.vx = 0;
    log("start");
    log("points", { v: 0 });
  }

  function direction() {
    let left = 0;
    let right = 0;
    for (const code of held) {
      if (GAME_KEYS[code] === "left") left = 1;
      else right = 1;
    }
    return right - left;
  }

  function moveShip(dt) {
    const target = direction() * MAX_SPEED;
    const speedingUp = target !== 0 && ship.vx * target >= 0;
    const rate = MAX_SPEED / (speedingUp ? ACCEL_SECONDS : DECEL_SECONDS);
    const before = ship.vx;
    ship.vx += Math.max(-rate * dt, Math.min(rate * dt, target - ship.vx));
    ship.x += ((before + ship.vx) / 2) * dt;
    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks target the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed ? ship.x : r + Math.random() * (WIDTH - 2 * r);
    const fall = Math.min(340, 130 + elapsed * 3.5) * (0.9 + Math.random() * 0.2);
    rocks.push({
      x: Math.max(r, Math.min(WIDTH - r, x)),
      y: -r,
      r,
      vy: fall,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: 10 }, () => 0.8 + Math.random() * 0.25),
    });
  }

  function touchesShip(rock) {
    const hull = [
      { x: ship.x, y: ship.y - 12, r: 8 },
      { x: ship.x - 11, y: ship.y + 7, r: 10 },
      { x: ship.x + 11, y: ship.y + 7, r: 10 },
    ];
    return hull.some((c) => Math.hypot(rock.x - c.x, rock.y - c.y) < rock.r * 0.9 + c.r);
  }

  function step(dt) {
    for (const star of stars) star.y = (star.y + star.speed * dt) % HEIGHT;
    if (state !== "playing") return;

    elapsed += dt;
    moveShip(dt);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.32, 1.1 - elapsed * 0.013);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(touchesShip)) {
      state = "over";
      best = Math.max(best, points);
      log("hit");
      log("game_over", { points });
    }
  }

  function advanceTo(time) {
    let remaining = (time - simTime) / 1000;
    while (remaining > 0) {
      const dt = Math.min(MAX_STEP, remaining);
      step(dt);
      remaining -= dt;
    }
    simTime = Math.max(simTime, time);
  }

  function frame() {
    const now = performance.now();
    // After a stall (such as a hidden tab), skip the lost time instead of replaying it.
    if (now - simTime > MAX_FRAME_MS) simTime = now - MAX_FRAME_MS;
    while (queue.length && queue[0].due <= now) {
      const input = queue.shift();
      advanceTo(input.due);
      applyInput(input);
    }
    advanceTo(now);
    draw();
    requestAnimationFrame(frame);
  }

  function text(value, x, y, size, color = "#e8eefc", align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function polygon(points_, fill) {
    ctx.beginPath();
    points_.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawShip() {
    const { x, y } = ship;
    const dir = state === "playing" ? direction() : 0;
    const flicker = 6 + Math.random() * 6;
    if (dir !== 0) {
      const tail = x - dir * 20;
      polygon([[tail, y + 2], [tail - dir * (10 + flicker), y + 8], [tail, y + 14]], "#ffb347");
    }
    polygon([[x - 6, y + 16], [x, y + 16 + flicker], [x + 6, y + 16]], "#ff7a3d");
    polygon([[x, y - 22], [x + SHIP_HALF_WIDTH, y + 16], [x, y + 9], [x - SHIP_HALF_WIDTH, y + 16]], "#5ad1ff");
    polygon([[x, y - 10], [x + 6, y + 4], [x - 6, y + 4]], "#eafaff");
  }

  function drawRock(rock) {
    const corners = rock.shape.map((scale, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      return [rock.x + Math.cos(a) * rock.r * scale, rock.y + Math.sin(a) * rock.r * scale];
    });
    polygon(corners, "#8d7b6a");
    ctx.strokeStyle = "#c9b49c";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function draw() {
    ctx.fillStyle = "#0a0e1c";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#7f8bb0";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 150, 72, "#5ad1ff");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 230, 24);
      text("← → or A D to steer    R to restart", WIDTH / 2, 275, 20, "#aab6d6");
      text("Your ship is heavy: commands lag and it drifts, so plan ahead.", WIDTH / 2, 310, 20, "#ffb347");
      text("Press Enter or Space to start", WIDTH / 2, 380, 28);
      return;
    }

    text(`Points ${points}`, 20, 28, 24, "#e8eefc", "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 185, 64, "#ff6b6b");
      text(`Points: ${points}`, WIDTH / 2, 265, 36);
      text(`Best: ${best}`, WIDTH / 2, 310, 22, "#aab6d6");
      text("Press R to play again", WIDTH / 2, 380, 28);
    }
  }

  requestAnimationFrame(frame);
})();
