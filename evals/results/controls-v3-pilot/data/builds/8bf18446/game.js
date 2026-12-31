"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;
  const POINTS_PER_SECOND = 10;

  const SHIP_Y = 500;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_SPEED = 460;
  // Nose, right wingtip, left wingtip, relative to the ship's position.
  const SHIP_SHAPE = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.2 ? 2 : 1,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;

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
    elapsed = 0;
    spawnTimer = 0.5;
    ship.x = WIDTH / 2;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  // Rises from 0 toward 1 and never stops rising.
  function difficulty() {
    return elapsed / (elapsed + 45);
  }

  function spawnRock() {
    const radius = 14 + Math.random() * 20;
    const sides = 9;
    rocks.push({
      x: Math.random() * WIDTH,
      y: -radius * 1.1,
      radius,
      speed: (180 + 420 * difficulty()) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      outline: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.88 + Math.random() * 0.22);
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

  function touchesShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.radius * 0.92;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function moveShip(dt) {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));
  }

  function update(dt) {
    if (state !== "playing") return;
    elapsed += dt;
    moveShip(dt);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += 0.22 + 0.68 * (1 - difficulty());
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawStars(dt) {
    ctx.fillStyle = "#6b7394";
    for (const star of stars) {
      if (state !== "over") star.y = (star.y + star.size * 20 * dt) % HEIGHT;
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    tracePolygon(SHIP_SHAPE);
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#4de1ff";
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(-4, -2, 8, 10);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.fillRect(-7, 16, 14, 4 + Math.random() * 6);
    }
    ctx.restore();
  }

  function drawRocks() {
    ctx.fillStyle = "#8d7b6a";
    ctx.strokeStyle = "#d3c1ae";
    ctx.lineWidth = 2;
    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      tracePolygon(rock.outline);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawText(text, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function draw(dt) {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawStars(dt);
    drawRocks();
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 240, 22, "#b8c0e0");
      drawText("Press Enter or Space to start", WIDTH / 2, 320, 28, "#4de1ff");
      drawText("Move: \u2190 \u2192 or A / D     Restart: R", WIDTH / 2, 370, 20, "#b8c0e0");
    } else if (state === "playing") {
      drawText(`Points: ${points}`, 20, 30, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(11, 16, 32, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff5d5d");
      drawText(`Points: ${points}`, WIDTH / 2, 270, 36, "#ffffff");
      drawText("Press R to play again", WIDTH / 2, 350, 28, "#4de1ff");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "enter" || key.startsWith("arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    const dt = Math.max(0, Math.min(MAX_FRAME, (now - previous) / 1000));
    previous = now;
    pending += dt;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw(dt);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
