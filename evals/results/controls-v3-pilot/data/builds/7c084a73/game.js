(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_HALF_W = 18;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  // Ship outline relative to its centre; used for both drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_W, 16], [0, 8], [-SHIP_HALF_W, 16]];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let points = 0;
  let clock = 0;
  const held = new Map();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 40,
  }));

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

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
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    spawnCount = 0;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const r = 14 + Math.random() * 22;
    spawnCount += 1;
    // Every third rock aims at the ship so that no spot stays safe.
    const aimed = spawnCount % 3 === 0;
    const x = aimed ? shipX : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(Math.max(x, r), W - r),
      y: -r,
      r,
      vy: (190 + 390 * ramp) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.22),
    });
    spawnIn = (0.62 - 0.42 * ramp) * (0.75 + Math.random() * 0.5);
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
      if (segmentDistance(px, py, ax, ay, bx, by) < radius) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function direction() {
    const dirs = [...held.values()];
    return (dirs.includes(1) ? 1 : 0) - (dirs.includes(-1) ? 1 : 0);
  }

  function update(dt) {
    clock += dt;
    if (state === "over") return;

    for (const star of stars) star.y = (star.y + star.speed * dt) % H;
    if (state !== "playing") return;

    elapsed += dt;
    shipX = Math.min(Math.max(shipX + direction() * SHIP_SPEED * dt, SHIP_HALF_W), W - SHIP_HALF_W);

    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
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
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      ctx.fillStyle = "#ffa53d";
      tracePolygon([[-7, 12], [0, 24 + Math.sin(clock * 45) * 5], [7, 12]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#5ee6ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#08202b";
    ctx.beginPath();
    ctx.arc(0, -4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape.map((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      return [Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k];
    }));
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d3bfa9";
    ctx.stroke();
    ctx.fillStyle = "#6b5c50";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#9aa6d6";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 160, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 232, 22, "#b9c3ee");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 290, 22, "#b9c3ee");
      text("Press Enter or Space to start", 370, 28, "#5ee6ff");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 185, 64, "#ff6b6b");
      text(`Points: ${points}`, 270, 40, "#ffffff");
      text("Press R, Enter or Space to play again", 360, 26, "#5ee6ff");
    }
  }

  function keyName(event) {
    // Falls back to the physical key so non-Latin layouts can still play.
    if (/^Key[ADR]$/.test(event.code) && !/^[a-z]$/i.test(event.key)) {
      return event.code.slice(3).toLowerCase();
    }
    return event.key.length === 1 ? event.key.toLowerCase() : event.key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    const dir = key === "ArrowLeft" || key === "a" ? -1 : key === "ArrowRight" || key === "d" ? 1 : 0;
    const confirm = key === "Enter" || key === " ";
    if (!dir && !confirm && key !== "r") return;
    event.preventDefault();

    if (dir) held.set(event.code || key, dir);
    else if (!event.repeat && (key === "r" || state !== "playing")) startRound();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || keyName(event));
  });

  window.addEventListener("blur", () => held.clear());

  function fit() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
  }
  window.addEventListener("resize", fit);
  fit();

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or hidden tab does not fast-forward the round.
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
