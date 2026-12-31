"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_SPEED = 480;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen hit stays uncovered before the game-over panel fades in.
  const HIT_HOLD = 1.6;
  const PANEL_FADE = 0.3;

  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [
    [0, -24], [8, -6], [SHIP_HALF_WIDTH, 10], [SHIP_HALF_WIDTH, 16],
    [7, 11], [-7, 11], [-SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 10], [-8, -6],
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  let state = "title"; // title | playing | over
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let overFor = 0;
  let killer = null;
  let contact = null;

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    overFor = 0;
    killer = null;
    contact = null;
    telemetry("start");
    telemetry("points", { v: points });
  }

  function spawnRock() {
    const radius = 15 + Math.random() * 20;
    // Some rocks target the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX : Math.random() * W;
    const baseSpeed = Math.min(170 + elapsed * 5, 480);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(radius, Math.min(W - radius, x)),
      y: -radius,
      radius,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.8 + Math.random() * 0.2);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [shipX + x, SHIP_Y + y]);
  }

  function inside([px, py], polygon) {
    let result = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) result = !result;
    }
    return result;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function findContact(a, b) {
    const hits = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = crossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) hits.push(p);
      }
    }
    if (!hits.length) {
      return a.find((p) => inside(p, b)) || b.find((p) => inside(p, a)) || null;
    }
    return [
      hits.reduce((sum, p) => sum + p[0], 0) / hits.length,
      hits.reduce((sum, p) => sum + p[1], 0) / hits.length,
    ];
  }

  function update(dt) {
    if (state === "over") {
      overFor += dt;
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30));
    }

    const ship = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - shipX) > rock.radius + SHIP_HALF_WIDTH) continue;
      if (Math.abs(rock.y - SHIP_Y) > rock.radius + 24) continue;
      const point = findContact(ship, rockPolygon(rock));
      if (point) {
        state = "over";
        killer = rock;
        contact = point;
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function trace(polygon) {
    ctx.beginPath();
    polygon.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawRock(rock, fill, stroke, width = 2) {
    trace(rockPolygon(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  function drawShip(fill, stroke) {
    if (state === "playing") {
      const flame = 10 + Math.random() * 8;
      trace([[shipX - 6, SHIP_Y + 11], [shipX, SHIP_Y + 11 + flame], [shipX + 6, SHIP_Y + 11]]);
      ctx.fillStyle = "#ffb347";
      ctx.fill();
    }
    trace(shipPolygon());
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.arc(shipX, SHIP_Y - 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHit() {
    ctx.fillStyle = "rgba(3, 4, 12, 0.6)";
    ctx.fillRect(0, 0, W, H);

    // The ship flickers between two bright colours and never disappears.
    const flash = overFor < HIT_HOLD && Math.floor(overFor * 8) % 2 === 0;
    drawShip(flash ? "#ffffff" : "#ff4d5e", "#ffffff");
    drawRock(killer, "rgba(255, 138, 61, 0.85)", "#ffe08a", 4);

    const [x, y] = contact;
    const grow = Math.min(overFor / 0.35, 1);
    ctx.strokeStyle = "#fff3b0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const outer = (i % 2 ? 18 : 28) * grow;
      ctx.moveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    }
    ctx.stroke();

    ctx.strokeStyle = "#ff4d5e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 70 - 20 * grow, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Stays in the upper part of the screen so the crash below remains visible.
  function drawGameOver() {
    ctx.save();
    ctx.globalAlpha = Math.min((overFor - HIT_HOLD) / PANEL_FADE, 1);
    ctx.fillStyle = "rgba(14, 18, 40, 0.94)";
    ctx.strokeStyle = "#5b6cff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(280, 90, 400, 230, 16);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 138, 42, "#ff6b78");
    text("POINTS", W / 2, 184, 16, "#9aa6d8");
    text(String(points), W / 2, 225, 52, "#ffffff");
    text("Press R to play again", W / 2, 285, 20, "#ffd166");
    ctx.restore();
  }

  function render() {
    ctx.fillStyle = "#070a18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8f9bd0";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 220, 22, "#b9c2ee");
      text("Move: ← →  or  A D      Restart: R", W / 2, 290, 20, "#9aa6d8");
      text("Press Enter or Space to start", W / 2, 360, 26, "#ffd166");
      drawShip("#5ee7ff", "#d6fbff");
      return;
    }

    for (const rock of rocks) {
      if (rock !== killer) drawRock(rock, "#6f6a75", "#b8b0bd");
    }

    if (state === "over") {
      drawHit();
    } else {
      drawShip("#5ee7ff", "#d6fbff");
    }

    text(`POINTS ${points}`, 20, 28, 24, "#ffffff", "left");

    if (state === "over" && overFor >= HIT_HOLD) drawGameOver();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (state === "title" && (code === "Enter" || code === "NumpadEnter" || code === "Space")) {
      startRound();
    } else if (state !== "title" && code === "KeyR") {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min((now - last) / 1000, 0.1);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
