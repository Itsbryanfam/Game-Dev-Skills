// Main loop: steer the ship to dodge rocks that fall ever faster and more often,
// earning points for as long as you survive, until one hits and you play again.
"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const MAX_FRAME_TIME = 0.25;

  const SHIP_Y = HEIGHT - 40;
  const SHIP_SPEED = 430;
  // The same outline is drawn and used for collisions.
  const SHIP_OUTLINE = [[0, -22], [18, 18], [0, 10], [-18, 18]];
  const SHIP_HALF_WIDTH = 18;

  const POINTS_PER_SECOND = 10;
  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  const ROCK_START_SPEED = 180;
  const ROCK_SPEED_GAIN = 7;
  const ROCK_MAX_SPEED = 560;
  const SPAWN_START_GAP = 0.8;
  const SPAWN_GAP_LOSS = 0.01;
  const SPAWN_MIN_GAP = 0.2;
  // Every Nth rock falls on the ship's current position, so standing still is never safe.
  const AIMED_ROCK_EVERY = 4;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const held = new Set();
  const player = { x: WIDTH / 2, y: SHIP_Y };

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    spawnCount = 0;
    player.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const aimed = spawnCount % AIMED_ROCK_EVERY === 0;
    const x = aimed ? player.x : randomBetween(radius, WIDTH - radius);
    const baseSpeed = Math.min(ROCK_MAX_SPEED, ROCK_START_SPEED + ROCK_SPEED_GAIN * elapsed);
    rocks.push({
      x: Math.max(radius, Math.min(WIDTH - radius, x)),
      y: -radius,
      radius,
      speed: baseSpeed * randomBetween(0.9, 1.1),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
      shape: Array.from({ length: 11 }, () => randomBetween(0.86, 1.08)),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function isInsidePolygon(px, py, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[j];
      if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function touchesShip(rock) {
    const x = rock.x - player.x;
    const y = rock.y - player.y;
    return isInsidePolygon(x, y, SHIP_OUTLINE) || SHIP_OUTLINE.some((point, i) =>
      distanceToSegment(x, y, point, SHIP_OUTLINE[(i + 1) % SHIP_OUTLINE.length]) < rock.radius * 0.94);
  }

  function steering() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update() {
    const moved = player.x + steering() * SHIP_SPEED * STEP;
    player.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, moved));

    elapsed += STEP;
    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(SPAWN_MIN_GAP, SPAWN_START_GAP - SPAWN_GAP_LOSS * elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    // The epsilon absorbs floating-point drift from summing STEP.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-6, 14], [0, 24 + Math.random() * 8], [6, 14]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#6fe3ff";
    tracePolygon(SHIP_OUTLINE);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape.map((scale, i) => {
      const angle = (i / rock.shape.length) * Math.PI * 2;
      return [Math.cos(angle) * rock.radius * scale, Math.sin(angle) * rock.radius * scale];
    }));
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b8a6";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color = "#ffffff") {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(text, WIDTH / 2, y);
  }

  function shadeScreen() {
    ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#5b6689";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", 200, 72, "#6fe3ff");
      drawText("Left / Right or A / D to move", 280, 24);
      drawText("Press Enter or Space to start", 340, 28, "#ffb347");
      drawText("R restarts at any time", 385, 18, "#9aa5c4");
    } else if (state === "over") {
      shadeScreen();
      drawText("GAME OVER", 210, 64, "#ff5a5a");
      drawText(`Points: ${points}`, 290, 36);
      drawText("Press R to play again", 360, 28, "#ffb347");
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`Points: ${points}`, 16, 34);
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => held.clear());

  let previousTime = performance.now();
  let pending = 0;

  function frame(time) {
    pending += Math.min(MAX_FRAME_TIME, Math.max(0, (time - previousTime) / 1000));
    previousTime = time;
    while (pending >= STEP) {
      if (state === "playing") update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
