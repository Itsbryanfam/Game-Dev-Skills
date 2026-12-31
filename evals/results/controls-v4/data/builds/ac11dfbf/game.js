(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HIT_RADIUS = 14;
  const SHIP_Y = H - 42;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: Math.random() * 1.4 + 0.4,
    speed: Math.random() * 30 + 10,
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
    spawnIn = 0.6;
    spawned = 0;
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
    const r = 14 + Math.random() * 20;
    spawned += 1;
    // Every fourth rock targets the ship so that no spot stays safe.
    const x = spawned % 4 === 0
      ? Math.min(W - r, Math.max(r, player.x))
      : r + Math.random() * (W - 2 * r);
    const speed = Math.min(620, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const outline = Array.from({ length: 10 }, () => 0.78 + Math.random() * 0.3);
    rocks.push({ x, y: -r, r, speed, outline, angle: 0, spin: (Math.random() - 0.5) * 3 });
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.16, 0.75 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    // The 0.9 factor forgives grazes against the jagged outline.
    const hit = rocks.some(
      (rock) => Math.hypot(rock.x - player.x, rock.y - player.y) < rock.r * 0.9 + SHIP_HIT_RADIUS
    );
    if (hit) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffae42";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(7, 14);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ce1ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 8);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.outline.forEach((scale, i) => {
      const a = (i / rock.outline.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d4c3b0";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(value, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8890b5";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.r, star.r);
    }

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#5ce1ff");
      text("Dodge the falling rocks for as long as you can", 250, 24, "#e8ecff");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 300, 20, "#aab2d5");
      text("Press Enter or Space to start", 380, 28, "#ffd166");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#e8ecff");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", 190, 64, "#ff5d5d");
    text(`Points: ${points}`, 270, 36, "#e8ecff");
    text("Press R to play again", 350, 28, "#ffd166");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " " || key === "enter") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  // Keyup events are lost while the window is unfocused.
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
