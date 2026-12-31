// Main loop: steer left and right to dodge ever-faster falling rocks, earning
// points for as long as you survive, until one hits and you play again.
(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP = { halfWidth: 20, halfHeight: 22, speed: 430, y: HEIGHT - 42 };
  const POINTS_PER_SECOND = 10;

  // Difficulty eases from the first value toward the second as a round goes on.
  const FALL_SPEED = { from: 170, to: 560 };
  const SPAWN_GAP = { from: 0.85, to: 0.2 };
  const RAMP_SECONDS = 60;

  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, (_, i) => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: 1 + (i % 3 === 0 ? 1 : 0),
  }));

  const heldKeys = new Set();
  let mode = "title";
  let shipX = WIDTH / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;
  let accumulator = 0;
  let previousTime = null;

  window.getPlayer = () => ({ x: shipX, y: SHIP.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function randomBetween(low, high) {
    return low + Math.random() * (high - low);
  }

  function ramp(range) {
    const progress = 1 - Math.exp(-elapsed / RAMP_SECONDS);
    return range.from + (range.to - range.from) * progress;
  }

  function startRound() {
    mode = "playing";
    shipX = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.4;
    points = 0;
    accumulator = 0;
    logEvent("start");
  }

  function endRound() {
    mode = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function spawnRock() {
    const radius = randomBetween(16, 36);
    const corners = 10;
    rocks.push({
      // Rocks may overlap the side walls, so hugging an edge is no safe spot.
      x: randomBetween(0, WIDTH),
      y: -radius,
      radius,
      speed: ramp(FALL_SPEED) * randomBetween(0.85, 1.15),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
      outline: Array.from({ length: corners }, (_, i) => {
        const turn = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.85, 1.05);
        return { x: Math.cos(turn) * reach, y: Math.sin(turn) * reach };
      }),
    });
  }

  function shipCorners() {
    return [
      { x: shipX, y: SHIP.y - SHIP.halfHeight },
      { x: shipX + SHIP.halfWidth, y: SHIP.y + SHIP.halfHeight },
      { x: shipX - SHIP.halfWidth, y: SHIP.y + SHIP.halfHeight },
    ];
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
  }

  function touchesShip(rock) {
    const corners = shipCorners();
    const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
    // Corners run clockwise on screen, so an inside point is on the same side of every edge.
    const inside = edges.every(
      ([a, b]) => (b.x - a.x) * (rock.y - a.y) - (b.y - a.y) * (rock.x - a.x) >= 0,
    );
    // Slightly forgiving, so that a visible gap never counts as a hit.
    const reach = rock.radius * 0.9;
    return inside || edges.some(([a, b]) => distanceToSegment(rock, a, b) < reach);
  }

  function update(dt) {
    elapsed += dt;

    const left = heldKeys.has("arrowleft") || heldKeys.has("a");
    const right = heldKeys.has("arrowright") || heldKeys.has("d");
    shipX += (Number(right) - Number(left)) * SHIP.speed * dt;
    shipX = Math.max(SHIP.halfWidth, Math.min(WIDTH - SHIP.halfWidth, shipX));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += ramp(SPAWN_GAP);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      logEvent("points", { v: points });
    }

    if (rocks.some(touchesShip)) {
      endRound();
    }
  }

  function tracePolygon(vertices) {
    context.beginPath();
    for (const vertex of vertices) {
      context.lineTo(vertex.x, vertex.y);
    }
    context.closePath();
  }

  function drawShip() {
    const base = SHIP.y + SHIP.halfHeight;
    if (mode === "playing") {
      context.fillStyle = "#ffb347";
      tracePolygon([
        { x: shipX - 7, y: base },
        { x: shipX + 7, y: base },
        { x: shipX, y: base + 10 + Math.random() * 7 },
      ]);
      context.fill();
    }
    context.fillStyle = "#5ee0ff";
    tracePolygon(shipCorners());
    context.fill();
    context.fillStyle = "#0b2a4a";
    context.beginPath();
    context.arc(shipX, SHIP.y + 4, 6, 0, Math.PI * 2);
    context.fill();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    context.fillStyle = "#8d7b6c";
    context.strokeStyle = "#d8c3ab";
    context.lineWidth = 2;
    tracePolygon(rock.outline);
    context.fill();
    context.stroke();
    context.restore();
  }

  function drawText(text, y, size, color = "#ffffff", x = WIDTH / 2, align = "center") {
    context.fillStyle = color;
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillText(text, x, y);
  }

  function shadeScreen() {
    context.fillStyle = "rgba(5, 6, 15, 0.7)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    context.fillStyle = "#05060f";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#6b7299";
    for (const star of stars) {
      context.fillRect(star.x, star.y, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (mode === "title") {
      drawText("ROCK DODGE", 170, 72, "#5ee0ff");
      drawText("Dodge the falling rocks. Survive to score.", 250, 24);
      drawText("Move: \u2190 \u2192 or A / D      Restart: R", 300, 20, "#aab2d5");
      drawText("Press Enter or Space to start", 370, 28, "#ffd166");
    } else if (mode === "playing") {
      drawText(`Points: ${points}`, 30, 24, "#ffffff", 20, "left");
    } else {
      shadeScreen();
      drawText("GAME OVER", 180, 64, "#ff6b6b");
      drawText(`Points: ${points}`, 270, 36);
      drawText("Press R to play again", 350, 28, "#ffd166");
    }
  }

  function frame(time) {
    if (previousTime !== null && mode === "playing") {
      // Capping the frame time stops rocks from jumping after a stall or a hidden tab.
      accumulator += Math.min((time - previousTime) / 1000, MAX_FRAME);
      while (accumulator >= STEP && mode === "playing") {
        update(STEP);
        accumulator -= STEP;
      }
    }
    previousTime = time;
    draw();
    requestAnimationFrame(frame);
  }

  function resizeCanvas() {
    const scale = window.devicePixelRatio || 1;
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " ") {
      event.preventDefault();
    }
    heldKeys.add(key);
    if (event.repeat) {
      return;
    }
    if (key === "r" || (mode === "title" && (key === "enter" || key === " "))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => heldKeys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => heldKeys.clear());
  window.addEventListener("resize", resizeCanvas);

  resizeCanvas();
  requestAnimationFrame(frame);
})();
