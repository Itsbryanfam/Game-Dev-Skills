(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 60;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = H - 44;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Map();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  let screen = "title";
  let rocks = [];
  let elapsed = 0;
  let ticks = 0;
  let spawnIn = 0;
  let points = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    screen = "playing";
    rocks = [];
    elapsed = 0;
    ticks = 0;
    spawnIn = 0.5;
    ship.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    screen = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const fallSpeed = (t) => Math.min(720, 190 + t * 6);
  const spawnInterval = (t) => Math.max(0.18, 0.85 / (1 + t / 30));

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Overshooting the edges before clamping keeps the sides from being safe spots.
    const x = Math.min(W - r, Math.max(r, Math.random() * (W + 80) - 40));
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x,
      y: -r * 1.2,
      r,
      vy: fallSpeed(elapsed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, () => 0.82 + Math.random() * 0.28),
    });
  }

  function touchesShip(rock) {
    const within = (cy, radius) =>
      Math.hypot(rock.x - ship.x, rock.y - cy) < rock.r * 0.9 + radius;
    return within(ship.y + 5, 14) || within(ship.y - 11, 6);
  }

  function direction() {
    const dirs = [...held.values()];
    return (dirs.includes(1) ? 1 : 0) - (dirs.includes(-1) ? 1 : 0);
  }

  function update(dt) {
    if (screen === "over") return;

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (screen !== "playing") return;

    ship.x = Math.min(
      W - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + direction() * SHIP_SPEED * dt)
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval(elapsed) * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    ticks += 1;
    elapsed = ticks * STEP;
    setPoints(Math.floor((ticks * POINTS_PER_SECOND) / 60));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    if (screen === "playing") {
      ctx.fillStyle = "#ff9d3c";
      ctx.beginPath();
      ctx.moveTo(-7, 16);
      ctx.lineTo(0, 26 + Math.random() * 8);
      ctx.lineTo(7, 16);
      ctx.fill();
    }

    ctx.fillStyle = screen === "over" ? "#ff5d6c" : "#5ce1ff";
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(SHIP_HALF_WIDTH, 18);
    ctx.lineTo(0, 11);
    ctx.lineTo(-SHIP_HALF_WIDTH, 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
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
      const d = rock.r * scale;
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    });
    ctx.closePath();
    ctx.fillStyle = "#8b7d72";
    ctx.strokeStyle = "#d3c4b3";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5f57";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color = "#ffffff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#8d97c4";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (screen === "title") {
      text("ROCK DODGE", 170, 76, "#5ce1ff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#c5cbe8");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 290, 22, "#c5cbe8");
      text("Press Enter or Space to start", 370, 28);
    } else if (screen === "playing") {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 16, 14);
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 185, 68, "#ff5d6c");
      text(`Points: ${points}`, 270, 36);
      text("Press R to play again", 350, 26, "#c5cbe8");
    }
  }

  function moveDirection(e) {
    const key = e.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || e.code === "KeyA") return -1;
    if (key === "arrowright" || key === "d" || e.code === "KeyD") return 1;
    return 0;
  }

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const dir = moveDirection(e);
    const confirm = key === "enter" || key === " " || e.code === "Space";

    if (dir || confirm) e.preventDefault();
    if (dir) held.set(e.code || key, dir);
    if (e.repeat) return;

    if (key === "r" || e.code === "KeyR") startRound();
    else if (confirm && screen === "title") startRound();
  });

  window.addEventListener("keyup", (e) => {
    held.delete(e.code || e.key.toLowerCase());
  });

  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // The cap stops a backgrounded tab from fast-forwarding the round on return.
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
