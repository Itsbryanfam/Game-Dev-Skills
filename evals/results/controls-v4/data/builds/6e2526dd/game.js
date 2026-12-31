"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_SPEED = 430;
  const SHIP_Y = HEIGHT - 44;
  // Corners of the hull relative to the ship's position; drawing and collision share them.
  const HULL = [[0, -22], [19, 16], [-19, 16]];
  const SHIP_HALF_WIDTH = 19;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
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

  function emit(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    emit("points", { v: points });
  }

  function startRound() {
    state = "playing";
    player.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    spawned = 0;
    emit("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    emit("hit");
    emit("game_over", { points });
  }

  const fallSpeed = (t) => Math.min(190 + t * 5, 720);
  const spawnInterval = (t) => Math.max(0.85 / (1 + t / 28), 0.17);

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    spawned += 1;
    // Every fourth rock drops on the ship so that sitting still is never safe.
    const x = spawned % 4 === 0 ? player.x : r + Math.random() * (WIDTH - 2 * r);
    const corners = 9;
    rocks.push({
      x: Math.min(Math.max(x, r), WIDTH - r),
      y: -r,
      r,
      vy: fallSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.86 + Math.random() * 0.18);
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

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.92;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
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
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(corners) {
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffa33a";
      tracePolygon([[-7, 16], [7, 16], [0, 24 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#08324a";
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
    ctx.fillStyle = "#7d6b5d";
    ctx.strokeStyle = "#c4ad98";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(value, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8c93c7";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#ffffff");
      text("Press Enter or Space to start", 290, 24, "#5ee7ff");
      text("Move with \u2190 \u2192 or A D     R restarts", 340, 18, "#a9afd6");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 22px ui-monospace, Menlo, Consolas, monospace";
      ctx.fillText(`POINTS ${points}`, 16, 24);
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text("GAME OVER", 180, 64, "#ff5d5d");
    text(`Points: ${points}`, 270, 36, "#ffffff");
    text("Press R to play again", 350, 24, "#5ee7ff");
  }

  function fit() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (state === "title" && (key === "enter" || key === " ")) startRound();
    else if (state !== "title" && key === "r") startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("resize", fit);

  let previous = null;
  let pending = 0;
  function frame(now) {
    // Capped so that returning to a background tab does not fast-forward the round.
    pending += previous === null ? 0 : Math.min((now - previous) / 1000, 0.1);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  fit();
  requestAnimationFrame(frame);
})();
