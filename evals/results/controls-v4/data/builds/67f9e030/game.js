(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_HIT_RADIUS = 15;
  const SHIP_Y = HEIGHT - 44;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnIn = 0;
  let accumulator = 0;
  let lastFrame = null;
  let clock = 0;

  // Keyed by physical key, so releasing A while the left arrow is still down keeps moving.
  const held = new Map();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 48,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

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
    state = "playing";
    rocks = [];
    steps = 0;
    spawnIn = 0.6;
    accumulator = 0;
    ship.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock(elapsed) {
    const radius = 14 + Math.random() * 20;
    // Some rocks target the ship so that sitting still, even in a corner, is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? ship.x : radius + Math.random() * (WIDTH - 2 * radius);
    const speed = Math.min(170 + elapsed * 6, 620) * (0.85 + Math.random() * 0.3);
    const corners = 9;
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.82 + Math.random() * 0.26);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function update(dt) {
    steps += 1;
    const elapsed = steps * dt;

    let direction = 0;
    const directions = new Set(held.values());
    if (directions.has("left")) direction -= 1;
    if (directions.has("right")) direction += 1;
    ship.x = Math.min(
      Math.max(ship.x + direction * SHIP_SPEED * dt, SHIP_HALF_WIDTH),
      WIDTH - SHIP_HALF_WIDTH
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(elapsed);
      spawnIn += Math.max(0.85 - elapsed * 0.011, 0.2);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    setPoints(Math.floor(steps / STEPS_PER_POINT));

    const collided = rocks.some(
      (rock) =>
        Math.hypot(rock.x - ship.x, rock.y - ship.y) <
        rock.radius * 0.9 + SHIP_HIT_RADIUS
    );
    if (collided) endRound();
  }

  function drawStars(dt) {
    ctx.fillStyle = "#8b96c4";
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    if (state === "playing") {
      const flame = 10 + Math.sin(clock * 40) * 4;
      ctx.fillStyle = "#ffa23a";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 16 + flame);
      ctx.lineTo(7, 14);
      ctx.fill();
    }

    ctx.fillStyle = "#4fe3ff";
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF_WIDTH, 18);
    ctx.lineTo(0, 10);
    ctx.lineTo(-SHIP_HALF_WIDTH, 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.ellipse(0, -4, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8a7766";
    ctx.strokeStyle = "#cbb8a3";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x, y] of rock.shape) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6c5c4f";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(message, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(message, WIDTH / 2, y);
  }

  function draw(dt) {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawStars(dt);
    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#aab4dc");
      text("Move with \u2190 \u2192 or A D", 290, 22, "#aab4dc");
      text("Press Enter or Space to start", 370, 28, "#4fe3ff");
      return;
    }

    if (state === "playing") {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 16, 14);
      return;
    }

    ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    text("GAME OVER", 190, 64, "#ff6b6b");
    text(`Points: ${points}`, 270, 36, "#ffffff");
    text("Press R to play again", 350, 28, "#4fe3ff");
  }

  function frame(now) {
    const dt = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    clock += dt;

    if (state === "playing") {
      accumulator += dt;
      while (accumulator >= STEP && state === "playing") {
        update(STEP);
        accumulator -= STEP;
      }
    }

    draw(state === "over" ? 0 : dt);
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const key = event.key.toLowerCase();
    const id = event.code || key;

    if (key === "arrowleft" || key === "a" || event.code === "KeyA") {
      held.set(id, "left");
    } else if (key === "arrowright" || key === "d" || event.code === "KeyD") {
      held.set(id, "right");
    } else if (key === "r" || event.code === "KeyR") {
      if (!event.repeat) startRound();
    } else if (key === "enter" || key === " ") {
      if (!event.repeat && state === "title") startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
