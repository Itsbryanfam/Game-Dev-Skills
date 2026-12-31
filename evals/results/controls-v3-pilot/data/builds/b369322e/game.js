"use strict";

// Objects:
//   ship      - steered left and right along the bottom; a rock touching it ends the round
//   rocks     - fall from the top, faster and more often the longer the round lasts
//   stars     - scrolling background, decoration only
//   particles - debris from the wrecked ship, decoration only

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;

  const SHIP_Y = HEIGHT - 48;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_SPEED = 440;
  // Circles that sit just inside the drawn ship, so near misses stay misses.
  const SHIP_HITBOX = [
    { x: 0, y: -13, r: 5 },
    { x: 0, y: 1, r: 10 },
    { x: -12, y: 10, r: 7 },
    { x: 12, y: 10, r: 7 },
  ];

  const POINTS_PER_SECOND = 10;
  const FIRST_ROCK_DELAY = 0.5;
  // Every Nth rock falls on the ship, so that sitting still is never safe.
  const AIMED_EVERY = 4;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Map();
  let rocks = [];
  let particles = [];
  let state = "title";
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let rockCount = 0;

  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 36,
  }));

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  // Both curves start gentle and keep climbing toward a limit a player can still survive.
  function difficulty(time) {
    const ramp = 1 - Math.exp(-time / 50);
    return {
      fallSpeed: 210 + 370 * ramp,
      spawnInterval: 0.75 - 0.53 * ramp,
    };
  }

  function startRound() {
    state = "playing";
    elapsed = 0;
    rocks = [];
    particles = [];
    spawnTimer = FIRST_ROCK_DELAY;
    rockCount = 0;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
    particles = Array.from({ length: 36 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 220;
      return {
        x: ship.x,
        y: ship.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.4 + Math.random() * 0.6,
      };
    });
  }

  function spawnRock() {
    rockCount += 1;
    const radius = 15 + Math.random() * 19;
    const aimed = rockCount % AIMED_EVERY === 1;
    const x = aimed ? ship.x : radius + Math.random() * (WIDTH - 2 * radius);
    const corners = 11;
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius * 1.1,
      radius,
      speed: difficulty(elapsed).fallSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.9 + Math.random() * 0.2);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }),
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some((part) => {
      const reach = part.r + rock.radius * 0.92;
      const dx = rock.x - (ship.x + part.x);
      const dy = rock.y - (ship.y + part.y);
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function steering() {
    const directions = new Set(heldKeys.values());
    return (directions.has(1) ? 1 : 0) - (directions.has(-1) ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }

    for (const p of particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    particles = particles.filter((p) => p.life > 0);

    if (state !== "playing") return;

    elapsed += dt;
    ship.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + steering() * SHIP_SPEED * dt),
    );

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += difficulty(elapsed).spawnInterval;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    if (rocks.some(touchesShip)) endRound();
  }

  function drawPolygon(corners, fill, stroke) {
    ctx.beginPath();
    for (const corner of corners) ctx.lineTo(corner.x, corner.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      const flame = 24 + Math.random() * 8;
      drawPolygon([{ x: -7, y: 11 }, { x: 0, y: flame }, { x: 7, y: 11 }], "#ff9f43");
    }
    drawPolygon(
      [{ x: 0, y: -22 }, { x: SHIP_HALF_WIDTH, y: 18 }, { x: 0, y: 10 }, { x: -SHIP_HALF_WIDTH, y: 18 }],
      "#4de1ff",
      "#e8fbff",
    );
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    drawPolygon(rock.shape, "#8d7866", "#d9c3a9");
    ctx.beginPath();
    ctx.arc(rock.radius * 0.3, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#6c5a4c";
    ctx.fill();
    ctx.restore();
  }

  function drawText(text, x, y, size, color = "#fff", align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1022";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#56628f";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    for (const rock of rocks) drawRock(rock);
    if (state !== "over") drawShip();

    ctx.fillStyle = "#ffcf5c";
    for (const p of particles) ctx.fillRect(p.x - 2, p.y - 2, 4, 4);

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 150, 72, "#4de1ff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 225, 24);
      drawText("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 275, 22, "#aab4dd");
      drawText("Press Enter or Space to start", WIDTH / 2, 360, 30, "#ffcf5c");
    } else if (state === "playing") {
      drawText(`Points: ${points}`, 20, 30, 26, "#fff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 18, 0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff6b6b");
      drawText(`Points: ${points}`, WIDTH / 2, 265, 40);
      drawText("Press R to play again", WIDTH / 2, 350, 30, "#ffcf5c");
    }
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a") {
      heldKeys.set(event.code || key, -1);
    } else if (key === "arrowright" || key === "d") {
      heldKeys.set(event.code || key, 1);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "enter" || key === " ") {
      if (state === "title" && !event.repeat) startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.code || event.key.toLowerCase());
  });

  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => heldKeys.clear());

  let lastTime = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a hidden tab does not fast-forward the round.
    pending += Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
