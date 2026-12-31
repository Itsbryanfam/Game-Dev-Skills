(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 420;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 22;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = WIDTH * dpr;
  canvas.height = HEIGHT * dpr;
  ctx.scale(dpr, dpr);

  const ship = { x: WIDTH / 2, y: HEIGHT - 44 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    log("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    ship.x = WIDTH / 2;
    log("start");
    setPoints(0);
  }

  const fallSpeed = () => Math.min(180 + elapsed * 6, 640);
  const spawnInterval = () => Math.max(0.9 - elapsed * 0.011, 0.2);

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that no spot, including the corners, stays safe.
    const aimed = Math.random() < 0.2;
    const x = aimed ? ship.x : r + Math.random() * (WIDTH - 2 * r);
    rocks.push({
      x: Math.min(Math.max(x, r), WIDTH - r),
      y: -r,
      r,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.18),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0), 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const corners = [
      [ship.x, ship.y - SHIP_HALF_HEIGHT],
      [ship.x + SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
      [ship.x - SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
    ];
    let inside = true;
    let nearest = Infinity;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 3];
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
      nearest = Math.min(nearest, distanceToSegment(rock.x, rock.y, ax, ay, bx, by));
    }
    // Slightly smaller than the drawn outline, so near misses feel fair.
    return inside || nearest < rock.r * 0.88;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("a");
    const right = held.has("ArrowRight") || held.has("d");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.min(Math.max(ship.x, SHIP_HALF_WIDTH), WIDTH - SHIP_HALF_WIDTH);

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (touchesShip(rock)) {
        state = "over";
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    const moving = state === "playing";
    ctx.fillStyle = "#ff9f43";
    ctx.beginPath();
    ctx.moveTo(-8, SHIP_HALF_HEIGHT - 4);
    ctx.lineTo(0, SHIP_HALF_HEIGHT + (moving ? 10 + Math.random() * 8 : 8));
    ctx.lineTo(8, SHIP_HALF_HEIGHT - 4);
    ctx.fill();
    ctx.fillStyle = state === "over" ? "#ff5d6c" : "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -SHIP_HALF_HEIGHT);
    ctx.lineTo(SHIP_HALF_WIDTH, SHIP_HALF_HEIGHT);
    ctx.lineTo(0, SHIP_HALF_HEIGHT - 8);
    ctx.lineTo(-SHIP_HALF_WIDTH, SHIP_HALF_HEIGHT);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3bfa8";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5c50";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0f1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#5b6b94";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#5ee7ff");
      text("Press Enter or Space to start", 270, 28, "#ffffff");
      text("Move with \u2190 \u2192 or A / D   \u00b7   R restarts", 320, 20, "#9fb0d8");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ff5d6c");
      text(`Points: ${points}`, 265, 36, "#ffffff");
      text("Press R to play again", 340, 24, "#9fb0d8");
    }
  }

  const keyName = (event) => (event.key.length === 1 ? event.key.toLowerCase() : event.key);

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["ArrowLeft", "ArrowRight", " "].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "Enter" || key === " "))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that returning to a stalled tab does not fast-forward the round.
    pending += Math.min(Math.max(now - previous, 0) / 1000, 0.1);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
