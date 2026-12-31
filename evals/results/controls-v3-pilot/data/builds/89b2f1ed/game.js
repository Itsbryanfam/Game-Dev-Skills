(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;
  const POINTS_PER_SECOND = 10;

  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 44;
  // Circles slightly inside the drawn hull, so a visual near miss is a miss.
  const SHIP_HITBOX = [
    { dy: -9, r: 7 },
    { dy: 8, r: 13 },
  ];

  const ROCK_MIN_RADIUS = 16;
  const ROCK_MAX_RADIUS = 34;
  const ROCK_HIT_SCALE = 0.88;
  // Every Nth rock drops on the ship, so standing still is never safe.
  const AIMED_ROCK_EVERY = 4;
  const FIRST_ROCK_DELAY = 0.4;

  const LEFT_KEYS = ["arrowleft", "a"];
  const RIGHT_KEYS = ["arrowright", "d"];
  const START_KEYS = ["enter", " "];
  const RESTART_KEY = "r";

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");
  const heldKeys = new Set();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 22,
  }));

  const ship = { x: WIDTH / 2, y: SHIP_Y };

  let screenName = "title";
  let rocks = [];
  let hitRock = null;
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let rockCount = 0;
  let lastFrameTime = null;
  let accumulator = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function fallSpeed(time) {
    return 200 + 420 * (1 - Math.exp(-time / 45));
  }

  function spawnInterval(time) {
    return 0.11 + 0.69 * Math.exp(-time / 45);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function startRound() {
    screenName = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    hitRock = null;
    elapsed = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    rockCount = 0;
    accumulator = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound(rock) {
    hitRock = rock;
    screenName = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function spawnRock() {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    rockCount += 1;

    // The random range extends past both walls so the edges are as dangerous
    // as the middle.
    const reach = radius * ROCK_HIT_SCALE;
    const x = rockCount % AIMED_ROCK_EVERY === 0
      ? ship.x
      : randomBetween(SHIP_HALF_WIDTH - reach - 13, WIDTH - SHIP_HALF_WIDTH + reach + 13);

    const corners = 10;
    const outline = Array.from({ length: corners }, (_, index) => {
      const angle = (index / corners) * Math.PI * 2;
      const distance = radius * randomBetween(0.84, 1.06);
      return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
    });

    rocks.push({
      x,
      y: -radius * 1.1,
      radius,
      speed: fallSpeed(elapsed) * randomBetween(0.9, 1.1),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.8, 1.8),
      outline,
    });
  }

  function rockHitsShip(rock) {
    return SHIP_HITBOX.some((part) => {
      const limit = part.r + rock.radius * ROCK_HIT_SCALE;
      return Math.hypot(rock.x - ship.x, rock.y - (ship.y + part.dy)) < limit;
    });
  }

  function steering() {
    const left = LEFT_KEYS.some((key) => heldKeys.has(key));
    const right = RIGHT_KEYS.some((key) => heldKeys.has(key));
    return Number(right) - Number(left);
  }

  function update(delta) {
    for (const star of stars) {
      star.y = (star.y + star.speed * delta) % HEIGHT;
    }
    if (screenName !== "playing") return;

    elapsed += delta;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    ship.x += steering() * SHIP_SPEED * delta;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    spawnTimer -= delta;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval(elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * delta;
      rock.angle += rock.spin * delta;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    const collision = rocks.find(rockHitsShip);
    if (collision) endRound(collision);
  }

  function drawStars() {
    context.fillStyle = "#55618a";
    for (const star of stars) {
      context.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function drawShip() {
    const wasHit = screenName === "over";
    context.save();
    context.translate(ship.x, ship.y);

    if (!wasHit) {
      context.fillStyle = "#ffb347";
      context.beginPath();
      context.moveTo(-7, 16);
      context.lineTo(0, 26 + Math.random() * 7);
      context.lineTo(7, 16);
      context.fill();
    }

    context.fillStyle = wasHit ? "#ff5d5d" : "#5ee7ff";
    context.beginPath();
    context.moveTo(0, -24);
    context.lineTo(SHIP_HALF_WIDTH, 19);
    context.lineTo(0, 12);
    context.lineTo(-SHIP_HALF_WIDTH, 19);
    context.closePath();
    context.fill();

    context.fillStyle = "#05070f";
    context.beginPath();
    context.arc(0, -1, 5, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    context.fillStyle = "#8d7b6c";
    context.strokeStyle = "#d8c3ad";
    context.lineWidth = 2;
    context.beginPath();
    for (const corner of rock.outline) {
      context.lineTo(corner.x, corner.y);
    }
    context.closePath();
    context.fill();
    context.stroke();

    context.fillStyle = "#6c5d52";
    context.beginPath();
    context.arc(rock.radius * 0.3, -rock.radius * 0.2, rock.radius * 0.2, 0, Math.PI * 2);
    context.arc(-rock.radius * 0.35, rock.radius * 0.3, rock.radius * 0.13, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawText(text, x, y, size, color, align = "center") {
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function drawOverlay() {
    context.fillStyle = "rgba(5, 7, 15, 0.7)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function drawTitleScreen() {
    drawText("ROCK DODGE", WIDTH / 2, 135, 72, "#5ee7ff");
    drawText("Dodge the falling rocks. The longer you survive, the more you score.",
      WIDTH / 2, 215, 22, "#e8ecff");
    drawText("Move: Left / Right arrows or A / D", WIDTH / 2, 275, 20, "#aab3d6");
    drawText("Restart: R", WIDTH / 2, 307, 20, "#aab3d6");
    drawText("Press Enter or Space to start", WIDTH / 2, 385, 28, "#ffd866");
  }

  function drawGameOverScreen() {
    drawOverlay();
    // Redrawn above the dimming so the player can see what hit them.
    drawRock(hitRock);
    drawShip();
    drawText("GAME OVER", WIDTH / 2, 165, 64, "#ff5d5d");
    drawText(`Points: ${points}`, WIDTH / 2, 255, 40, "#e8ecff");
    drawText("Press R to play again", WIDTH / 2, 345, 28, "#ffd866");
  }

  function draw() {
    context.fillStyle = "#05070f";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawStars();
    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (screenName === "title") drawTitleScreen();
    if (screenName === "playing") drawText(`Points: ${points}`, 18, 26, 24, "#e8ecff", "left");
    if (screenName === "over") drawGameOverScreen();
  }

  function frame(time) {
    const frameTime = lastFrameTime === null ? 0 : (time - lastFrameTime) / 1000;
    lastFrameTime = time;
    accumulator += Math.min(Math.max(frameTime, 0), MAX_FRAME);
    while (accumulator >= STEP) {
      accumulator -= STEP;
      update(STEP);
    }
    draw();
    requestAnimationFrame(frame);
  }

  function resize() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    context.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const key = event.key.toLowerCase();
    const isMove = LEFT_KEYS.includes(key) || RIGHT_KEYS.includes(key);
    const isStart = START_KEYS.includes(key);
    if (!isMove && !isStart && key !== RESTART_KEY) return;
    event.preventDefault();

    if (isMove) heldKeys.add(key);
    if (event.repeat) return;
    if (key === RESTART_KEY || (isStart && screenName === "title")) startRound();
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.key.toLowerCase());
  });
  window.addEventListener("blur", () => heldKeys.clear());
  window.addEventListener("resize", resize);

  resize();
  requestAnimationFrame(frame);
})();
