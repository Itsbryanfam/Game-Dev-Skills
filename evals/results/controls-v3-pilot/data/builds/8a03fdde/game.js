(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HALF_HEIGHT = 20;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 44 };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let clock = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 40,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.5;
    telemetry("start");
  }

  const held = new Set();

  function keyName(event) {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "ArrowLeft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "ArrowRight" || key === "d" || event.code === "KeyD") return "right";
    if (key === "Enter" || key === " " || event.code === "Space") return "go";
    if (key === "r" || event.code === "KeyR") return "restart";
    return null;
  }

  // Tracked per physical key so releasing "A" doesn't cancel a still-held Left arrow.
  const keyId = (event) => event.code || event.key.toLowerCase();
  const directions = new Map();

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();
    if (name === "left" || name === "right") {
      held.add(keyId(event));
      directions.set(keyId(event), name);
    } else if (!event.repeat) {
      if (name === "restart" || state === "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(keyId(event)));
  window.addEventListener("blur", () => held.clear());

  function steering() {
    let left = false;
    let right = false;
    for (const id of held) {
      if (directions.get(id) === "left") left = true;
      else right = true;
    }
    return Number(right) - Number(left);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks target the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? ship.x : r + Math.random() * (WIDTH - 2 * r);
    const speed = Math.min(170 + elapsed * 6, 640) * (0.85 + Math.random() * 0.3);
    const sides = 9;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function shipCorners() {
    return [
      [ship.x, ship.y - SHIP_HALF_HEIGHT],
      [ship.x + SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
      [ship.x - SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
    ];
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const corners = shipCorners();
    // Slightly smaller than drawn, so grazing the jagged edge is forgiven.
    const radius = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, a, b) < radius) return true;
      if ((b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    clock += dt;
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    ship.x += steering() * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.18, 0.8 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(hitsShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function polygon(points_, fill, stroke) {
    ctx.beginPath();
    points_.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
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
      const flame = 9 + Math.sin(clock * 40) * 4;
      polygon([[x - 8, y + 18], [x + 8, y + 18], [x, y + 18 + flame]], "#ffb347");
    }
    polygon(shipCorners(), state === "over" ? "#ff5d5d" : "#5ee6ff", "#e6fbff");
    polygon([[x, y - 7], [x + 7, y + 10], [x - 7, y + 10]], "#0b3a52");
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape, "#8b7565", "#cdb7a3");
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#6c594c";
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color = "#ffffff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0e1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8894c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#5ee6ff");
      text("Dodge the falling rocks", 240, 24, "#cdd5f5");
      text("Move: Left / Right or A / D", 300, 22);
      text("Restart: R", 332, 22);
      text("Press Enter or Space to start", 400, 28, "#ffd166");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 18, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 185, 64, "#ff7b7b");
      text(`Points: ${points}`, 270, 36);
      text("Press R to play again", 355, 28, "#ffd166");
    }
  }

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min((now - last) / 1000, 0.1);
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
