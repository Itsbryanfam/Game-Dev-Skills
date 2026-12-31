(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = H - 46;
  // Hit outline, relative to the ship centre; matches the drawn hull.
  const HULL = [[0, -22], [20, 16], [0, 9], [-20, 16]];
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
  }));

  const held = { left: new Set(), right: new Set() };
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  // Both curves ease toward a ceiling so late rounds stay hard but dodgeable.
  const ramp = (seconds) => 1 - Math.exp(-elapsed / seconds);
  const fallSpeed = () => 170 + 390 * ramp(55);
  const spawnInterval = () => 0.8 - 0.6 * ramp(45);

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX : r + Math.random() * (W - 2 * r);
    const sides = 9;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.84 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    const radius = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
      if (segmentDistance(px, py, ax, ay, bx, by) <= radius) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    shipX = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, shipX + direction * SHIP_SPEED * dt));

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

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function polygon(vertices, fill, stroke) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function text(value, y, size, color = "#eef3ff", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      polygon([[-7, 11], [0, 24 + Math.random() * 8], [7, 11]], "#ffb347");
    }
    polygon(HULL, state === "over" ? "#ff5d6c" : "#5fe0ff", "#e8fbff");
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#070a18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8d9cc8";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#8a7564", "#d2bba4");
      ctx.restore();
    }

    if (state === "title") {
      drawShip();
      text("ROCK DODGE", 170, 72, "#5fe0ff");
      text("Left / Right or A / D to move  •  R to restart", 270, 22, "#aab6da");
      text("Press Enter or Space to start", 340, 30);
      return;
    }

    drawShip();
    text(`Points: ${points}`, 30, 24, "#eef3ff", 20, "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 7, 18, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 180, 64, "#ff5d6c");
      text(`Points: ${points}`, 270, 36);
      text("Press R to play again", 350, 26, "#aab6da");
    }
  }

  function keyName(event) {
    // Fall back to the physical key on non-Latin layouts.
    const latin = /^[ -~]+$/.test(event.key);
    const name = latin ? event.key : event.code.replace(/^Key/, "");
    return name.length === 1 ? name.toLowerCase() : name;
  }

  const directionFor = { ArrowLeft: held.left, a: held.left, ArrowRight: held.right, d: held.right };

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (directionFor[key]) {
      directionFor[key].add(key);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "Enter" || key === " ") {
      if (!event.repeat && state === "title") startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    const key = keyName(event);
    directionFor[key]?.delete(key);
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Cap the catch-up so returning to a hidden tab does not fast-forward the round.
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
