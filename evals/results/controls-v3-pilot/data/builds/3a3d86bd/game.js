(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_Y = HEIGHT - 44;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_SPEED = 430;
  // Nose, right wing, left wing, relative to the ship's centre.
  const HULL = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  canvas.width = WIDTH * ratio;
  canvas.height = HEIGHT * ratio;
  ctx.scale(ratio, ratio);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;

  const held = new Map();

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function startRound() {
    state = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    spawned = 0;
    log("start");
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  const fallSpeed = () => Math.min(170 + elapsed * 5, 620);
  const spawnInterval = () => Math.max(0.85 * Math.exp(-elapsed / 50), 0.2);

  function spawnRock() {
    const radius = 14 + Math.random() * 24;
    spawned += 1;
    // Every fourth rock targets the ship so that sitting still is never safe.
    const x = spawned % 4 === 0
      ? shipX
      : radius + Math.random() * (WIDTH - radius * 2);
    const sides = 9;
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.85 + Math.random() * 0.25);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0), 1);
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }

  function touchesShip(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    const reach = rock.radius * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const pressed = [...held.values()];
    return (pressed.includes(1) ? 1 : 0) - (pressed.includes(-1) ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    shipX = Math.min(
      Math.max(shipX + direction() * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function polygon(vertices, fill, stroke) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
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
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      const flame = 24 + Math.random() * 8;
      polygon([[-7, 14], [7, 14], [0, flame]], "#ffb347");
    }
    polygon(HULL, state === "over" ? "#ff5d5d" : "#5ee7ff", "#e8fbff");
    polygon([[0, -10], [6, 6], [-6, 6]], "#0b3a55");
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape, "#7d6b5d", "#c4ad98");
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#5f5046";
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
    ctx.fillStyle = "#0a0e1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#7f8bb5";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 76, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#c9d2f0");
      text("Move: \u2190 \u2192 or A D     Restart: R", 292, 20, "#8f9ac4");
      text("Press Enter or Space to start", 366, 28, "#ffffff");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 18, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 185, 68, "#ff7a7a");
      text(`Points: ${points}`, 272, 36, "#ffffff");
      text("Press R to play again", 356, 26, "#c9d2f0");
    }
  }

  function keyName(event) {
    const key = event.key.toLowerCase();
    // Non-Latin layouts report other letters, so fall back to the physical key.
    if (key.length === 1 && key > "\u007f" && event.code.startsWith("Key")) {
      return event.code.slice(3).toLowerCase();
    }
    return key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    const move = key === "arrowleft" || key === "a" ? -1
      : key === "arrowright" || key === "d" ? 1
      : 0;

    if (move) {
      // Keyed by physical key so a Shift change between press and release cannot leave it stuck.
      held.set(event.code || key, move);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "enter" || key === " ") {
      if (!event.repeat && state === "title") startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || keyName(event));
  });

  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max((now - last) / 1000, 0), MAX_FRAME);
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
