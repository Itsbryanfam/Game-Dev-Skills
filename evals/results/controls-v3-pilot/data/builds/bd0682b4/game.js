(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_SPEED = 460;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 44;
  // Triangle relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [SHIP_HALF_WIDTH, 18], [-SHIP_HALF_WIDTH, 18]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let steps = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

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
    rocks = [];
    steps = 0;
    spawnIn = 0.5;
    spawned = 0;
    ship.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  // Both curves keep getting harder but level off at a rate that can still be dodged.
  const fallSpeed = (t) => 180 + 500 * (1 - Math.exp(-t / 60));
  const spawnInterval = (t) => 0.17 + 0.68 * Math.exp(-t / 45);

  function spawnRock(t) {
    spawned += 1;
    const r = 14 + Math.random() * 20;
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const aimed = spawned % 4 === 0;
    const x = aimed ? ship.x : r + Math.random() * (WIDTH - 2 * r);
    const corners = 9;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r * 1.1,
      r,
      speed: fallSpeed(t) * (0.88 + Math.random() * 0.24),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.25);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - u * dx, py - ay - u * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const radius = rock.r * 0.92;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const a = SHIP_SHAPE[i];
      const b = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, a, b) <= radius) return true;
      if ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("a");
    const right = held.has("ArrowRight") || held.has("d");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * STEP;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    steps += 1;
    const t = steps * STEP;
    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock(t);
      spawnIn += spawnInterval(t);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }

    if (rocks.some(touchesShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9d3b";
      tracePolygon([[-8, 18], [8, 18], [0, 28 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5468" : "#5ee7ff";
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = "#08213a";
    ctx.beginPath();
    ctx.arc(0, 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3bfa8";
    ctx.lineWidth = 2;
    tracePolygon(rock.shape);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6c5d51";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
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
      text("ROCK DODGE", 160, 72, "#5ee7ff");
      text("Dodge the falling rocks for as long as you can", 235, 22, "#d8def5");
      text("Move with \u2190 \u2192 or A / D", 280, 22, "#d8def5");
      text("Press Enter or Space to start", 360, 28, "#ffd166");
      text("R restarts at any time", 402, 18, "#8f9ac2");
    } else if (state === "playing") {
      text(`Points: ${points}`, 30, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ff5468");
      text(`Points: ${points}`, 265, 36, "#ffffff");
      text("Press R to play again", 345, 28, "#ffd166");
    }
  }

  const keyName = (event) => (event.key.length === 1 ? event.key.toLowerCase() : event.key);

  // Physical codes keep WASD in place on non-QWERTY layouts.
  function control(event) {
    const byCode = { KeyA: "a", KeyD: "d", KeyR: "r" };
    return byCode[event.code] || keyName(event);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = control(event);
    if (["ArrowLeft", "ArrowRight", " ", "Enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "Enter" || key === " "))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(control(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a backgrounded tab does not resume with a burst of simulation.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
