"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 22;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = WIDTH * pixelRatio;
  canvas.height = HEIGHT * pixelRatio;
  ctx.scale(pixelRatio, pixelRatio);

  const ship = { x: WIDTH / 2, y: HEIGHT - 44 };
  const heldKeys = new Map();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let accumulator = 0;
  let previousTime = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.5;
    accumulator = 0;
    ship.x = WIDTH / 2;
    telemetry("start");
  }

  function spawnInterval() {
    return Math.max(0.16, 0.8 / (1 + elapsed / 30));
  }

  function fallSpeed() {
    return Math.min(640, 190 + elapsed * 5);
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 20;
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.random() * WIDTH,
      y: -radius * 1.2,
      radius,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.85 + Math.random() * 0.25);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function shipCorners() {
    return [
      { x: ship.x, y: ship.y - SHIP_HALF_HEIGHT },
      { x: ship.x + SHIP_HALF_WIDTH, y: ship.y + SHIP_HALF_HEIGHT },
      { x: ship.x - SHIP_HALF_WIDTH, y: ship.y + SHIP_HALF_HEIGHT },
    ];
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
  }

  function touchesShip(rock) {
    const corners = shipCorners();
    // Slightly smaller than the drawn outline so near misses never count.
    const reach = rock.radius * 0.88;
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, a, b) <= reach) return true;
      if ((b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const held = new Set(heldKeys.values());
    return (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
  }

  function update(dt) {
    ship.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + direction() * SHIP_SPEED * dt),
    );
    elapsed += dt;

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval() * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    if (rocks.some(touchesShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.2 < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function drawPolygon(corners, fill, stroke) {
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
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
    const bottom = y + SHIP_HALF_HEIGHT;
    if (state === "playing") {
      const flame = 8 + Math.random() * 8;
      drawPolygon([{ x: x - 7, y: bottom }, { x: x + 7, y: bottom }, { x, y: bottom + flame }], "#ff9f43");
    }
    drawPolygon(shipCorners(), state === "over" ? "#ff5c6c" : "#4de1ff", "#e8fbff");
    ctx.fillStyle = "#0b2c4a";
    ctx.beginPath();
    ctx.arc(x, y + 4, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawText(text, y, size, color = "#ffffff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#8c95c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      drawPolygon(rock.shape, "#8d7b6a", "#c9b7a3");
      ctx.restore();
    }

    drawShip();

    if (state === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#ffffff", 18, "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    if (state === "title") {
      drawText("ROCK DODGE", 170, 76, "#4de1ff");
      drawText("Dodge the falling rocks for as long as you can", 252, 24, "#c7cdf0");
      drawText("Move: \u2190 \u2192 or A / D      Restart: R", 312, 22, "#c7cdf0");
      drawText("Press Enter or Space to start", 392, 30);
    } else {
      drawText("GAME OVER", 180, 68, "#ff5c6c");
      drawText(`Points: ${points}`, 270, 40);
      drawText("Press R to play again", 360, 28, "#c7cdf0");
    }
  }

  function frame(time) {
    // Capping the gap keeps a backgrounded tab from fast-forwarding the round.
    const dt = previousTime === null ? 0 : Math.min(0.1, Math.max(0, (time - previousTime) / 1000));
    previousTime = time;

    if (state !== "over") {
      for (const star of stars) star.y = (star.y + star.speed * dt) % HEIGHT;
    }

    if (state === "playing") {
      accumulator += dt;
      while (accumulator >= STEP && state === "playing") {
        accumulator -= STEP;
        update(STEP);
      }
    }

    draw();
    requestAnimationFrame(frame);
  }

  function keyName(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    if (key === "r" || event.code === "KeyR") return "restart";
    if (key === "enter" || key === " " || event.code === "Space") return "confirm";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();
    if (name === "left" || name === "right") {
      heldKeys.set(event.code || event.key.toLowerCase(), name);
    } else if (!event.repeat) {
      if (name === "restart" || state === "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
