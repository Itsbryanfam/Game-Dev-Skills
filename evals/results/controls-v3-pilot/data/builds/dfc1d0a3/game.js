"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 48;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  // Outline of the ship, relative to its centre; used for both drawing and collision.
  const HULL = [
    [0, -SHIP_HALF_H],
    [SHIP_HALF_W, SHIP_HALF_H - 6],
    [0, SHIP_HALF_H - 12],
    [-SHIP_HALF_W, SHIP_HALF_H - 6],
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 36,
  }));

  const player = { x: W / 2, y: SHIP_Y };
  const held = { left: false, right: false };
  const heldKeys = new Map();

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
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
    spawnIn = 0.6;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const fallSpeed = () => Math.min(190 + elapsed * 4.5, 640);
  const spawnInterval = () => Math.max(0.9 / (1 + elapsed / 28), 0.2);

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : r + Math.random() * (W - 2 * r);
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(Math.max(x, r), W - r),
      y: -r,
      r,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.18);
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
    // Slightly smaller than the drawn rock, whose jagged edge dips inside r.
    const reach = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= reach) return true;
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const direction = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    player.x = Math.min(Math.max(player.x + direction * SHIP_SPEED * dt, SHIP_HALF_W), W - SHIP_HALF_W);

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(hitsShip)) {
      endRound();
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
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-7, 12], [0, 22 + Math.random() * 8], [7, 12]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee6ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b2a45";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8b7d72";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b8a6";
    ctx.stroke();
    ctx.fillStyle = "#6c6058";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(content, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function draw() {
    ctx.fillStyle = "#070b18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8fa3cc";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 245, 22, "#b7c6e8");
      text("Move with \u2190 \u2192 or A D", 300, 22, "#b7c6e8");
      text("Press Enter or Space to start", 370, 26, "#5ee6ff");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
      text("R: restart", 28, 16, "#7f90b5", W - 20, "right");
    } else {
      ctx.fillStyle = "rgba(7, 11, 24, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 185, 64, "#ff7a7a");
      text(`Points: ${points}`, 270, 36, "#ffffff");
      text("Press R to play again", 350, 26, "#5ee6ff");
    }
  }

  function keyName(event) {
    // Prefer the typed letter; fall back to the physical key on non-Latin layouts.
    if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase();
    if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase();
    return event.key === " " ? "Space" : event.key;
  }

  function refreshHeld() {
    const names = [...heldKeys.values()];
    held.left = names.includes("ArrowLeft") || names.includes("a");
    held.right = names.includes("ArrowRight") || names.includes("d");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(name)) event.preventDefault();
    heldKeys.set(event.code || name, name);
    refreshHeld();
    if (event.repeat) return;
    if (name === "r" || (state === "title" && (name === "Enter" || name === "Space"))) startRound();
  });

  window.addEventListener("keyup", (event) => {
    // Keyed by physical key so that releasing works even if Shift changed event.key.
    heldKeys.delete(event.code || keyName(event));
    refreshHeld();
  });

  window.addEventListener("blur", () => {
    heldKeys.clear();
    refreshHeld();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // The cap stops a backgrounded tab from fast-forwarding the round on return.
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
