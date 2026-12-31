"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = HEIGHT - 40;
  // Outline relative to the ship's centre; used for both drawing and collision.
  const SHIP_SHAPE = [
    [0, -24],
    [SHIP_HALF_WIDTH, 18],
    [0, 10],
    [-SHIP_HALF_WIDTH, 18],
  ];

  const POINTS_PER_SECOND = 10;
  const FALL_SPEED_START = 170;
  const FALL_SPEED_GAIN = 5;
  const FALL_SPEED_MAX = 620;
  const SPAWN_GAP_START = 0.85;
  const SPAWN_GAP_MIN = 0.2;
  const SPAWN_GAP_HALF_LIFE = 40;
  // Every Nth rock is aimed at the ship, so standing still is never safe.
  const AIMED_EVERY = 4;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const held = { left: new Set(), right: new Set() };
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
    speed: 8 + Math.random() * 24,
  }));

  let mode = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    mode = "playing";
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    spawnCount = 0;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    mode = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function spawnRock() {
    spawnCount += 1;
    const radius = 14 + Math.random() * 22;
    const aimed = spawnCount % AIMED_EVERY === 0;
    const x = aimed ? ship.x : radius + Math.random() * (WIDTH - 2 * radius);
    const baseSpeed = Math.min(FALL_SPEED_MAX, FALL_SPEED_START + FALL_SPEED_GAIN * elapsed);
    const corners = 10;
    rocks.push({
      x: Math.min(WIDTH - radius, Math.max(radius, x)),
      y: -radius,
      radius,
      speed: baseSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const r = radius * (0.86 + Math.random() * 0.2);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function rockHitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.92;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= reach) return true;
      if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (mode !== "playing") return;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + direction * SHIP_SPEED * dt),
    );

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(SPAWN_GAP_MIN, SPAWN_GAP_START * 0.5 ** (elapsed / SPAWN_GAP_HALF_LIFE));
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
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    for (const [x, y] of shape) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    tracePolygon(SHIP_SHAPE);
    ctx.fillStyle = "#4fe3ff";
    ctx.fill();
    ctx.fillStyle = "#05070f";
    ctx.beginPath();
    ctx.arc(0, -2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d2bda8";
    ctx.stroke();
    ctx.fillStyle = "#6b5c50";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawText(text, y, size, color = "#ffffff") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8390b5";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (mode === "title") {
      drawText("ROCK DODGE", 160, 72, "#4fe3ff");
      drawText("Dodge the falling rocks. Survive to score.", 240, 24);
      drawText("Move: \u2190 \u2192 or A D      Restart: R", 290, 22, "#aab4d4");
      drawText("Press Enter or Space to start", 370, 28, "#ffd166");
      drawShip();
      return;
    }

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (mode === "playing") {
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 16, 14);
      return;
    }

    ctx.fillStyle = "rgba(5, 7, 15, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", 180, 64, "#ff6b6b");
    drawText(`Points: ${points}`, 270, 40);
    drawText("Press R to play again", 360, 28, "#ffd166");
  }

  function directionFor(key) {
    if (key === "arrowleft" || key === "a") return "left";
    if (key === "arrowright" || key === "d") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const direction = directionFor(key);
    if (direction) {
      held[direction].add(key);
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "enter" || key === " ") {
      if (mode === "title" && !event.repeat) startRound();
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    const direction = directionFor(key);
    if (direction) held[direction].delete(key);
  });

  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min(MAX_FRAME, (now - last) / 1000);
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
