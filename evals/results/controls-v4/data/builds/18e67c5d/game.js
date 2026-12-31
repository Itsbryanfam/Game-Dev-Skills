(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_Y = HEIGHT - 40;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  // Nose, right wing, left wing, relative to the ship's position.
  const HULL = [[0, -20], [SHIP_HALF_WIDTH, 14], [-SHIP_HALF_WIDTH, 14]];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.2 ? 2 : 1,
  }));

  const held = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let spawned = 0;
  let points = 0;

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
    spawnIn = 0.5;
    spawned = 0;
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const r = 14 + Math.random() * 18;
    spawned += 1;
    // Every fourth rock drops on the ship, so sitting still is never safe.
    const x = spawned % 4 === 0 ? player.x : Math.random() * WIDTH;
    const sides = 9;
    rocks.push({
      x: Math.max(r, Math.min(WIDTH - r, x)),
      y: -r,
      r,
      // Speed keeps creeping up after the ramp so no round lasts forever.
      speed: (180 + 280 * ramp + Math.max(0, elapsed - RAMP_SECONDS) * 2) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.18);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
    spawnIn += 0.7 - 0.48 * ramp;
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (segmentDistance(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    player.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * dt),
    );

    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function polygon(vertices, fill, stroke) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      const flame = 22 + Math.sin(elapsed * 40) * 4;
      polygon([[-7, 14], [7, 14], [0, flame + 4]], "#ffb347", "#ff6b35");
    }
    const hit = state === "over";
    polygon(HULL, hit ? "#ff5d5d" : "#4fd1ff", hit ? "#ffd0d0" : "#d6f4ff");
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c739c";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#8a7568", "#d2bfae");
      ctx.restore();
    }

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 160, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 235, 22, "#b8bfe6");
      text("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 285, 20, "#b8bfe6");
      text("Press Enter or Space to start", WIDTH / 2, 370, 26, "#ffd166");
      drawShip();
      return;
    }

    drawShip();
    text(`POINTS ${points}`, 20, 28, 24, "#ffffff", "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 180, 64, "#ff7b7b");
      text(`Points: ${points}`, WIDTH / 2, 265, 36, "#ffffff");
      text("Press R, Enter or Space to play again", WIDTH / 2, 350, 24, "#ffd166");
    }
  }

  const GAME_KEYS = ["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "Space"];

  function keyName(event) {
    if (GAME_KEYS.includes(event.code)) return event.code;
    if (event.code === "NumpadEnter") return "Enter";
    if (event.code) return null;
    // Fall back to `key` for input sources that leave `code` empty.
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    return { a: "KeyA", d: "KeyD", r: "KeyR", " ": "Space" }[key] || (GAME_KEYS.includes(key) ? key : null);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (!key) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "KeyR" || (state !== "playing" && (key === "Enter" || key === "Space"))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    held.delete(keyName(event));
  });

  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max(now - last, 0) / 1000, 0.1);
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
