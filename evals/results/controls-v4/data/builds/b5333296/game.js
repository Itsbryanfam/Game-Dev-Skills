(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_Y = 490;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_SPEED = 430;
  // Smaller than the drawn ship, so near misses feel fair.
  const SHIP_HITBOX = [
    { dy: -10, r: 6 },
    { dy: 6, r: 12 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let points = 0;
  let best = 0;
  let steps = 0;
  let spawnIn = 0;

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    log("points", { v: points });
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    steps = 0;
    spawnIn = 0.5;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    log("hit");
    log("game_over", { points });
  }

  // Both curves keep tightening for the whole round but level off, so late play stays possible.
  function fallSpeed(t) {
    return 180 + 520 * (1 - Math.exp(-t / 50));
  }

  function spawnInterval(t) {
    return 0.16 + 0.64 * Math.exp(-t / 40);
  }

  function spawnRock(t) {
    const r = 14 + Math.random() * 20;
    // Some rocks aim near the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed
      ? shipX + (Math.random() - 0.5) * 60
      : Math.random() * W;
    const outline = Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.22);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: fallSpeed(t) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      outline,
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some(({ dy, r }) => {
      const dx = rock.x - shipX;
      const ddy = rock.y - (SHIP_Y + dy);
      const reach = rock.r * 0.9 + r;
      return dx * dx + ddy * ddy < reach * reach;
    });
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    steps += 1;
    const t = steps * STEP;

    shipX += direction() * SHIP_SPEED * dt;
    shipX = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, shipX));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(t);
      spawnIn += spawnInterval(t);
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
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function text(content, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);

    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(6, 14);
      ctx.fill();
    }

    ctx.fillStyle = "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 17);
    ctx.lineTo(0, 10);
    ctx.lineTo(-SHIP_HALF_WIDTH, 17);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#0b2a44";
    ctx.beginPath();
    ctx.arc(0, -1, 5, 0, Math.PI * 2);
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
    ctx.strokeStyle = "#d3bfa8";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b0e22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7aa8";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, 2, 2);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 20, 30, 24, "#ffffff", "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.65)";
    ctx.fillRect(0, 0, W, H);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 80, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 235, 24, "#ffffff");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 285, 22, "#b8c0e8");
      text("Press Enter or Space to start", W / 2, 365, 28, "#ffd166");
    } else {
      text("GAME OVER", W / 2, 140, 72, "#ff6b6b");
      text(`Points: ${points}`, W / 2, 235, 44, "#ffffff");
      text(`Best: ${best}`, W / 2, 290, 24, "#b8c0e8");
      text("Press R, Enter or Space to play again", W / 2, 365, 28, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === " " || key.startsWith("arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state !== "playing" && (key === "enter" || key === " "))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.key.toLowerCase());
  });

  window.addEventListener("blur", () => held.clear());

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Cap the catch-up so a backgrounded tab does not jump the game ahead.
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
