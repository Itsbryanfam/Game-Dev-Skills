// Main loop: steer the ship to dodge falling rocks, scoring for as long as you
// survive, while the rocks fall ever faster and more often until one hits you.
"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME_TIME = 0.1;
  const STEPS_PER_POINT = 12;

  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 44;
  const SHIP_HULL = [
    { x: 0, y: -22 },
    { x: SHIP_HALF_WIDTH, y: 18 },
    { x: 0, y: 10 },
    { x: -SHIP_HALF_WIDTH, y: 18 },
  ];

  const FIRST_ROCK_DELAY = 0.6;
  const SPAWN_INTERVAL = { start: 0.7, min: 0.17, perSecond: 0.009 };
  const FALL_SPEED = { start: 190, max: 600, perSecond: 6 };
  const ROCK_RADIUS = { min: 14, max: 34 };

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  const held = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let screen = "title";
  let points = 0;
  let steps = 0;
  let spawnTimer = 0;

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
    screen = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    steps = 0;
    spawnTimer = FIRST_ROCK_DELAY;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    screen = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock(elapsed) {
    const radius = randomBetween(ROCK_RADIUS.min, ROCK_RADIUS.max);
    const speed = Math.min(FALL_SPEED.max, FALL_SPEED.start + FALL_SPEED.perSecond * elapsed);
    const corners = 10;
    rocks.push({
      // Spawning past both edges keeps the corners as dangerous as the middle.
      x: randomBetween(-radius, WIDTH + radius),
      y: -radius,
      radius,
      speed: speed * randomBetween(0.85, 1.15),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
      outline: Array.from({ length: corners }, (_, i) => {
        const theta = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.85, 1.08);
        return { x: Math.cos(theta) * reach, y: Math.sin(theta) * reach };
      }),
    });
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function isInsidePolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function hitsShip(rock) {
    const center = { x: rock.x - ship.x, y: rock.y - ship.y };
    const reach = rock.radius * 0.93;
    return isInsidePolygon(center, SHIP_HULL) ||
      SHIP_HULL.some((a, i) => distanceToSegment(center, a, SHIP_HULL[(i + 1) % SHIP_HULL.length]) < reach);
  }

  function steering() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update() {
    const elapsed = steps * STEP;

    ship.x = Math.max(SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + steering() * SHIP_SPEED * STEP));

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(elapsed);
      spawnTimer += Math.max(SPAWN_INTERVAL.min,
        SPAWN_INTERVAL.start - SPAWN_INTERVAL.perSecond * elapsed);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }

    steps += 1;
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    for (const { x, y } of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawStars(frameTime) {
    ctx.fillStyle = "#8d99c4";
    for (const star of stars) {
      star.y = (star.y + star.speed * frameTime) % HEIGHT;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function drawShip(now) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.fillStyle = "#ff9f43";
    tracePolygon([{ x: -7, y: 14 }, { x: 0, y: 26 + Math.sin(now / 40) * 4 }, { x: 7, y: 14 }]);
    ctx.fill();
    ctx.fillStyle = "#4fe3ff";
    tracePolygon(SHIP_HULL);
    ctx.fill();
    ctx.fillStyle = "#0a1030";
    ctx.beginPath();
    ctx.arc(0, -2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8a7563";
    ctx.strokeStyle = "#d2bda6";
    ctx.lineWidth = 2;
    tracePolygon(rock.outline);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw(now, frameTime) {
    ctx.fillStyle = "#0a1030";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawStars(frameTime);
    rocks.forEach(drawRock);
    drawShip(now);

    if (screen === "title") {
      drawText("ROCK DODGE", 170, 72, "#4fe3ff");
      drawText("Dodge the falling rocks. Survive to score.", 245, 22);
      drawText("Move: \u2190 \u2192 or A / D     Restart: R", 290, 20, "#aab4dd");
      drawText("Press Enter or Space to start", 370, 26, "#ffd166");
    } else if (screen === "playing") {
      drawText(`Points: ${points}`, 28, 24, "#fff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 24, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", 180, 64, "#ff6b6b");
      drawText(`Points: ${points}`, 265, 34);
      drawText("Press R to play again", 350, 26, "#ffd166");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " ") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (screen === "title" && (key === "enter" || key === " "))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.key.toLowerCase());
  });

  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    const frameTime = Math.max(0, Math.min(MAX_FRAME_TIME, (now - previous) / 1000));
    previous = now;
    pending = screen === "playing" ? pending + frameTime : 0;
    while (pending >= STEP && screen === "playing") {
      update();
      pending -= STEP;
    }
    draw(now, frameTime);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
