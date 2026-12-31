(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_SPEED = 460;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = H - 44;
  // Circles approximating the ship's triangle, relative to its centre.
  const SHIP_HITBOX = [
    { x: 0, y: -10, r: 7 },
    { x: -9, y: 8, r: 10 },
    { x: 9, y: 8, r: 10 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 28,
  }));

  // Keyed by physical key, so releasing A does not cancel a held Left arrow.
  const pressed = new Map();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: player.x, y: player.y });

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
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(170 + elapsed * 6, 560) * (0.85 + Math.random() * 0.3);
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function collides(rock) {
    return SHIP_HITBOX.some((c) => {
      const dx = rock.x - (player.x + c.x);
      const dy = rock.y - (player.y + c.y);
      const reach = rock.r * 0.88 + c.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const directions = [...pressed.values()];
    const left = directions.includes("left");
    const right = directions.includes("right");
    player.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, player.x));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.17, 0.75 / (1 + elapsed / 22));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(collides)) {
      endRound();
      return;
    }
    // The epsilon absorbs floating-point drift in the accumulated step time.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb23e";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 9);
      ctx.lineTo(7, 14);
      ctx.fill();
    }
    ctx.fillStyle = "#4fe3ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 17);
    ctx.lineTo(0, 10);
    ctx.lineTo(-SHIP_HALF_WIDTH, 17);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b2a44";
    ctx.beginPath();
    ctx.arc(0, -2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    for (const [x, y] of rock.shape) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = "#8a7264";
    ctx.strokeStyle = "#d1b7a3";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6a554a";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6b7399";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      drawShip();
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks for as long as you can", 248, 22, "#b8c0e0");
      text("Move: \u2190 \u2192 or A / D     Restart: R", 296, 20, "#b8c0e0");
      text("Press Enter or Space to start", 370, 28, "#4fe3ff");
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 16, 14);
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 190, 64, "#ff6b6b");
      text(`Points: ${points}`, 272, 36, "#ffffff");
      text("Press R to play again", 354, 26, "#4fe3ff");
    }
  }

  function direction(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = direction(event);
    if (dir) {
      pressed.set(event.code || event.key, dir);
      event.preventDefault();
      return;
    }
    const isStartKey = event.key === "Enter" || event.key === " " || event.code === "Space";
    const isRestartKey = event.key.toLowerCase() === "r" || event.code === "KeyR";
    if (isStartKey) event.preventDefault();
    if (event.repeat) return;
    if (isRestartKey || (isStartKey && state === "title")) startRound();
  });

  window.addEventListener("keyup", (event) => {
    pressed.delete(event.code || event.key);
  });

  window.addEventListener("blur", () => pressed.clear());

  let last = null;
  let pending = 0;

  function frame(now) {
    if (last !== null) pending += Math.min((now - last) / 1000, 0.25);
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
