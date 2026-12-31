(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const STEPS_PER_POINT = 6;

  const SHIP_SPEED = 460;
  const SHIP_Y = HEIGHT - 40;
  // Offsets from the ship's centre; used for both drawing and collision.
  const SHIP_HULL = [
    { x: 0, y: -22 },
    { x: 18, y: 16 },
    { x: -18, y: 16 },
  ];
  const SHIP_HALF_WIDTH = 18;

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  // Slightly inside the jagged outline so that near misses are not counted as hits.
  const ROCK_HIT_SCALE = 0.92;
  // Every Nth rock falls on the ship's position, so that no spot is safe to sit in.
  const AIMED_ROCK_INTERVAL = 4;

  const KEY_DIRECTIONS = {
    ArrowLeft: -1,
    KeyA: -1,
    a: -1,
    A: -1,
    ArrowRight: 1,
    KeyD: 1,
    d: 1,
    D: 1,
  };

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Map();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
    speed: 12 + Math.random() * 30,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let roundSteps = 0;
  let spawnTimer = 0;
  let spawnCount = 0;
  let lastFrameTime = null;
  let pendingTime = 0;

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
    rocks = [];
    roundSteps = 0;
    spawnTimer = 0.6;
    spawnCount = 0;
    pendingTime = 0;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function fallSpeed(seconds) {
    return 200 + 420 * (1 - Math.exp(-seconds / 45));
  }

  function spawnDelay(seconds) {
    return 0.22 + 0.6 * Math.exp(-seconds / 40);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock(seconds) {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    spawnCount += 1;
    const x = spawnCount % AIMED_ROCK_INTERVAL === 0
      ? ship.x
      : randomBetween(radius, WIDTH - radius);
    const corners = 11;

    rocks.push({
      x,
      y: -radius,
      radius,
      speed: fallSpeed(seconds) * randomBetween(0.9, 1.1),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.8, 1.8),
      outline: Array.from({ length: corners }, (_, i) => {
        const theta = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.86, 1.04);
        return { x: Math.cos(theta) * reach, y: Math.sin(theta) * reach };
      }),
    });
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1,
      ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function rockHitsShip(rock) {
    const centre = { x: rock.x - ship.x, y: rock.y - ship.y };
    const reach = rock.radius * ROCK_HIT_SCALE;
    let inside = true;

    for (let i = 0; i < SHIP_HULL.length; i += 1) {
      const a = SHIP_HULL[i];
      const b = SHIP_HULL[(i + 1) % SHIP_HULL.length];
      if (distanceToSegment(centre, a, b) <= reach) return true;
      if ((b.x - a.x) * (centre.y - a.y) - (b.y - a.y) * (centre.x - a.x) < 0) inside = false;
    }
    return inside;
  }

  function steering() {
    const directions = new Set(heldKeys.values());
    return (directions.has(1) ? 1 : 0) - (directions.has(-1) ? 1 : 0);
  }

  function updateStars() {
    for (const star of stars) {
      star.y += star.speed * STEP;
      if (star.y > HEIGHT) {
        star.y -= HEIGHT;
        star.x = Math.random() * WIDTH;
      }
    }
  }

  function updateRound() {
    roundSteps += 1;
    const seconds = roundSteps * STEP;

    ship.x += steering() * SHIP_SPEED * STEP;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(seconds);
      spawnTimer += spawnDelay(seconds);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.04 <= HEIGHT);

    setPoints(Math.floor(roundSteps / STEPS_PER_POINT));

    if (rocks.some(rockHitsShip)) endRound();
  }

  function tracePolygon(corners) {
    ctx.beginPath();
    corners.forEach((corner, i) => {
      if (i === 0) ctx.moveTo(corner.x, corner.y);
      else ctx.lineTo(corner.x, corner.y);
    });
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    if (state !== "over") {
      ctx.fillStyle = "#ffb13b";
      tracePolygon([
        { x: -7, y: 16 },
        { x: 7, y: 16 },
        { x: 0, y: 26 + Math.random() * 6 },
      ]);
      ctx.fill();
    }

    ctx.fillStyle = state === "over" ? "#ff4d5e" : "#4fe3ff";
    tracePolygon(SHIP_HULL);
    ctx.fill();

    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.outline);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.strokeStyle = "#d9c6b0";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#6d5d51";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.3, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawText(text, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#59618a";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      drawText(`Points ${points}`, 20, 28, 24, "#ffffff", "left");
    } else if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 160, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 235, 22, "#aab2d5");
      drawText("Move: \u2190 \u2192 or A D      Restart: R", WIDTH / 2, 290, 22, "#aab2d5");
      drawText("Press Enter or Space to start", WIDTH / 2, 370, 28, "#4fe3ff");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 185, 64, "#ff4d5e");
      drawText(`Points: ${points}`, WIDTH / 2, 275, 36, "#ffffff");
      drawText("Press R to play again", WIDTH / 2, 360, 28, "#4fe3ff");
    }
  }

  function frame(time) {
    if (lastFrameTime !== null) {
      // The cap stops a stalled or hidden tab from fast-forwarding the round.
      pendingTime += Math.min((time - lastFrameTime) / 1000, 0.1);
    }
    lastFrameTime = time;

    while (pendingTime >= STEP) {
      pendingTime -= STEP;
      if (state !== "over") updateStars();
      if (state === "playing") updateRound();
    }

    draw();
    requestAnimationFrame(frame);
  }

  function keyId(event) {
    return event.code || event.key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const direction = KEY_DIRECTIONS[event.code] ?? KEY_DIRECTIONS[event.key];
    const isStart = event.key === "Enter" || event.key === " " || event.code === "Space";
    const isRestart = event.key === "r" || event.key === "R" || event.code === "KeyR";
    if (direction === undefined && !isStart && !isRestart) return;
    event.preventDefault();

    if (direction !== undefined) heldKeys.set(keyId(event), direction);
    if (event.repeat) return;

    if (isStart && state === "title") startRound();
    else if (isRestart && state !== "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(keyId(event));
  });

  window.addEventListener("blur", () => heldKeys.clear());

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  requestAnimationFrame(frame);
})();
