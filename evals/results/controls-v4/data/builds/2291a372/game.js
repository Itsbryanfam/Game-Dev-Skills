(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 22;
  const SHIP_Y = HEIGHT - 44;
  const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.6;
    spawnCount = 0;
    player.x = WIDTH / 2;
    telemetry("start");
    telemetry("points", { v: points });
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 24;
    spawnCount += 1;
    // Every third rock is aimed at the ship, so standing still is never safe.
    const x = spawnCount % 3 === 0
      ? player.x
      : radius + Math.random() * (WIDTH - 2 * radius);
    const fallSpeed = Math.min(190 + elapsed * 6, 800);

    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: fallSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.22),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const corners = [
      [player.x, player.y - SHIP_HALF_HEIGHT],
      [player.x + SHIP_HALF_WIDTH, player.y + SHIP_HALF_HEIGHT],
      [player.x - SHIP_HALF_WIDTH, player.y + SHIP_HALF_HEIGHT],
    ];
    const reach = rock.radius * 0.9;
    let inside = true;

    for (let i = 0; i < 3; i += 1) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, ax, ay, bx, by) <= reach) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    player.x = Math.min(
      Math.max(player.x + direction() * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.8 / (1 + elapsed / 25), 0.14);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    if (rocks.some(touchesShip)) endRound();
  }

  function text(value, x, y, size, color = "#eef2ff", align = "center") {
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    const { x, y } = player;

    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(x - 7, y + SHIP_HALF_HEIGHT - 4);
      ctx.lineTo(x, y + SHIP_HALF_HEIGHT + 8 + Math.random() * 7);
      ctx.lineTo(x + 7, y + SHIP_HALF_HEIGHT - 4);
      ctx.fill();
    }

    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ce1e6";
    ctx.beginPath();
    ctx.moveTo(x, y - SHIP_HALF_HEIGHT);
    ctx.lineTo(x + SHIP_HALF_WIDTH, y + SHIP_HALF_HEIGHT);
    ctx.lineTo(x, y + SHIP_HALF_HEIGHT - 8);
    ctx.lineTo(x - SHIP_HALF_WIDTH, y + SHIP_HALF_HEIGHT);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(x, y + 2, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.radius * scale, Math.sin(a) * rock.radius * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d6c3ae";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5b4f";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#56618f";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 170, 72, "#5ce1e6");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 244, 22);
      text("Move with \u2190 \u2192 or A / D", WIDTH / 2, 290, 20, "#aab4d8");
      text("R restarts at any time", WIDTH / 2, 320, 20, "#aab4d8");
      text("Press Enter or Space to start", WIDTH / 2, 390, 26, "#ffd166");
    } else if (state === "playing") {
      text(`Points: ${points}`, 20, 28, 24, "#eef2ff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 180, 64, "#ff5d5d");
      text(`Points: ${points}`, WIDTH / 2, 262, 40);
      text(`Best this visit: ${best}`, WIDTH / 2, 310, 20, "#aab4d8");
      text("Press R to play again", WIDTH / 2, 390, 26, "#ffd166");
    }
  }

  const gameKeys = new Set(["arrowleft", "arrowright", "a", "d", "r", "enter", " "]);
  const codeKeys = { KeyA: "a", KeyD: "d", KeyR: "r" };

  // Physical key codes keep A, D and R in place on non-Latin keyboard layouts.
  function keyName(event) {
    const key = event.key.toLowerCase();
    if (/^[^a-z]$/.test(key) && codeKeys[event.code]) return codeKeys[event.code];
    return key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (!gameKeys.has(key)) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    if (key === "r") startRound();
    else if (state === "title" && (key === "enter" || key === " ")) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab does not fast-forward the round.
    pending += Math.min((now - last) / 1000, 0.1);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }

    const scale = Math.max(1, (canvas.clientWidth / WIDTH) * window.devicePixelRatio);
    if (canvas.width !== Math.round(WIDTH * scale)) {
      canvas.width = Math.round(WIDTH * scale);
      canvas.height = Math.round(HEIGHT * scale);
    }
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
