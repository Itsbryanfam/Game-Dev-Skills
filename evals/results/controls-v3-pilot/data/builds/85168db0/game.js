(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  // Smaller than the drawn ship so that near misses feel fair.
  const SHIP_HIT_RADIUS = 15;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const player = { x: W / 2, y: H - 48 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 38,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry("points", { v });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    spawnCount = 0;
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
    spawnCount += 1;
    // Every fourth rock is aimed at the ship, so standing still is never safe.
    const x = spawnCount % 4 === 0 ? player.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(190 + elapsed * 7, 620) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.24);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function direction() {
    const left = held.has("left");
    const right = held.has("right");
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    player.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(W - SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * dt)
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const crashed = rocks.some(
      (rock) => Math.hypot(rock.x - player.x, rock.y - player.y) < rock.r * 0.9 + SHIP_HIT_RADIUS
    );
    if (crashed) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(7, 14);
      ctx.fill();
    }

    ctx.fillStyle = state === "over" ? "#ff5d6c" : "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF_WIDTH, 18);
    ctx.lineTo(0, 10);
    ctx.lineTo(-SHIP_HALF_WIDTH, 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#0b1030";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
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
    ctx.strokeStyle = "#d3bfa8";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5c50";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1030";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8f9bd1";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 160, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", 240, 24, "#e8ecff");
      text("Move with \u2190 \u2192 or A / D", 280, 24, "#e8ecff");
      text("Press Enter or Space to start", 360, 30, "#ffd166");
      text("R restarts at any time", 400, 18, "#8f9bd1");
    } else if (state === "playing") {
      text(`Points: ${points}`, 30, 26, "#e8ecff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 180, 68, "#ff5d6c");
      text(`Points: ${points}`, 270, 40, "#e8ecff");
      text("Press R to play again", 350, 30, "#ffd166");
    }
  }

  function keyName(event) {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "ArrowLeft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "ArrowRight" || key === "d" || event.code === "KeyD") return "right";
    if (key === "r" || event.code === "KeyR") return "restart";
    if (key === "Enter" || key === " " || event.code === "Space") return "confirm";
    return null;
  }

  // Tracked per physical key so releasing A does not cancel a held Left arrow.
  const pressed = new Map();

  function syncHeld() {
    held.clear();
    for (const name of pressed.values()) held.add(name);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();

    if (name === "left" || name === "right") {
      pressed.set(event.code || name, name);
      syncHeld();
    } else if (!event.repeat) {
      if (name === "restart" || (name === "confirm" && state === "title")) startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    if (name !== "left" && name !== "right") return;
    pressed.delete(event.code || name);
    syncHeld();
  });

  window.addEventListener("blur", () => {
    pressed.clear();
    syncHeld();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a background tab does not fast-forward the round.
    pending += Math.min((now - last) / 1000, 0.1);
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
