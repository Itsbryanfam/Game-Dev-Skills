(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 60;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = 495;
  // Hull corners relative to the ship centre; used for both drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 75;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const ship = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let points = 0;
  let ticks = 0;
  let spawnIn = 0;
  let accumulator = 0;
  let lastTime = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    rocks = [];
    points = 0;
    ticks = 0;
    spawnIn = 0.6;
    accumulator = 0;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock(difficulty) {
    const r = 14 + Math.random() * 20;
    // Some rocks target the ship so that sitting still in one spot is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? ship.x : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: (170 + 370 * difficulty) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.18),
    });
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const radius = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (segmentDistance(px, py, ax, ay, bx, by) <= radius) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (right - left) * SHIP_SPEED * STEP;
    ship.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, ship.x));

    ticks++;
    const difficulty = Math.min(1, (ticks * STEP) / RAMP_SECONDS);

    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock(difficulty);
      spawnIn += 0.8 - 0.6 * difficulty;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const newPoints = Math.floor((ticks * POINTS_PER_SECOND) / 60);
    if (newPoints !== points) {
      points = newPoints;
      telemetry("points", { v: points });
    }

    if (rocks.some(hitsShip)) endRound();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function polygon(corners, fill, stroke) {
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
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
      const flame = 12 + Math.random() * 8;
      polygon([[-8, 16], [8, 16], [0, 16 + flame]], "#ffab40");
    }
    polygon(HULL, "#4dd0e1", "#e0f7fa");
    polygon([[0, -8], [6, 6], [-6, 6]], "#0d2a3a");
    ctx.restore();
  }

  function drawRock(rock) {
    const outline = rock.shape.map((scale, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      return [rock.x + Math.cos(a) * rock.r * scale, rock.y + Math.sin(a) * rock.r * scale];
    });
    polygon(outline, "#8d7b6c", "#d7c4b0");
  }

  function draw() {
    ctx.fillStyle = "#070a18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8c9ac4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks for as long as you can", W / 2, 245, 22, "#aab6e0");
      text("Move with \u2190 \u2192 or A / D  \u00b7  R restarts a round", W / 2, 285, 22, "#aab6e0");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffd54f");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(7, 10, 24, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 180, 64, "#ff6e6e");
      text(`Points: ${points}`, W / 2, 265, 36, "#ffffff");
      text("Press R to play again", W / 2, 350, 28, "#ffd54f");
    }
  }

  function frame(time) {
    // Cap the elapsed time so a stalled or hidden tab does not fast-forward the round.
    if (lastTime !== null) accumulator += Math.min(0.1, (time - lastTime) / 1000);
    lastTime = time;
    while (accumulator >= STEP) {
      update();
      accumulator -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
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

  requestAnimationFrame(frame);
})();
