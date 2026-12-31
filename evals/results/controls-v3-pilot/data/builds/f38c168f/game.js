(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;

  const INPUT_DELAY = 0.4;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;
  const MAX_SPEED = 420;

  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_Y = 490;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HIT_RADIUS = 16;

  const KEYS = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    Enter: "start", NumpadEnter: "start", Space: "start",
    KeyR: "restart",
  };

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const player = { x: WIDTH / 2, y: SHIP_Y, vx: 0 };
  const queue = [];
  const physical = new Set();
  const applied = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function enqueue(code, down, time) {
    queue.push({ code, down, due: time / 1000 + INPUT_DELAY });
  }

  window.addEventListener("keydown", (event) => {
    if (!KEYS[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || physical.has(event.code)) return;
    physical.add(event.code);
    enqueue(event.code, true, performance.now());
  });

  window.addEventListener("keyup", (event) => {
    if (!physical.delete(event.code)) return;
    event.preventDefault();
    enqueue(event.code, false, performance.now());
  });

  // Keyup is never delivered once focus is lost.
  window.addEventListener("blur", () => {
    for (const code of physical) enqueue(code, false, performance.now());
    physical.clear();
  });

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnTimer = 0.5;
    player.x = WIDTH / 2;
    player.vx = 0;
    log("start");
    log("points", { v: 0 });
  }

  function applyInput({ code, down }) {
    if (!down) {
      applied.delete(code);
      return;
    }
    applied.add(code);
    const action = KEYS[code];
    if (action === "start" && state === "title") startRound();
    else if (action === "restart" && state !== "title") startRound();
  }

  function held(action) {
    for (const code of applied) if (KEYS[code] === action) return true;
    return false;
  }

  function movePlayer(dt) {
    const direction = held("right") - held("left");
    const target = direction * MAX_SPEED;
    // Slowing down (including the first half of a reversal) uses the decel rate.
    const braking = player.vx !== 0 && Math.sign(player.vx) !== direction;
    const rate = MAX_SPEED / (braking ? DECEL_TIME : ACCEL_TIME);
    const limit = braking && direction !== 0 ? 0 : target;
    if (player.vx < limit) player.vx = Math.min(limit, player.vx + rate * dt);
    else player.vx = Math.max(limit, player.vx - rate * dt);

    player.x += player.vx * dt;
    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, player.x));
    if (clamped !== player.x) {
      player.x = clamped;
      player.vx = 0;
    }
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 20;
    // Some rocks are aimed near the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed
      ? player.x + (Math.random() - 0.5) * 80
      : radius + Math.random() * (WIDTH - radius * 2);
    const baseSpeed = Math.min(430, 150 + elapsed * 4);
    rocks.push({
      x: Math.max(radius, Math.min(WIDTH - radius, x)),
      y: -radius,
      radius,
      speed: baseSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2,
      shape: Array.from({ length: 10 }, () => 0.8 + Math.random() * 0.25),
    });
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    movePlayer(dt);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.3, 1.1 - elapsed * 0.012);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    const struck = rocks.some((rock) =>
      Math.hypot(rock.x - player.x, rock.y - player.y) < rock.radius * 0.9 + SHIP_HIT_RADIUS);
    if (struck) {
      state = "over";
      player.vx = 0;
      log("hit");
      log("game_over", { points });
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing" && (held("left") || held("right"))) {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 10);
      ctx.lineTo(7, 14);
      ctx.fill();
    }
    ctx.rotate((player.vx / MAX_SPEED) * 0.22);
    ctx.fillStyle = state === "over" ? "#ff5d6c" : "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b2a3a";
    ctx.beginPath();
    ctx.arc(0, -4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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
    ctx.strokeStyle = "#c9b6a3";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color = "#eef2ff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(value, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0c1b";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#59618a";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#5ee7ff");
      text("Survive the falling rocks", 230, 24);
      text("Move: \u2190 \u2192 or A / D      Restart: R", 310, 22, "#aab3d6");
      text("Your ship is heavy: controls respond late and it drifts. Plan ahead.", 345, 18, "#aab3d6");
      text("Press Enter or Space to start", 410, 28, "#ffd166");
    } else if (state === "playing") {
      ctx.fillStyle = "#eef2ff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`Points: ${points}`, 20, 36);
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 210, 64, "#ff5d6c");
      text(`Points: ${points}`, 280, 36);
      text("Press R to play again", 360, 26, "#ffd166");
    }
  }

  let last = performance.now() / 1000;

  function frame() {
    const now = performance.now() / 1000;
    let time = Math.max(last, now - 0.1);
    while (now - time >= STEP) {
      time += STEP;
      while (queue.length && queue[0].due <= time) applyInput(queue.shift());
      update(STEP);
    }
    last = time;
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
