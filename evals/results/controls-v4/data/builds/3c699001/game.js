"use strict";
(() => {
  const W = 960;
  const H = 540;
  const INPUT_DELAY_MS = 400;
  const RAMP_SECONDS = 1.5;
  const MAX_SPEED = 420;
  const ACCEL = MAX_SPEED / RAMP_SECONDS;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_Y = 494;
  const SHIP_HALF_WIDTH = 24;
  // Circles approximating the drawn hull, relative to the ship's position.
  const HULL = [[0, -12, 7], [0, 3, 12], [-15, 10, 8], [15, 10, 8]];
  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "Enter", "NumpadEnter", "Space", "KeyR"]);

  const ctx = document.getElementById("screen").getContext("2d");
  const ship = { x: W / 2, y: SHIP_Y, vx: 0 };
  const queue = [];
  const held = new Set();
  const down = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let overAt = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function enqueue(code, pressed) {
    const at = performance.now();
    queue.push({ code, pressed, at, due: at + INPUT_DELAY_MS });
  }

  function codeOf(event) {
    if (event.code) return event.code;
    if (event.key === " ") return "Space";
    return event.key.length === 1 ? "Key" + event.key.toUpperCase() : event.key;
  }

  window.addEventListener("keydown", (event) => {
    const code = codeOf(event);
    if (!GAME_KEYS.has(code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || down.has(code)) return;
    down.add(code);
    enqueue(code, true);
  });

  window.addEventListener("keyup", (event) => {
    const code = codeOf(event);
    if (down.delete(code)) enqueue(code, false);
  });

  // Keyup never arrives for keys let go while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const code of down) enqueue(code, false);
    down.clear();
  });

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    ship.x = W / 2;
    ship.vx = 0;
    log("start");
  }

  function apply({ code, pressed, at }) {
    if (!pressed) {
      held.delete(code);
      return;
    }
    held.add(code);
    if (code === "KeyR") {
      if (state !== "title") startRound();
    } else if (code === "Enter" || code === "NumpadEnter" || code === "Space") {
      // A press made before the crash must not skip the game-over screen.
      if (state === "title" || (state === "over" && at > overAt)) startRound();
    }
  }

  function direction() {
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    return Number(right) - Number(left);
  }

  function moveShip(dt) {
    const target = direction() * MAX_SPEED;
    const change = ACCEL * dt;
    ship.vx += Math.max(-change, Math.min(change, target - ship.vx));
    ship.x += ship.vx * dt;
    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  // 0 at the start of a round, approaching 1 as it goes on.
  function difficulty() {
    return 1 - Math.exp(-elapsed / 60);
  }

  function spawnRock() {
    const d = difficulty();
    const r = 14 + Math.random() * 20;
    // Some rocks aim near the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed ? ship.x + (Math.random() - 0.5) * 80 : Math.random() * W;
    const sides = 9;
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed: (150 + 330 * d) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.22),
    });
    spawnIn = (1.0 - 0.72 * d) * (0.75 + Math.random() * 0.5);
  }

  function collides(rock) {
    return HULL.some(([dx, dy, r]) => Math.hypot(rock.x - ship.x - dx, rock.y - ship.y - dy) < rock.r * 0.92 + r);
  }

  function update(dt) {
    for (const star of stars) star.y = (star.y + star.s * 14 * dt) % H;
    if (state !== "playing") return;

    moveShip(dt);
    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    if (rocks.some(collides)) {
      state = "over";
      overAt = performance.now();
      ship.vx = 0;
      log("hit");
      log("game_over", { points });
      return;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function polygon(pointsList, fill) {
    ctx.beginPath();
    pointsList.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    const thrust = state === "playing" ? direction() : 0;
    if (thrust) {
      const flicker = 14 + Math.random() * 10;
      const side = -thrust;
      polygon([[side * 20, 4], [side * (22 + flicker), 10], [side * 20, 16]], "#ffb347");
    }
    ctx.rotate((ship.vx / MAX_SPEED) * 0.12);
    polygon([[0, -22], [10, 2], [24, 18], [8, 13], [-8, 13], [-24, 18], [-10, 2]], state === "over" ? "#ff5d5d" : "#6ee7ff");
    polygon([[0, -10], [5, 4], [-5, 4]], "#0b2a44");
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    const outline = rock.shape.map((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      return [Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k];
    });
    polygon(outline, "#9a7b66");
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d6b89c";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#6f5647";
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color = "#eef4ff", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0f22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8fa3cf";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", 150, 72, "#6ee7ff");
      text("Dodge the falling rocks. Survive to score.", 230, 24);
      text("Move: \u2190 \u2192 or A / D      Restart: R", 290, 22, "#b7c5e6");
      text("Your ship is heavy and slow to respond. Plan ahead.", 325, 20, "#ffcf7a");
      text("Press Enter or Space to start", 400, 28);
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    text(`Points: ${points}`, 28, 24, "#eef4ff", 20, "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(4, 6, 16, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 190, 64, "#ff7b7b");
      text(`Points: ${points}`, 270, 36);
      text("Press R, Enter or Space to play again", 350, 24, "#b7c5e6");
    }
  }

  let last = performance.now();
  let pending = 0;

  function frame() {
    const now = performance.now();
    pending += Math.min((now - last) / 1000, 0.25);
    last = now;
    while (pending >= STEP) {
      pending -= STEP;
      const stepEnd = now - pending * 1000;
      while (queue.length && queue[0].due <= stepEnd) apply(queue.shift());
      update(STEP);
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
