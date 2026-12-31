(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const INPUT_DELAY = 0.4;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;
  const MAX_SPEED = 420;
  const STEP = 1 / 120;
  const SHIP_HALF_W = 20;
  const SHIP_Y = H - 40;
  const SHIP_SHAPE = [[0, -20], [SHIP_HALF_W, 16], [0, 8], [-SHIP_HALF_W, 16]];
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
  }));

  const queue = [];
  const physicallyDown = new Set();
  const applied = new Set();

  let state = "title";
  let ship = { x: W / 2, y: SHIP_Y, vx: 0 };
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let simTime = performance.now() / 1000;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  const HANDLED = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);

  function enqueue(code, down) {
    queue.push({ at: performance.now() / 1000 + INPUT_DELAY, code, down });
  }

  window.addEventListener("keydown", (ev) => {
    if (!HANDLED.has(ev.code) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    ev.preventDefault();
    if (ev.repeat) return;
    physicallyDown.add(ev.code);
    enqueue(ev.code, true);
  });

  window.addEventListener("keyup", (ev) => {
    if (!physicallyDown.delete(ev.code)) return;
    ev.preventDefault();
    enqueue(ev.code, false);
  });

  // A keyup that happens while the window is unfocused is never delivered.
  window.addEventListener("blur", () => {
    for (const code of physicallyDown) enqueue(code, false);
    physicallyDown.clear();
  });

  function applyKey({ code, down }) {
    if (!down) {
      applied.delete(code);
      return;
    }
    applied.add(code);
    if (code === "KeyR") startRound();
    else if (state === "title" && (code === "Enter" || code === "NumpadEnter" || code === "Space")) startRound();
  }

  function startRound() {
    const hadPoints = points !== 0;
    state = "playing";
    ship = { x: W / 2, y: SHIP_Y, vx: 0 };
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    spawnCount = 0;
    log("start");
    if (hadPoints) log("points", { v: 0 });
  }

  function spawnRock(difficulty) {
    const r = 14 + Math.random() * 18;
    spawnCount++;
    // Every third rock drops on the ship so that sitting still is never safe.
    const x = spawnCount % 3 === 0 ? ship.x : r + Math.random() * (W - 2 * r);
    const verts = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const k = r * (0.82 + Math.random() * 0.22);
      return [Math.cos(a) * k, Math.sin(a) * k];
    });
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      verts,
      vy: (140 + 240 * difficulty) * (0.9 + Math.random() * 0.2),
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const radius = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const a = SHIP_SHAPE[i];
      const b = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, a, b) <= radius) return true;
      if (a[1] > py !== b[1] > py && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }

  function moveShip(dt) {
    const left = applied.has("ArrowLeft") || applied.has("KeyA");
    const right = applied.has("ArrowRight") || applied.has("KeyD");
    const dir = Number(right) - Number(left);
    const target = dir * MAX_SPEED;
    const braking = dir === 0 || ship.vx * dir < 0;
    const rate = MAX_SPEED / (braking ? DECEL_TIME : ACCEL_TIME);
    const limit = braking ? 0 : target;
    if (ship.vx < limit) ship.vx = Math.min(limit, ship.vx + rate * dt);
    else if (ship.vx > limit) ship.vx = Math.max(limit, ship.vx - rate * dt);

    ship.x += ship.vx * dt;
    const clamped = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function step(dt) {
    if (state !== "playing") return;
    elapsed += dt;
    moveShip(dt);

    const difficulty = Math.min(1, elapsed / RAMP_SECONDS);
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(difficulty);
      spawnIn += 1.1 - 0.75 * difficulty;
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    if (rocks.some(touchesShip)) {
      state = "over";
      log("hit");
      log("game_over", { points });
    }
  }

  function polygon(x, y, angle, verts, fill, stroke) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    verts.forEach(([vx, vy], i) => (i ? ctx.lineTo(vx, vy) : ctx.moveTo(vx, vy)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#e8ecff", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#5a6394";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    for (const rock of rocks) polygon(rock.x, rock.y, rock.angle, rock.verts, "#7d6b5d", "#c2ab96");
    if (state !== "title") {
      polygon(ship.x, ship.y, 0, SHIP_SHAPE, state === "over" ? "#e8553d" : "#43d9e8", "#dffcff");
    }

    if (state === "playing") {
      text(`Points: ${points}`, 28, 22, "#e8ecff", 18, "left");
    } else if (state === "title") {
      text("ROCK DODGE", 170, 72, "#43d9e8");
      text("Steer with \u2190 \u2192 or A D. The ship is heavy, so plan ahead.", 270, 22);
      text("Press Enter or Space to start", 340, 28, "#ffd166");
      text("R restarts at any time", 385, 18, "#9aa3d0");
    } else {
      ctx.fillStyle = "rgba(5, 6, 13, 0.65)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 190, 64, "#e8553d");
      text(`Points: ${points}`, 270, 34);
      text("Press R to play again", 345, 26, "#ffd166");
    }
  }

  function frame() {
    const now = performance.now() / 1000;
    // Skip time spent in a background tab instead of simulating it all at once.
    if (now - simTime > 0.25) simTime = now - 0.25;
    while (simTime + STEP <= now) {
      simTime += STEP;
      while (queue.length && queue[0].at <= simTime) applyKey(queue.shift());
      step(STEP);
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
