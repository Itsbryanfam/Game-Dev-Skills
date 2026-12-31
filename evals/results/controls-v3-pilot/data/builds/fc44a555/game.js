(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 440;
  const SHIP_Y = H - 46;
  const SHIP_HALF_WIDTH = 20;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 60;
  const AIMED_CHANCE = 0.22;

  // Circles that approximate the drawn hull, as offsets from the ship's position.
  const HITBOX = [
    { x: 0, y: -12, r: 6 },
    { x: 0, y: 3, r: 10 },
    { x: -13, y: 11, r: 6 },
    { x: 13, y: 11, r: 6 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;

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
    spawnIn = 0.6;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock(ramp) {
    const r = 14 + Math.random() * 20;
    let x = r + Math.random() * (W - 2 * r);
    // Some rocks target the ship so that sitting still is never safe.
    if (Math.random() < AIMED_CHANCE) x = Math.min(W - r, Math.max(r, player.x));
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x,
      y: -r,
      r,
      speed: (180 + 340 * ramp + elapsed * 1.5) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.24),
    });
  }

  function touchesShip(rock) {
    return HITBOX.some((c) => {
      const dx = rock.x - (player.x + c.x);
      const dy = rock.y - (player.y + c.y);
      const reach = rock.r * 0.92 + c.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function direction() {
    const left = held.has("left") ? 1 : 0;
    const right = held.has("right") ? 1 : 0;
    return right - left;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    const ramp = Math.min(1, elapsed / RAMP_SECONDS);

    player.x += direction() * SHIP_SPEED * dt;
    player.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(ramp);
      spawnIn += Math.max(0.09, 0.75 - 0.6 * ramp - Math.max(0, elapsed - RAMP_SECONDS) * 0.001) * (0.75 + Math.random() * 0.5);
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

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (state === "playing") {
      ctx.fillStyle = "#ffab40";
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(6, 13);
      ctx.fill();
    }

    ctx.fillStyle = "#4dd0e1";
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(9, 2);
    ctx.lineTo(20, 15);
    ctx.lineTo(0, 10);
    ctx.lineTo(-20, 15);
    ctx.lineTo(-9, 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#e0f7fa";
    ctx.beginPath();
    ctx.ellipse(0, -3, 3.5, 7, 0, 0, Math.PI * 2);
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
    ctx.strokeStyle = "#d2c0ae";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5c50";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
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
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#54628c";
    for (const star of stars) {
      const size = star.speed > 40 ? 2 : 1;
      ctx.fillRect(star.x, star.y, size, size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 245, 22, "#b7c3e6");
      text("Move with \u2190 \u2192 or A / D", 290, 22, "#b7c3e6");
      text("Press Enter or Space to start", 370, 28, "#ffd54f");
    } else if (state === "playing") {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 18, 16);
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 165, 64, "#ff7043");
      text(`Points: ${points}`, 250, 40, "#ffffff");
      text(`Best: ${best}`, 298, 22, "#b7c3e6");
      text("Press R to play again", 380, 28, "#ffd54f");
    }
  }

  function keyName(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a") return "left";
    if (key === "arrowright" || key === "d") return "right";
    if (key === "enter" || key === " ") return "confirm";
    if (key === "r") return "restart";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();

    if (name === "left" || name === "right") {
      held.add(name);
    } else if (!event.repeat) {
      if (name === "restart" || state === "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    if (name) held.delete(name);
  });

  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Cap the catch-up so a stalled or hidden tab does not skip the player into rocks.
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
