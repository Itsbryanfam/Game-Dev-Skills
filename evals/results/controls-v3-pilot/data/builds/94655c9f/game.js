(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = H - 40;
  const POINTS_PER_SECOND = 10;
  // Ship outline relative to its center, used for both drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    log("points", { v: points });
  }

  function startRound() {
    state = "playing";
    player.x = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    log("start");
    setPoints(0);
  }

  // Both curves keep rising for the whole round but level off, so late play stays possible.
  const rockSpeed = (t) => 190 + 480 * (1 - Math.exp(-t / 60));
  const spawnInterval = (t) => 0.17 + 0.63 * Math.exp(-t / 45);

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? player.x : r + Math.random() * (W - 2 * r);
    const sides = 9;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: rockSpeed(elapsed) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.28);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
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
      if (distanceToSegment(px, py, ax, ay, bx, by) <= reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    const direction = Number(right) - Number(left);
    player.x = Math.min(
      W - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, player.x + direction * SHIP_SPEED * dt),
    );

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (hitsShip(rock)) {
        state = "over";
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-8, 16], [8, 16], [0, 26 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d2bfa8";
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#ffffff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6b7299";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (state === "title") {
      text("ROCK DODGE", 170, 76, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", 250, 24);
      text("Move: \u2190 \u2192 or A D      Restart: R", 296, 20, "#aab2d5");
      text("Press Enter or Space to start", 374, 28, "#ffd166");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24);
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 180, 68, "#ff5d5d");
      text(`Points: ${points}`, 270, 40);
      text("Press R to play again", 360, 28, "#ffd166");
    }
  }

  const GAME_KEYS = new Set([
    "ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space",
  ]);

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey || !GAME_KEYS.has(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;
    if (event.code === "KeyR") {
      startRound();
    } else if (state === "title" && ["Enter", "NumpadEnter", "Space"].includes(event.code)) {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that returning to a background tab does not fast-forward the round.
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
