// Main loop: steer the ship to dodge ever faster, thicker falling rocks, earning
// points for every moment survived, until a hit ends the round and you play again.
(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME_TIME = 0.1;
  const TICKS_PER_POINT = 12;

  const SHIP_SPEED = 420;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = 500;
  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_HULL = [
    { x: 0, y: -24 },
    { x: SHIP_HALF_WIDTH, y: 16 },
    { x: 0, y: 8 },
    { x: -SHIP_HALF_WIDTH, y: 16 },
  ];

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 32;
  const FALL_SPEED = { start: 180, perSecond: 5, max: 560 };
  const SPAWN_GAP = { start: 0.8, perSecond: -0.008, min: 0.2 };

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
  const player = { x: WIDTH / 2, y: SHIP_Y };
  let screen = "title";
  let rocks = [];
  let points = 0;
  let ticks = 0;
  let spawnTimer = 0;
  let pendingTime = 0;
  let lastFrame = null;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function logEvent(name, fields = {}) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    logEvent("points", { v: points });
  }

  function startRound() {
    screen = "playing";
    player.x = WIDTH / 2;
    rocks = [];
    ticks = 0;
    spawnTimer = SPAWN_GAP.start;
    pendingTime = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    screen = "over";
    logEvent("game_over", { points });
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function ramp({ start, perSecond, min = -Infinity, max = Infinity }, seconds) {
    return Math.min(max, Math.max(min, start + perSecond * seconds));
  }

  function spawnRock(seconds) {
    const radius = randomBetween(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS);
    const corners = 10;
    rocks.push({
      x: randomBetween(0, WIDTH),
      y: -radius,
      radius,
      speed: ramp(FALL_SPEED, seconds) * randomBetween(0.85, 1.15),
      angle: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-1.5, 1.5),
      outline: Array.from({ length: corners }, (_, i) => {
        const turn = (i / corners) * Math.PI * 2;
        const reach = radius * randomBetween(0.9, 1.08);
        return { x: Math.cos(turn) * reach, y: Math.sin(turn) * reach };
      }),
    });
  }

  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
  }

  function isInsidePolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if (a.y > point.y !== b.y > point.y &&
          point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function touchesShip(rock) {
    const centre = { x: rock.x - player.x, y: rock.y - player.y };
    return isInsidePolygon(centre, SHIP_HULL) || SHIP_HULL.some((a, i) =>
      distanceToSegment(centre, a, SHIP_HULL[(i + 1) % SHIP_HULL.length]) < rock.radius * 0.95);
  }

  function isHeld(keys) {
    return keys.some((key) => heldKeys.has(key));
  }

  function update() {
    const seconds = ticks * STEP;
    const direction = Number(isHeld(RIGHT_KEYS)) - Number(isHeld(LEFT_KEYS));
    player.x = Math.min(WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, player.x + direction * SHIP_SPEED * STEP));

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(seconds);
      spawnTimer += ramp(SPAWN_GAP, seconds);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      logEvent("hit");
      endRound();
      return;
    }

    ticks += 1;
    setPoints(Math.floor(ticks / TICKS_PER_POINT));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    for (const vertex of vertices) ctx.lineTo(vertex.x, vertex.y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (screen === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePolygon([{ x: -7, y: 13 }, { x: 0, y: randomBetween(24, 32) }, { x: 7, y: 13 }]);
      ctx.fill();
    }
    ctx.fillStyle = screen === "over" ? "#ff5d5d" : "#5ce1e6";
    tracePolygon(SHIP_HULL);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d8178";
    ctx.strokeStyle = "#c9bcae";
    ctx.lineWidth = 2;
    tracePolygon(rock.outline);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawText(text, x, y, size, color = "#f4f4f8", align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c7399";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (screen === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#5ce1e6");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 22);
      drawText("Move: \u2190 \u2192 or A / D     Restart: R", WIDTH / 2, 290, 20, "#a9aec9");
      drawText("Press Enter or Space to start", WIDTH / 2, 370, 28, "#ffd166");
    } else if (screen === "playing") {
      drawText(`Points: ${points}`, 20, 28, 24, "#f4f4f8", "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff5d5d");
      drawText(`Points: ${points}`, WIDTH / 2, 275, 36);
      drawText("Press R to play again", WIDTH / 2, 360, 28, "#ffd166");
    }
  }

  function frame(now) {
    const elapsed = lastFrame === null ? 0 : Math.min(MAX_FRAME_TIME, (now - lastFrame) / 1000);
    lastFrame = now;
    if (screen === "playing") {
      pendingTime += elapsed;
      while (pendingTime >= STEP && screen === "playing") {
        update();
        pendingTime -= STEP;
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if ([...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, RESTART_KEY].includes(code)) {
      event.preventDefault();
    }
    heldKeys.add(code);
    if (event.repeat) return;
    if (code === RESTART_KEY || (screen === "title" && START_KEYS.includes(code))) {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
