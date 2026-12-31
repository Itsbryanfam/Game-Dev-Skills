(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = H - 40;
  const POINTS_PER_SECOND = 10;
  // Ship outline relative to its position; also the hitbox.
  const HULL = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;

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
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    player.x = W / 2;
    emit("start");
    setPoints(0);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const speed = Math.min(720, 190 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const sides = 9;
    rocks.push({
      x: r + Math.random() * (W - 2 * r),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const radius = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const a = HULL[i];
      const b = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, a, b) <= radius) return true;
      if ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, player.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.16, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(hitsShip)) {
      state = "over";
      emit("hit");
      emit("game_over", { points });
      return;
    }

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
      ctx.fillStyle = "#ff9f43";
      tracePolygon([[-7, 16], [7, 16], [0, 24 + Math.random() * 9]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b2a4a";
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
    ctx.strokeStyle = "#cbb8a3";
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#eef4ff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#080c1a";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7da8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#5ee7ff");
      text("Steer with \u2190 \u2192 or A / D", 285, 24);
      text("Press Enter or Space to start", 335, 28, "#ffd166");
      text("R restarts at any time", 380, 18, "#9aa8d0");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      ctx.fillStyle = "#eef4ff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 16, 14);
    } else {
      ctx.fillStyle = "rgba(4, 6, 14, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 190, 64, "#ff5d5d");
      text(`Points: ${points}`, 275, 36);
      text("Press R to play again", 350, 26, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab cannot jump the round forward.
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
