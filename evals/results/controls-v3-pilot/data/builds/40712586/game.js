(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;

  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 46;
  // Hull outline relative to the ship centre; used for both drawing and collision.
  const HULL = [
    { x: 0, y: -24 },
    { x: SHIP_HALF_WIDTH, y: 18 },
    { x: 0, y: 10 },
    { x: -SHIP_HALF_WIDTH, y: 18 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 48,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const held = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;
  let points = 0;
  let best = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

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
    elapsed = 0;
    spawnTimer = 0.6;
    spawnCount = 0;
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  // Both ramps approach a limit, so the game keeps getting harder but stays playable.
  const spawnInterval = (t) => 0.2 + 0.65 * Math.exp(-t / 35);
  const fallSpeed = (t) => 190 + 390 * (1 - Math.exp(-t / 50));

  function spawnRock() {
    const radius = 13 + Math.random() * 21;
    spawnCount += 1;
    // Every fourth rock is aimed at the ship so that no spot is safe to sit in.
    const aimed = spawnCount % 4 === 0;
    const x = aimed ? player.x : radius + Math.random() * (WIDTH - radius * 2);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed: fallSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.85 + Math.random() * 0.2);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const reach = rock.radius * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const a = HULL[i];
      const b = HULL[j];
      if (distanceToSegment(px, py, a, b) <= reach) return true;
      if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > HEIGHT) {
        star.y -= HEIGHT;
        star.x = Math.random() * WIDTH;
      }
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    player.x = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePolygon([
        { x: -7, y: 12 },
        { x: 0, y: 24 + Math.random() * 8 },
        { x: 7, y: 12 },
      ]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ce1e6";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b1b33";
    ctx.beginPath();
    ctx.arc(0, -2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#7d6b63";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b3a3";
    ctx.stroke();
    ctx.fillStyle = "#5c4e49";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color = "#f4f7ff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0e24";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8f9bd1";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 150, 72, "#5ce1e6");
      text("Steer with ← → or A / D", 250, 24);
      text("Dodge the falling rocks. Survive to score.", 288, 20, "#aab4e0");
      text("Press Enter or Space to start", 360, 28, "#ffd166");
      text("R restarts at any time during a round", 400, 18, "#aab4e0");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#f4f7ff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 170, 64, "#ff5d5d");
      text(`Points: ${points}`, 260, 36);
      text(`Best this visit: ${best}`, 304, 20, "#aab4e0");
      text("Press R to play again", 380, 28, "#ffd166");
    }
  }

  const GAME_KEYS = ["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"];

  // Letters follow the printed key (so A is A on any layout); other keys use the physical code.
  function keyId(event) {
    const letter = event.key && event.key.toLowerCase();
    if (letter === "a" || letter === "d" || letter === "r") return "Key" + letter.toUpperCase();
    if (/^[a-z]$/.test(letter || "")) return null;
    if (event.key === " ") return "Space";
    if (event.key === "Enter" || event.key === "ArrowLeft" || event.key === "ArrowRight") return event.key;
    return event.code;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyId(event);
    if (!GAME_KEYS.includes(key)) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "KeyR" && state !== "title") {
      startRound();
    } else if (state === "title" && (key === "Enter" || key === "NumpadEnter" || key === "Space")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    held.delete(keyId(event));
  });

  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a hidden tab does not fast-forward the round.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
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
