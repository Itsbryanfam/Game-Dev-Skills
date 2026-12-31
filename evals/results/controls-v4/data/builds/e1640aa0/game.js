(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 500;
  const SHIP_SPEED = 420;
  const SHIP_HALF_WIDTH = 20;
  const POINTS_PER_SECOND = 10;
  // Ship outline relative to its position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -22], [SHIP_HALF_WIDTH, 16], [0, 8], [-SHIP_HALF_WIDTH, 16]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 30,
  }));

  let state = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    telemetry("start");
    setPoints(0);
  }

  const fallSpeed = () => Math.min(170 + elapsed * 6, 640);
  const spawnInterval = () => Math.max(0.9 - elapsed * 0.012, 0.22);

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: r + Math.random() * (WIDTH - 2 * r),
      y: -r,
      r,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      outline: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.18);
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
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    const radius = rock.r * 0.88;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) < radius) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;

    const left = held.has("ArrowLeft") || held.has("a");
    const right = held.has("ArrowRight") || held.has("d");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, shipX));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    if (rocks.some(hitsShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = "center") {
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
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-7, 12], [0, 24 + Math.random() * 8], [7, 12]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#6fe3ff";
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = "#0b2a44";
    ctx.beginPath();
    ctx.arc(0, -3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.outline);
    ctx.fillStyle = "#8a7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b8a4";
    ctx.stroke();
    ctx.fillStyle = "#6b5e52";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8892b0";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 245, 22, "#a9b4d0");
      text("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 290, 20, "#a9b4d0");
      text("Press Enter or Space to start", WIDTH / 2, 370, 28, "#6fe3ff");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 20, 30, 24, "#ffffff", "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text("GAME OVER", WIDTH / 2, 190, 64, "#ff5a5a");
    text(`Points: ${points}`, WIDTH / 2, 270, 36, "#ffffff");
    text("Press R to play again", WIDTH / 2, 350, 26, "#6fe3ff");
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "a", "d", "r", "Enter", " "]);
  const normalize = (key) => (key.length === 1 ? key.toLowerCase() : key);

  window.addEventListener("keydown", (event) => {
    const key = normalize(event.key);
    // Leave browser shortcuts such as Ctrl+R alone.
    if (!GAME_KEYS.has(key) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "Enter" || key === " "))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(normalize(event.key)));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab does not fast-forward the round.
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
