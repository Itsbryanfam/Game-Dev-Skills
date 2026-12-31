(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_Y = HEIGHT - 44;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_SPEED = 480;
  const POINTS_PER_SECOND = 10;
  // Circles relative to the ship centre, kept slightly inside the drawn hull.
  const HITBOX = [
    { x: 0, y: -10, r: 8 },
    { x: -11, y: 8, r: 9 },
    { x: 0, y: 6, r: 11 },
    { x: 11, y: 8, r: 9 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let lastFrame = null;
  let accumulator = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    log("points", { v });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.6;
    accumulator = 0;
    lastFrame = null;
    ship.x = WIDTH / 2;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 22;
    // Some rocks drop straight at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25
      ? ship.x
      : radius + Math.random() * (WIDTH - radius * 2);
    const baseSpeed = 200 + 500 * (1 - Math.exp(-elapsed / 60));
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      outline: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.28),
    });
  }

  function spawnInterval() {
    return 0.18 + 0.62 * Math.exp(-elapsed / 45);
  }

  function collides(rock) {
    return HITBOX.some((part) => {
      const dx = rock.x - (ship.x + part.x);
      const dy = rock.y - (ship.y + part.y);
      const reach = rock.radius * 0.9 + part.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function update(dt) {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, ship.x));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(collides)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(7, 14);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#6fe3ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 17);
    ctx.lineTo(0, 10);
    ctx.lineTo(-SHIP_HALF_WIDTH, 17);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b1a2b";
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
    rock.outline.forEach((scale, i) => {
      const a = (i / rock.outline.length) * Math.PI * 2;
      const r = rock.radius * scale;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3c0ab";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5b4f";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0e1c";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56658f";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 160, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 236, 22, "#a9b8dd");
      text("Move: \u2190 \u2192 or A D      Restart: R", 290, 20, "#a9b8dd");
      text("Press Enter or Space to start", 368, 28, "#6fe3ff");
    } else if (state === "playing") {
      text(`Points ${points}`, 30, 24, "#ffffff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ff7b7b");
      text(`Points: ${points}`, 268, 36, "#ffffff");
      text("Press R to play again", 356, 26, "#6fe3ff");
    }
  }

  function frame(now) {
    // Capped so a stalled or backgrounded tab cannot jump rocks through the ship.
    const delta = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;

    if (state !== "over") {
      for (const star of stars) star.y = (star.y + star.speed * delta) % HEIGHT;
    }

    accumulator += delta;
    while (accumulator >= STEP) {
      if (state === "playing") update(STEP);
      accumulator -= STEP;
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
