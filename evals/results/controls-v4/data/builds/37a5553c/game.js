(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 22;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: WIDTH / 2, y: HEIGHT - 40 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 10 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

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
    spawnIn = 0.5;
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    const fallSpeed = Math.min(180 + elapsed * 5, 720);
    rocks.push({
      x: Math.random() * WIDTH,
      y: -radius,
      radius,
      speed: fallSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.18),
    });
  }

  function shipCorners() {
    return [
      [player.x, player.y - SHIP_HALF_HEIGHT],
      [player.x + SHIP_HALF_WIDTH, player.y + SHIP_HALF_HEIGHT],
      [player.x - SHIP_HALF_WIDTH, player.y + SHIP_HALF_HEIGHT],
    ];
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const corners = shipCorners();
    // Slightly smaller than the drawn outline so near misses never count.
    const reach = rock.radius * 0.88;
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, a, b) <= reach) return true;
      if ((b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function isHeld(...names) {
    return names.some((name) => held.has(name));
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;

    const direction =
      (isHeld("arrowright", "d") ? 1 : 0) - (isHeld("arrowleft", "a") ? 1 : 0);
    player.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, player.x + direction * SHIP_SPEED * dt),
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.85 / (1 + elapsed / 25), 0.14);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(touchesShip)) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    const [nose, right, left] = shipCorners();
    if (state === "playing") {
      ctx.fillStyle = "#ffae34";
      ctx.beginPath();
      ctx.moveTo(player.x - 7, player.y + SHIP_HALF_HEIGHT - 4);
      ctx.lineTo(player.x, player.y + SHIP_HALF_HEIGHT + 8 + Math.random() * 6);
      ctx.lineTo(player.x + 7, player.y + SHIP_HALF_HEIGHT - 4);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5964" : "#5ce1e6";
    ctx.beginPath();
    ctx.moveTo(...nose);
    ctx.lineTo(...right);
    ctx.lineTo(player.x, player.y + SHIP_HALF_HEIGHT - 8);
    ctx.lineTo(...left);
    ctx.closePath();
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(
        rock.x + Math.cos(a) * rock.radius * scale,
        rock.y + Math.sin(a) * rock.radius * scale,
      );
    });
    ctx.closePath();
    ctx.fillStyle = "#8a7f78";
    ctx.strokeStyle = "#c9bdb2";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
  }

  function text(value, y, size, color = "#ffffff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c739c";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 180, 72, "#5ce1e6");
      text("Move with \u2190 \u2192 or A D", 270, 24);
      text("R restarts a round", 306, 24);
      text("Press Enter or Space to start", 378, 28, "#ffd166");
    } else if (state === "playing") {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 20, 16);
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 190, 64, "#ff5964");
      text(`Points: ${points}`, 275, 36);
      text("Press R to play again", 355, 28, "#ffd166");
    }
  }

  function keyName(event) {
    // Physical-key fallback keeps the controls working on non-Latin layouts.
    const byCode = { KeyA: "a", KeyD: "d", KeyR: "r" }[event.code];
    const key = event.key === " " ? "space" : String(event.key).toLowerCase();
    return /^[a-z]$/.test(key) || !byCode ? key : byCode;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", "space", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    if (state === "title" && (key === "enter" || key === "space")) startRound();
    else if (state !== "title" && key === "r") startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let previous = null;
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or backgrounded tab does not jump the game forward.
    if (previous !== null) pending += Math.min((now - previous) / 1000, 0.1);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
