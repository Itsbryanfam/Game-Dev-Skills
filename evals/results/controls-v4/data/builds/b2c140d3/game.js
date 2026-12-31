// Main loop: steer the ship, drop rocks that get faster and more frequent,
// score every moment survived, and end the round on the first hit.
"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.25;

  const SHIP = { halfWidth: 20, height: 36, speed: 480, y: HEIGHT - 36 };
  const POINTS_PER_SECOND = 10;

  const RAMP_SECONDS = 90;
  const FALL_SPEED = { start: 180, end: 520 };
  const SPAWN_INTERVAL = { start: 0.9, end: 0.22 };
  const ROCK_RADIUS = { min: 14, max: 34 };
  // Some rocks drop straight at the ship so that no spot is safe to sit in.
  const AIMED_CHANCE = 0.25;

  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const RESTART_KEY = "KeyR";

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const heldKeys = new Set();
  let state = "title";
  let playerX = WIDTH / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;

  window.getPlayer = () => ({ x: playerX, y: SHIP.y });

  function logEvent(name, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    playerX = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = SPAWN_INTERVAL.start;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function ramp({ start, end }) {
    const progress = Math.min(elapsed / RAMP_SECONDS, 1);
    return start + (end - start) * progress;
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    const x = Math.random() < AIMED_CHANCE
      ? playerX
      : randomBetween(radius, WIDTH - radius);
    const corners = 10;
    rocks.push({
      x: Math.min(Math.max(x, radius), WIDTH - radius),
      y: -radius,
      radius,
      speed: ramp(FALL_SPEED) * randomBetween(0.85, 1.15),
      angle: 0,
      spin: randomBetween(-2, 2),
      outline: Array.from({ length: corners }, (_, i) => {
        const theta = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.82, 1);
        return { x: Math.cos(theta) * reach, y: Math.sin(theta) * reach };
      }),
    });
  }

  function shipCorners() {
    const top = SHIP.y - SHIP.height / 2;
    const bottom = SHIP.y + SHIP.height / 2;
    return [
      { x: playerX, y: top },
      { x: playerX + SHIP.halfWidth, y: bottom },
      { x: playerX - SHIP.halfWidth, y: bottom },
    ];
  }

  function distanceToSegment(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }

  function rockHitsShip(rock) {
    const corners = shipCorners();
    const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
    // Corners run clockwise on screen, so an inside point is right of every edge.
    const inside = edges.every(([a, b]) =>
      (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0);
    // Slightly under the full radius to match the jagged outline.
    const reach = rock.radius * 0.9;
    return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) <= reach);
  }

  function isHeld(codes) {
    return codes.some((code) => heldKeys.has(code));
  }

  function update(dt) {
    if (state !== "playing") return;

    const direction = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    playerX = Math.min(
      Math.max(playerX + direction * SHIP.speed * dt, SHIP.halfWidth),
      WIDTH - SHIP.halfWidth,
    );

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += ramp(SPAWN_INTERVAL);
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

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
    ctx.closePath();
  }

  function drawShip() {
    tracePolygon(shipCorners());
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#4de1ff";
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.outline);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b6a4";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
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
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6b7699";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#ffd166");
      drawText("Press Enter or Space to start", WIDTH / 2, 280, 28);
      drawText("Move with \u2190 \u2192 or A D  \u00b7  R restarts", WIDTH / 2, 330, 20, "#aab4d4");
    } else if (state === "playing") {
      drawText(`Points: ${points}`, 20, 28, 24, "#fff", "left");
    } else {
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 180, 64, "#ff5d5d");
      drawText(`Points: ${points}`, WIDTH / 2, 270, 36);
      drawText("Press R to play again", WIDTH / 2, 340, 24, "#aab4d4");
    }
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code, repeat } = event;
    if (code === "Space" || code.startsWith("Arrow")) event.preventDefault();
    heldKeys.add(code);
    if (repeat) return;
    if (code === RESTART_KEY || (state === "title" && START_KEYS.includes(code))) startRound();
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  let lastTime = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max(now - lastTime, 0) / 1000, MAX_FRAME);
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
