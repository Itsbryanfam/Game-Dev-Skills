(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const SHIP_SPEED = 430;
  const SHIP_Y = HEIGHT - 45;
  const SHIP_HALF_WIDTH = 20;
  // Smaller than the drawn ship so that grazing a wing tip feels fair.
  const SHIP_HIT_RADIUS = 14;
  const POINTS_PER_SECOND = 10;
  // Stops a player who is still tapping Space or Enter from skipping the score.
  const REPLAY_DELAY = 0.5;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let overTime = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    player.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.6;
    log("start");
  }

  function endRound() {
    state = "over";
    overTime = 0;
    log("hit");
    log("game_over", { points });
  }

  const fallSpeed = () => Math.min(180 + elapsed * 6, 620);
  const spawnInterval = () => Math.max(0.85 - elapsed * 0.01, 0.2);

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    // Some rocks aim at the ship so that standing still is never safe.
    const x = Math.random() < 0.2
      ? player.x
      : radius + Math.random() * (WIDTH - radius * 2);
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.28),
    });
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state === "over") overTime += dt;
    if (state !== "playing") return;

    const direction =
      (held.has("ArrowRight") || held.has("d") ? 1 : 0) -
      (held.has("ArrowLeft") || held.has("a") ? 1 : 0);
    player.x = Math.min(
      Math.max(player.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH,
    );

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const crashed = rocks.some(
      (rock) =>
        Math.hypot(rock.x - player.x, rock.y - player.y) <
        rock.radius * 0.9 + SHIP_HIT_RADIUS,
    );
    if (crashed) {
      endRound();
      return;
    }

    // The epsilon absorbs float drift from summing many fixed steps.
    const total = Math.floor(elapsed * POINTS_PER_SECOND + 1e-6);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function drawShip() {
    const { x, y } = player;
    if (state === "playing") {
      ctx.fillStyle = "#ffa63d";
      ctx.beginPath();
      ctx.moveTo(x - 7, y + 14);
      ctx.lineTo(x, y + 24 + Math.random() * 7);
      ctx.lineTo(x + 7, y + 14);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ce1e6";
    ctx.beginPath();
    ctx.moveTo(x, y - 22);
    ctx.lineTo(x + SHIP_HALF_WIDTH, y + 16);
    ctx.lineTo(x, y + 9);
    ctx.lineTo(x - SHIP_HALF_WIDTH, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(x, y - 3, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      const r = rock.radius * scale;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b7a5";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6c5c50";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(content, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#5a6690";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    if (state === "title") {
      text("ROCK DODGE", 170, 80, "#ffd166");
      text("Dodge the falling rocks. Survive to score.", 255, 22, "#e8ecff");
      text("Move: Left / Right or A / D", 310, 20, "#9aa6d1");
      text("Restart: R", 340, 20, "#9aa6d1");
      text("Press Enter or Space to start", 410, 26, "#5ce1e6");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`POINTS ${points}`, 28, 24, "#e8ecff", 20, "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 8, 18, 0.75)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text("GAME OVER", 180, 70, "#ff5d5d");
    text(`Points: ${points}`, 275, 40, "#ffd166");
    text("Press R, Enter or Space to play again", 370, 24, "#5ce1e6");
  }

  const normalizeKey = (key) => (key.length === 1 ? key.toLowerCase() : key);

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = normalizeKey(event.key);
    if (key === " " || key === "Enter" || key.startsWith("Arrow")) {
      event.preventDefault();
    }
    held.add(key);
    if (event.repeat) return;

    const confirm = key === " " || key === "Enter";
    if (state === "title") {
      if (confirm) startRound();
    } else if (key === "r" || (state === "over" && confirm && overTime >= REPLAY_DELAY)) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    held.delete(normalizeKey(event.key));
  });
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab cannot fast-forward the round.
    pending += Math.min(Math.max((now - last) / 1000, 0), 0.1);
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
