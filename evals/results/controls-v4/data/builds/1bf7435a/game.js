(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const POINTS_PER_SECOND = 10;
  // Share of rocks dropped right above the ship, so sitting still is never safe.
  const AIMED_SHARE = 0.2;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 40 };
  // Hitbox triangle, relative to the ship position; matches the drawn hull.
  const HULL = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 30,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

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
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const x = Math.random() < AIMED_SHARE
      ? Math.min(WIDTH - r, Math.max(r, ship.x))
      : r + Math.random() * (WIDTH - 2 * r);
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2;
      const radius = r * (0.82 + Math.random() * 0.26);
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    });
    rocks.push({ x, y: -r * 1.2, r, speed, shape, angle: 0, spin: (Math.random() - 0.5) * 3 });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, ship.x));

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (hitsShip(rock)) {
        state = "over";
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < HEIGHT);
  }

  function polygon(vertices, fill, stroke) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      const flame = 24 + Math.random() * 8;
      polygon([[-7, 14], [7, 14], [0, flame]], "#ffb347");
    }
    polygon(HULL, state === "over" ? "#ff5d5d" : "#4fd8ff", "#e6fbff");
    polygon([[0, -10], [6, 6], [-6, 6]], "#0b2a45");
    ctx.restore();
  }

  function text(value, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c75a8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#8a7565", "#c9b6a3");
      ctx.restore();
    }

    if (state === "title") {
      text("ROCK DODGE", 170, 76, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 245, 22, "#aab3e0");
      text("Move: \u2190 \u2192 or A D     Restart: R", 300, 22, "#aab3e0");
      text("Press Enter or Space to start", 370, 28, "#4fd8ff");
      drawShip();
      return;
    }

    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 68, "#ff6b6b");
      text(`Points: ${points}`, 265, 40, "#ffffff");
      text("Press R to play again", 350, 28, "#4fd8ff");
    }
  }

  // Some tools send synthetic key events with `key` but no `code`.
  function keyName(event) {
    if (event.code) return event.code;
    if (event.key === " ") return "Space";
    if (event.key.length === 1) return "Key" + event.key.toUpperCase();
    return event.key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (key === "Space" || key.startsWith("Arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "KeyR") {
      startRound();
    } else if (state === "title" && (key === "Enter" || key === "NumpadEnter" || key === "Space")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab resumes where it left off.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
