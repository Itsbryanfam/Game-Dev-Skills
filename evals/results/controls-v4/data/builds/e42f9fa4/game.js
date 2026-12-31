"use strict";

(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const W = canvas.width;
  const H = canvas.height;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const SHIP_Y = H - 40;
  // Hull outline relative to the ship position; used for both drawing and collision.
  const HULL = [[0, -22], [SHIP_HALF_W, 16], [0, 8], [-SHIP_HALF_W, 16]];

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 10 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    log("points", { v });
  }

  function start() {
    state = "playing";
    rocks = [];
    steps = 0;
    spawnIn = 0.6;
    ship.x = W / 2;
    log("start");
    setPoints(0);
  }

  function spawnRock(elapsed) {
    const r = 14 + Math.random() * 22;
    const fall = 180 + 420 * (1 - Math.exp(-elapsed / 60));
    const sides = 9;
    rocks.push({
      x: r + Math.random() * (W - 2 * r),
      y: -r * 1.2,
      r,
      vy: fall * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.25);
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
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const radius = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) < radius) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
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
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x));

    steps += 1;
    const elapsed = steps * STEP;

    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock(elapsed);
      spawnIn += 0.2 + 0.6 * Math.exp(-elapsed / 40);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    if (rocks.some(hitsShip)) {
      state = "over";
      log("hit");
      log("game_over", { points });
      return;
    }

    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function polygon(vertices) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function text(value, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(value, W / 2, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffae34";
      polygon([[-7, 11], [0, 22 + Math.random() * 8], [7, 11]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5f" : "#5ee7ff";
    polygon(HULL);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#cbb9a8";
    ctx.lineWidth = 2;
    polygon(rock.shape);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7ea8";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (state === "title") {
      drawShip();
      text("ROCK DODGE", 180, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 260, 22, "#aab6d8");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 320, 20, "#aab6d8");
      text("Press Enter or Space to start", 390, 26, "#5ee7ff");
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px ui-monospace, Menlo, Consolas, monospace";
      ctx.fillText(`Points ${points}`, 16, 24);
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 190, 64, "#ff5a5f");
      text(`Points: ${points}`, 275, 36, "#ffffff");
      text("Press R to play again", 360, 26, "#5ee7ff");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " " || key === "enter") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) start();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let previous = null;
  let pending = 0;
  function frame(now) {
    if (previous !== null) {
      // Cap the catch-up so a stalled or hidden tab does not skip the player into rocks.
      pending += Math.min((now - previous) / 1000, 0.1);
    }
    previous = now;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
