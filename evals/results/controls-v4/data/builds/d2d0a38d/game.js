(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 40;
  // Offsets from the ship's center; used for both drawing and collision.
  const HULL = [[0, -22], [SHIP_HALF_WIDTH, 18], [-SHIP_HALF_WIDTH, 18]];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  const player = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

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
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 24;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : r + Math.random() * (WIDTH - 2 * r);
    const fall = Math.min(190 + elapsed * 6, 620);
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed: fall * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.22),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < rock.r * 0.9) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    const left = held.has("left");
    const right = held.has("right");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    elapsed += dt;

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    // Scored before the collision check so the final total includes this instant.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(touchesShip)) endRound();
  }

  function path(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      path([[-7, 18], [7, 18], [0, 26 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d6c" : "#5ee7ff";
    path(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b1030";
    ctx.beginPath();
    ctx.arc(0, 3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    path(rock.shape.map((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      return [Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale];
    }));
    ctx.fillStyle = "#8d8494";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9c0d0";
    ctx.stroke();
    ctx.fillStyle = "#6c6474";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color = "#ffffff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1030";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8f9bd0";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 80, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", 255, 24);
      text("Move: ← → or A / D      Restart: R", 300, 20, "#aab3e0");
      text("Press Enter or Space to start", 370, 28, "#ffd166");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 170, 72, "#ff5d6c");
      text(`Points: ${points}`, 260, 40);
      text(`Best: ${best}`, 310, 22, "#aab3e0");
      text("Press R, Enter or Space to play again", 380, 26, "#ffd166");
    }
  }

  function direction(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  // Held keys are tracked per physical key so that releasing A keeps Left Arrow held.
  const pressed = new Map();

  function syncHeld() {
    held.clear();
    for (const dir of pressed.values()) held.add(dir);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = direction(event);
    const restart = event.key.toLowerCase() === "r" || event.code === "KeyR";
    const confirm = event.key === "Enter" || event.key === " " || event.code === "Space";
    if (!dir && !restart && !confirm) return;
    event.preventDefault();

    if (dir) {
      pressed.set(event.code || event.key.toLowerCase(), dir);
      syncHeld();
    } else if (!event.repeat && (restart || state !== "playing")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    pressed.delete(event.code || event.key.toLowerCase());
    syncHeld();
  });

  window.addEventListener("blur", () => {
    pressed.clear();
    syncHeld();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled tab resumes where it left off instead of jumping ahead.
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
