(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = HEIGHT - 42;
  const POINTS_PER_SECOND = 10;
  // Offsets from the ship's centre, used for both drawing and collision.
  const HULL = [[0, -22], [9, -4], [22, 14], [0, 8], [-22, 14], [-9, -4]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  let state = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let lastFrame = null;
  let accumulator = 0;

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
    accumulator = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    const sides = 9 + Math.floor(Math.random() * 4);
    const baseSpeed = Math.min(170 + elapsed * 6, 640);
    rocks.push({
      x: radius + Math.random() * (WIDTH - radius * 2),
      y: -radius * 1.2,
      radius,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.84 + Math.random() * 0.26);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    const reach = rock.radius * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
      if (distanceToSegment(px, py, HULL[i], HULL[j]) <= reach) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    return inside;
  }

  function update(dt) {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.16, 0.8 * Math.exp(-elapsed / 45));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.2 < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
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
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-6, 10], [0, 22 + Math.random() * 8], [6, 10]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ce1ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#05070f";
    ctx.beginPath();
    ctx.arc(0, -3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8a7563";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b29a";
    ctx.stroke();
    ctx.fillStyle = "#665548";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.radius * 0.3, rock.radius * 0.3, rock.radius * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color = "#eef4ff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0e1c";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6f7fa8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 22, "#eef4ff", 18, "left");
    } else if (state === "title") {
      text("ROCK DODGE", 170, 76, "#5ce1ff");
      text("Dodge the falling rocks. Survive to score.", 248, 22);
      text("Move: \u2190 \u2192 or A / D      Restart: R", 292, 20, "#9fb0d8");
      text("Press Enter or Space to start", 366, 28, "#ffd166");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 190, 68, "#ff5d5d");
      text(`Points: ${points}`, 275, 40);
      text("Press R to play again", 355, 26, "#ffd166");
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  function frame(now) {
    // Capped so a background tab does not fast-forward the round on return.
    const delta = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    if (state !== "over") {
      for (const star of stars) star.y = (star.y + star.speed * delta) % HEIGHT;
    }
    if (state === "playing") {
      accumulator += delta;
      while (accumulator >= STEP && state === "playing") {
        update(STEP);
        accumulator -= STEP;
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("resize", resize);

  resize();
  requestAnimationFrame(frame);
})();
