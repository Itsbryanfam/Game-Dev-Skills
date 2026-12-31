(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_NOSE = 22;
  const SHIP_TAIL = 14;
  const SHIP_Y = HEIGHT - 40;

  // Every Nth rock drops on the ship, so parking in one spot is never safe.
  const AIMED_EVERY = 4;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    alpha: 0.2 + Math.random() * 0.5,
  }));

  const player = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Map();

  let state = "title";
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnTimer = 0;
  let spawned = 0;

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
    player.x = WIDTH / 2;
    rocks = [];
    steps = 0;
    spawnTimer = 0.6;
    spawned = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock(elapsed) {
    spawned += 1;
    const r = 14 + Math.random() * 20;
    const aimed = spawned % AIMED_EVERY === 0;
    const x = aimed ? player.x : Math.random() * WIDTH;
    const speed = Math.min(720, 180 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 9 }, () => 0.82 + Math.random() * 0.18);
    rocks.push({
      x: Math.max(r, Math.min(WIDTH - r, x)),
      y: -r,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const radius = rock.r * 0.9;
    const top = player.y - SHIP_NOSE;
    const bottom = player.y + SHIP_TAIL;
    const left = player.x - SHIP_HALF_WIDTH;
    const right = player.x + SHIP_HALF_WIDTH;

    if (rock.y >= top && rock.y <= bottom) {
      const halfAtY = SHIP_HALF_WIDTH * ((rock.y - top) / (bottom - top));
      if (Math.abs(rock.x - player.x) <= halfAtY) return true;
    }
    return (
      distanceToSegment(rock.x, rock.y, player.x, top, left, bottom) < radius ||
      distanceToSegment(rock.x, rock.y, player.x, top, right, bottom) < radius ||
      distanceToSegment(rock.x, rock.y, left, bottom, right, bottom) < radius
    );
  }

  function direction() {
    let left = false;
    let right = false;
    for (const dir of held.values()) {
      if (dir < 0) left = true;
      else right = true;
    }
    return Number(right) - Number(left);
  }

  function update() {
    if (state !== "playing") return;

    steps += 1;
    const elapsed = steps * STEP;

    player.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * STEP),
    );

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(elapsed);
      spawnTimer += Math.max(0.18, 0.8 - elapsed * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }

    setPoints(Math.floor(steps / STEPS_PER_POINT));

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }

    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);
  }

  function drawShip() {
    const { x, y } = player;

    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      ctx.beginPath();
      ctx.moveTo(x - 7, y + SHIP_TAIL);
      ctx.lineTo(x, y + SHIP_TAIL + 8 + Math.random() * 7);
      ctx.lineTo(x + 7, y + SHIP_TAIL);
      ctx.fill();
    }

    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(x, y - SHIP_NOSE);
    ctx.lineTo(x + SHIP_HALF_WIDTH, y + SHIP_TAIL);
    ctx.lineTo(x - SHIP_HALF_WIDTH, y + SHIP_TAIL);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#0b2a3a";
    ctx.beginPath();
    ctx.arc(x, y + 1, 5, 0, Math.PI * 2);
    ctx.fill();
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
    ctx.fillStyle = "#8d8377";
    ctx.strokeStyle = "#c9bfae";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b6258";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(content, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.fillText(content, WIDTH / 2, y);
  }

  function render() {
    ctx.fillStyle = "#0b0f1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (const star of stars) {
      ctx.fillStyle = `rgba(255, 255, 255, ${star.alpha})`;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 190, 72, "#ffffff");
      text("Press Enter or Space to start", 285, 28, "#5ee7ff");
      text("Move: \u2190 \u2192 or A D      Restart: R", 335, 20, "#aab3cc");
      return;
    }

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 13, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 210, 64, "#ff5d5d");
      text(`Points: ${points}`, 290, 36, "#ffffff");
      text("Press R to play again", 355, 26, "#5ee7ff");
      return;
    }

    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.fillText(`Points: ${points}`, 18, 36);
  }

  const MOVE_KEYS = {
    arrowleft: -1,
    a: -1,
    keya: -1,
    arrowright: 1,
    d: 1,
    keyd: 1,
  };

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const code = event.code.toLowerCase();

    const dir = MOVE_KEYS[key] ?? MOVE_KEYS[code];
    if (dir) {
      event.preventDefault();
      held.set(code || key, dir);
      return;
    }

    const isStart = key === "enter" || key === " " || code === "space";
    if (isStart) event.preventDefault();
    if (event.repeat) return;

    if (key === "r" || code === "keyr") startRound();
    else if (isStart && state === "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code.toLowerCase() || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Clamped so a backgrounded tab does not fast-forward the round on return.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
