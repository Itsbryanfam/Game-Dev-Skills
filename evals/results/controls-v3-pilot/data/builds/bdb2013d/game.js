(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_Y = H - 48;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_SHAPE = [[0, -24], [9, -2], [20, 14], [7, 10], [-7, 10], [-20, 14], [-9, -2]];
  const POINTS_PER_SECOND = 10;
  const RETRY_DELAY = 0.6;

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
  let points = 0;
  let best = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let spawned = 0;
  let overFor = 0;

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
    spawned = 0;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    overFor = 0;
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    spawned += 1;
    const r = 14 + Math.random() * 22;
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const aimed = spawned % 4 === 0;
    const x = aimed ? player.x : r + Math.random() * (W - 2 * r);
    const fall = Math.min(560, 190 + elapsed * 5) * (0.9 + Math.random() * 0.2);
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r * 1.2,
      r,
      fall,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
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

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.r * 0.92;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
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
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state === "over") overFor += dt;
    if (state !== "playing") return;

    elapsed += dt;
    const x = player.x + direction() * SHIP_SPEED * dt;
    player.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 - elapsed * 0.008);
    }

    for (const rock of rocks) {
      rock.y += rock.fall * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(touchesShip)) endRound();
  }

  function polygon(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9a3c";
      polygon([[-6, 11], [0, 20 + Math.random() * 10], [6, 11]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#6ee7ff";
    polygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, -4, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape);
    ctx.fillStyle = "#7d6b5d";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c2ad97";
    ctx.stroke();
    ctx.fillStyle = "#5c4d42";
    ctx.beginPath();
    ctx.arc(rock.r * 0.3, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.3, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8a93c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", 150, 72, "#6ee7ff");
      text("Dodge the falling rocks for as long as you can", 228, 22, "#c9d1f5");
      text("Move: \u2190 \u2192  or  A D      Restart: R", 290, 20, "#8a93c4");
      text("Press Enter or Space to start", 370, 26, "#ffd166");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    text(`POINTS ${points}`, 28, 22, "#ffffff", 20, "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 170, 64, "#ff5a5a");
      text(`Points: ${points}`, 260, 34, "#ffffff");
      text(`Best: ${best}`, 308, 20, "#8a93c4");
      text("Press R, Enter or Space to play again", 385, 24, "#ffd166");
    }
  }

  function keyName(event) {
    return event.key === " " || event.code === "Space" ? "space" : String(event.key).toLowerCase();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", "space", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    const confirm = key === "enter" || key === "space";
    if (key === "r") startRound();
    else if (confirm && (state === "title" || (state === "over" && overFor >= RETRY_DELAY))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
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
