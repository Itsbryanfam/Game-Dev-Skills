(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;

  const SHIP_SPEED = 430;
  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 20;
  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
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
    player.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const rockSpeed = (t) => Math.min(190 + t * 6, 620);
  const spawnInterval = (t) => Math.max(0.85 / (1 + t * 0.035), 0.18);

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks target the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : Math.random() * WIDTH;
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(Math.max(x, r), WIDTH - r),
      y: -r,
      r,
      speed: rockSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.8 + Math.random() * 0.25);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0), 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.88;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    player.x = Math.min(
      Math.max(player.x + direction() * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed);
    }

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

  function tracePolygon(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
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
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#5ce1e6";
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, 1, 5, 0, Math.PI * 2);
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
    ctx.strokeStyle = "#c9b6a3";
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#f4f4f8") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px monospace`;
    ctx.fillText(value, WIDTH / 2, y);
  }

  function render() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#5b6180";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (state === "title") {
      drawShip();
      text("ROCK DODGE", 170, 72, "#5ce1e6");
      text("Dodge the falling rocks. Survive to score.", 260, 22);
      text("Move: Left / Right arrows or A / D", 310, 20, "#a9aec8");
      text("Restart: R", 340, 20, "#a9aec8");
      text("Press Enter or Space to start", 410, 26, "#ffd166");
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      ctx.textAlign = "left";
      ctx.fillStyle = "#f4f4f8";
      ctx.font = "bold 24px monospace";
      ctx.fillText(`Points: ${points}`, 16, 26);
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text("GAME OVER", 180, 64, "#ff5a5a");
    text(`Points: ${points}`, 270, 36);
    text("Press R, Enter or Space to play again", 360, 24, "#ffd166");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "enter" || key.startsWith("arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    const confirm = key === " " || key === "enter";
    if (key === "r" || (confirm && state !== "playing")) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  // Key releases are not delivered while the window is unfocused.
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // The cap stops a stalled or hidden tab from fast-forwarding the round.
    pending += Math.min(Math.max(now - previous, 0) / 1000, 0.1);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
