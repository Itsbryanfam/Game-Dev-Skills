(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 440;
  const SHIP_HALF_W = 20;
  const SHIP_Y = HEIGHT - 40;
  const POINTS_PER_SECOND = 10;

  // Hull outline relative to the ship's center; used for both drawing and collision.
  const HULL = [[0, -22], [SHIP_HALF_W, 16], [0, 9], [-SHIP_HALF_W, 16]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    depth: 0.3 + Math.random() * 0.7,
  }));

  const player = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();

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

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    spawnCount = 0;
    points = 0;
    player.x = WIDTH / 2;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const fallSpeed = (t) => Math.min(190 + t * 5, 640);
  const spawnInterval = (t) => Math.max(0.8 / (1 + t / 28), 0.17);

  function spawnRock() {
    spawnCount += 1;
    const r = 14 + Math.random() * 20;
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const x = spawnCount % 4 === 0 ? player.x : Math.random() * WIDTH;
    const sides = 9;
    rocks.push({
      x,
      y: -r,
      r,
      speed: fallSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.25);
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

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const radius = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= radius) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function moveStars(dt) {
    for (const star of stars) {
      star.y = (star.y + star.depth * 40 * dt) % HEIGHT;
    }
  }

  function update(dt) {
    moveStars(dt);
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF_W, Math.min(WIDTH - SHIP_HALF_W, player.x));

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
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    if (rocks.some(touchesShip)) endRound();
  }

  function polygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      polygon([[-7, 12], [0, 22 + Math.random() * 10], [7, 12]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee6ff";
    polygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#08324a";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#cdbba8";
    ctx.stroke();
    ctx.fillStyle = "#6c5d51";
    ctx.beginPath();
    ctx.arc(rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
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
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#c9d6ff";
    for (const star of stars) {
      ctx.globalAlpha = star.depth * 0.7;
      ctx.fillRect(star.x, star.y, 2, 2);
    }
    ctx.globalAlpha = 1;

    rocks.forEach(drawRock);
    if (state !== "title") drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#5ee6ff");
      text("Dodge the falling rocks. Survive to score.", 250, 24, "#c9d6ff");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 300, 22, "#8b9ac4");
      text("Press Enter or Space to start", 380, 28, "#ffffff");
      drawShip();
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ff5d5d");
      text(`Points: ${points}`, 260, 40, "#ffffff");
      text(`Best: ${best}`, 310, 22, "#8b9ac4");
      text("Press R to play again", 390, 28, "#ffffff");
    }
  }

  const GAME_KEYS = ["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "Space"];

  function keyName(event) {
    if (GAME_KEYS.includes(event.code)) return event.code;
    // Fall back to the typed key for input sources that do not report a physical code.
    if (event.code) return null;
    if (event.key === " ") return "Space";
    if (/^[adr]$/i.test(event.key)) return "Key" + event.key.toUpperCase();
    return event.key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (!GAME_KEYS.includes(key)) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "KeyR" || (state === "title" && (key === "Enter" || key === "Space"))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that a stalled or hidden tab pauses the round instead of skipping ahead.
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
