(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 22;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const player = { x: W / 2, y: H - 46 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry("points", { v });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  // Both curves keep tightening for the whole round but level off at a playable limit.
  const rockSpeed = (t) => 170 + 450 * (1 - Math.exp(-t / 60));
  const spawnInterval = (t) => 0.2 + 0.65 * Math.exp(-t / 45);

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks target the ship so that no spot is safe to sit in.
    const aimed = Math.random() < 0.25;
    const x = aimed
      ? player.x + (Math.random() - 0.5) * 40
      : Math.random() * W;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      vy: rockSpeed(elapsed) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.2),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const hull = [
      [player.x, player.y - SHIP_HALF_H],
      [player.x + SHIP_HALF_W, player.y + SHIP_HALF_H - 6],
      [player.x - SHIP_HALF_W, player.y + SHIP_HALF_H - 6],
    ];
    let inside = true;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      if (distanceToSegment(rock.x, rock.y, a, b) <= rock.r * 0.9) return true;
      if ((b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) < 0) inside = false;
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
    player.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, player.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    const { x, y } = player;
    if (state === "playing") {
      ctx.fillStyle = "#ffb13b";
      ctx.beginPath();
      ctx.moveTo(x - 7, y + 14);
      ctx.lineTo(x, y + 24 + Math.random() * 10);
      ctx.lineTo(x + 7, y + 14);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(x, y - SHIP_HALF_H);
    ctx.lineTo(x + SHIP_HALF_W, y + SHIP_HALF_H - 6);
    ctx.lineTo(x, y + SHIP_HALF_H - 12);
    ctx.lineTo(x - SHIP_HALF_W, y + SHIP_HALF_H - 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b1b33";
    ctx.beginPath();
    ctx.arc(x, y - 3, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3bfa8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      const x = rock.x + Math.cos(a) * rock.r * scale;
      const y = rock.y + Math.sin(a) * rock.r * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  function text(value, x, y, size, color = "#eef4ff", align = "center") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#56627e";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22);
      text("Move with \u2190 \u2192 or A / D", W / 2, 290, 22);
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffd166");
      text("R restarts at any time", W / 2, 410, 16, "#8c9ab8");
    } else if (state === "playing") {
      text(`Points: ${points}`, 20, 28, 24, "#eef4ff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 180, 64, "#ff5a5a");
      text(`Points: ${points}`, W / 2, 270, 36);
      text("Press R to play again", W / 2, 360, 28, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r") startRound();
    else if (state === "title" && (key === "enter" || key === " ")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that a stalled or hidden tab does not jump the game forward.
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
