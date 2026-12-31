(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;

  // Fixed handling values: every key event lands 400 ms late, and the ship
  // needs 1.5 s to reach full speed or to stop.
  const INPUT_DELAY_MS = 400;
  const RAMP_SECONDS = 1.5;
  const MAX_SPEED = 360;
  const RATE = MAX_SPEED / RAMP_SECONDS;

  const SHIP_Y = H - 48;
  const SHIP_HALF = 22;
  const POINTS_PER_SECOND = 10;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const GAME_KEYS = [...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, "KeyR"];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const queue = [];
  const physicalKeys = new Set();
  const appliedKeys = new Set();

  const player = { x: W / 2, y: SHIP_Y, vx: 0 };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 8 + Math.random() * 30,
  }));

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
    spawnIn = 1;
    player.x = W / 2;
    player.vx = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    player.vx = 0;
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function enqueue(code, down) {
    queue.push({ code, down, due: performance.now() + INPUT_DELAY_MS });
  }

  window.addEventListener("keydown", (event) => {
    if (!GAME_KEYS.includes(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || physicalKeys.has(event.code)) return;
    physicalKeys.add(event.code);
    enqueue(event.code, true);
  });

  window.addEventListener("keyup", (event) => {
    if (!physicalKeys.delete(event.code)) return;
    enqueue(event.code, false);
  });

  // Keyup never arrives for keys released while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const code of physicalKeys) enqueue(code, false);
    physicalKeys.clear();
  });

  function applyInput(now) {
    while (queue.length && queue[0].due <= now) {
      const { code, down } = queue.shift();
      if (!down) {
        appliedKeys.delete(code);
        continue;
      }
      appliedKeys.add(code);
      if (code === "KeyR") startRound();
      else if (START_KEYS.includes(code) && state === "title") startRound();
    }
  }

  function steer(dt) {
    const left = LEFT_KEYS.some((k) => appliedKeys.has(k));
    const right = RIGHT_KEYS.some((k) => appliedKeys.has(k));
    const target = (Number(right) - Number(left)) * MAX_SPEED;
    const change = RATE * dt;
    player.vx += Math.max(-change, Math.min(change, target - player.vx));
    player.x += player.vx * dt;
    if (player.x < SHIP_HALF || player.x > W - SHIP_HALF) {
      player.x = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, player.x));
      player.vx = 0;
    }
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks are aimed near the ship so that parking is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed ? player.x + (Math.random() - 0.5) * 80 : Math.random() * W;
    const speed = Math.min(440, 130 + elapsed * 4) * (0.9 + Math.random() * 0.2);
    const sides = 9;
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.28),
    });
  }

  function touchesShip(rock) {
    // Two circles follow the ship's outline: the nose and the wide hull.
    const parts = [
      [0, -10, 8],
      [-10, 8, 10],
      [10, 8, 10],
      [0, 4, 12],
    ];
    return parts.some(([dx, dy, pr]) =>
      Math.hypot(rock.x - player.x - dx, rock.y - player.y - dy) < rock.r * 0.9 + pr);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    steer(dt);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.28, 1.1 - elapsed * 0.012);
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

  function text(value, y, size, color = "#e8eefc", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate((player.vx / MAX_SPEED) * 0.2);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 10);
      ctx.lineTo(7, 14);
      ctx.fill();
    }
    ctx.fillStyle = "#6ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(22, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-22, 16);
    ctx.closePath();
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
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b8a6";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#3d4a6b";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    rocks.forEach(drawRock);
    if (state !== "title") drawShip();

    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#6ee7ff");
      text("Left / Right or A / D to steer", 265, 24);
      text("Your ship is heavy: steer early", 300, 24, "#ffb347");
      text("R restarts at any time", 335, 24);
      text("Press Enter or Space to start", 420, 28);
    } else {
      text(`POINTS ${points}`, 36, 24, "#e8eefc", 20, "left");
      text(`BEST ${Math.max(best, points)}`, 36, 24, "#8fa0c8", W - 20, "right");
    }

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 210, 64, "#ff7a7a");
      text(`Points: ${points}`, 285, 36);
      text("Press R to play again", 370, 26);
    }
  }

  let last = performance.now();
  let accumulator = 0;

  function frame() {
    const now = performance.now();
    // A long gap means the tab was hidden; don't fast-forward the round.
    accumulator += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      applyInput(now - accumulator * 1000);
      update(STEP);
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
