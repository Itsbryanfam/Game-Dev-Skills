"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME_TIME = 0.1;
  const STEPS_PER_POINT = 12;

  const SHIP_Y = 500;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 18;
  // Triangle relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 16 },
    { x: -SHIP_HALF_WIDTH, y: 16 },
  ];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 10 + Math.random() * 40,
  }));

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let sparks = [];
  let points = 0;
  let survivedSteps = 0;
  let spawnTimer = 0;
  let accumulator = 0;
  let lastFrame = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    sparks = [];
    survivedSteps = 0;
    spawnTimer = 0.5;
    accumulator = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "gameover";
    logEvent("hit");
    logEvent("game_over", { points });
    burst(ship.x, ship.y);
  }

  function difficulty(seconds) {
    return {
      fallSpeed: Math.min(650, 180 + 5 * seconds),
      spawnInterval: Math.max(0.18, 0.75 - 0.008 * seconds),
    };
  }

  function spawnRock(fallSpeed) {
    const radius = 14 + Math.random() * 20;
    const corners = 9;
    rocks.push({
      // Spawning past the side walls keeps the screen edges as dangerous as the middle.
      x: -radius + Math.random() * (WIDTH + 2 * radius),
      y: -radius,
      radius,
      speed: fallSpeed * (0.9 + Math.random() * 0.25),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.85 + Math.random() * 0.2);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
  }

  function rockHitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.92;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const a = SHIP_SHAPE[i];
      const b = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, a, b) <= reach) return true;
      if ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x) < 0) inside = false;
    }
    return inside;
  }

  function burst(x, y) {
    sparks = Array.from({ length: 36 }, () => {
      const a = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 240;
      return { x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 0.4 + Math.random() * 0.6 };
    });
  }

  function updateScenery(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    for (const spark of sparks) {
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.life -= dt;
    }
    sparks = sparks.filter((spark) => spark.life > 0);
  }

  function updateRound(dt) {
    const direction = Number(held.has("arrowright") || held.has("d")) - Number(held.has("arrowleft") || held.has("a"));
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + direction * SHIP_SPEED * dt));

    const { fallSpeed, spawnInterval } = difficulty(survivedSteps * STEP);
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock(fallSpeed);
      spawnTimer += spawnInterval;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(rockHitsShip)) {
      endRound();
      return;
    }

    survivedSteps += 1;
    setPoints(Math.floor(survivedSteps / STEPS_PER_POINT));
  }

  function tracePath(vertices) {
    ctx.beginPath();
    vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    ctx.fillStyle = "#ff9f43";
    tracePath([{ x: -7, y: 16 }, { x: 7, y: 16 }, { x: 0, y: 24 + Math.random() * 8 }]);
    ctx.fill();

    ctx.fillStyle = "#6be4ff";
    tracePath(SHIP_SHAPE);
    ctx.fill();

    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3c2b0";
    ctx.lineWidth = 2;
    tracePath(rock.shape);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6c5d52";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawText(text, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8c96c4";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }

    if (state === "title") {
      drawShip();
      drawText("ROCK DODGE", 170, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", 250, 22, "#aab4e0");
      drawText("Move: \u2190 \u2192 or A / D     Restart: R", 300, 20, "#aab4e0");
      drawText("Press Enter or Space to start", 380, 28, "#6be4ff");
      return;
    }

    rocks.forEach(drawRock);
    if (state === "playing") drawShip();
    ctx.fillStyle = "#ffd166";
    for (const spark of sparks) {
      ctx.fillRect(spark.x - 2, spark.y - 2, 4, 4);
    }

    if (state === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 185, 64, "#ff6b6b");
      drawText(`Points: ${points}`, 275, 36, "#ffffff");
      drawText("Press R to play again", 360, 26, "#6be4ff");
    }
  }

  function frame(now) {
    const elapsed = lastFrame === null ? 0 : Math.min(MAX_FRAME_TIME, (now - lastFrame) / 1000);
    lastFrame = now;
    accumulator += elapsed;
    while (accumulator >= STEP) {
      updateScenery(STEP);
      if (state === "playing") updateRound(STEP);
      accumulator -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "arrowright" || key === " ") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
