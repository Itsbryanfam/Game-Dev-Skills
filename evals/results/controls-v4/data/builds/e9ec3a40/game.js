(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 20;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: H - 44 };
  const held = { left: new Set(), right: new Set() };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 28,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.5;
    spawned = 0;
    ship.x = W / 2;
    log("start");
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  // Both curves keep rising for as long as the round lasts, but level off
  // before the screen becomes impassable.
  const fallSpeed = (t) => 190 + 480 * (t / (t + 50));
  const spawnInterval = (t) => 0.2 + 0.6 * (30 / (t + 30));

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    spawned += 1;
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const x = spawned % 4 === 0 ? ship.x : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: fallSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.18),
    });
  }

  function shipCorners() {
    return [
      [ship.x, ship.y - SHIP_HALF_H],
      [ship.x + SHIP_HALF_W, ship.y + SHIP_HALF_H],
      [ship.x - SHIP_HALF_W, ship.y + SHIP_HALF_H],
    ];
  }

  function touchesShip(rock) {
    const reach = rock.r * 0.9;
    const corners = shipCorners();
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 3];
      const dx = bx - ax;
      const dy = by - ay;
      if (dx * (rock.y - ay) - dy * (rock.x - ax) < 0) inside = false;
      const along = Math.max(0, Math.min(1, ((rock.x - ax) * dx + (rock.y - ay) * dy) / (dx * dx + dy * dy)));
      if (Math.hypot(rock.x - ax - along * dx, rock.y - ay - along * dy) <= reach) return true;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, ship.x + direction * SHIP_SPEED * dt));

    elapsed += dt;
    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (touchesShip(rock)) {
        endRound();
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function polygon(corners, fill, stroke) {
    ctx.beginPath();
    for (const [x, y] of corners) ctx.lineTo(x, y);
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
    const { x, y } = ship;
    if (state === "playing") {
      const flame = 8 + Math.random() * 8;
      polygon([[x - 8, y + 20], [x + 8, y + 20], [x, y + 20 + flame]], "#ffb13b");
    }
    polygon(shipCorners(), state === "over" ? "#ff5a5a" : "#4fe3ff", "#e8fbff");
    polygon([[x, y - 6], [x + 7, y + 11], [x - 7, y + 11]], "#10324a");
  }

  function drawRock(rock) {
    const corners = rock.shape.map((scale, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      return [rock.x + Math.cos(a) * rock.r * scale, rock.y + Math.sin(a) * rock.r * scale];
    });
    polygon(corners, "#8d7a6b", "#d3bfa8");
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6b76a8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else if (state === "title") {
      text("ROCK DODGE", 170, 72, "#4fe3ff");
      text("Dodge the falling rocks for as long as you can", 250, 22, "#c9d1f0");
      text("Move: Left / Right arrows or A / D", 310, 22, "#c9d1f0");
      text("Restart: R", 342, 22, "#c9d1f0");
      text("Press Enter or Space to start", 410, 28, "#ffd966");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 180, 64, "#ff6b6b");
      text(`Points: ${points}`, 265, 38, "#ffffff");
      text("Press R, Enter or Space to play again", 390, 26, "#ffd966");
    }
  }

  function direction(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const side = direction(event);
    const confirm = key === "enter" || key === " " || event.code === "Space";
    const restart = key === "r" || event.code === "KeyR";

    if (side || confirm || restart) event.preventDefault();
    if (side) held[side].add(event.code || key);
    if (event.repeat) return;
    if (restart || (confirm && state !== "playing")) startRound();
  });

  // Releases are matched on the physical key: Shift or Caps Lock can change
  // event.key between press and release.
  window.addEventListener("keyup", (event) => {
    const id = event.code || event.key.toLowerCase();
    held.left.delete(id);
    held.right.delete(id);
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that a stalled or hidden tab does not fast-forward the round.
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
