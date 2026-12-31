"use strict";

// Objects:
//   ship  - steered left/right along the bottom; a touching rock ends the round
//   rock  - falls from the top, faster and more often as the round goes on
//   star  - background decoration with no effect on play
(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;

  const SHIP_SPEED = 430;
  const SHIP_Y = HEIGHT - 44;
  const SHIP_HALF_WIDTH = 20;
  // Outline relative to the ship's centre; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -22], [SHIP_HALF_WIDTH, 16], [-SHIP_HALF_WIDTH, 16]];

  const RAMP_SECONDS = 90;
  const SPAWN_INTERVAL = { from: 0.8, to: 0.22 };
  const FALL_SPEED = { from: 180, to: 520 };
  const ROCK_RADIUS = { min: 16, max: 34 };
  // Share of rocks dropped straight at the ship, so standing still is never safe.
  const AIMED_CHANCE = 0.2;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const held = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let state = "title";
  let steps = 0;
  let points = 0;
  let spawnTimer = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.8 ? 1 : 2,
    speed: 12 + Math.random() * 30,
  }));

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
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    steps = 0;
    spawnTimer = 0.4;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function ramp(range) {
    const t = Math.min(1, (steps * STEP) / RAMP_SECONDS);
    return range.from + (range.to - range.from) * t;
  }

  function spawnRock() {
    const r = ROCK_RADIUS.min + Math.random() * (ROCK_RADIUS.max - ROCK_RADIUS.min);
    const aimed = Math.random() < AIMED_CHANCE;
    const x = aimed ? ship.x : r + Math.random() * (WIDTH - 2 * r);
    const corners = 10;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed: ramp(FALL_SPEED) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      outline: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.84 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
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
    // Slightly inside the drawn radius so grazes favour the player.
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < SHIP_SHAPE.length; i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[(i + 1) % SHIP_SHAPE.length];
      if (distanceToSegment(px, py, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    if (state !== "playing") return;

    steps += 1;
    ship.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + direction() * SHIP_SPEED * STEP),
    );

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += ramp(SPAWN_INTERVAL);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffa23a";
      tracePolygon([[-8, 16], [8, 16], [0, 26 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#5ce1ff";
    tracePolygon(SHIP_SHAPE);
    ctx.fill();
    ctx.fillStyle = "#0b2a44";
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
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d3c1ae";
    ctx.stroke();
    ctx.fillStyle = "#6c5d51";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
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
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8f9bc4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      drawText(`Points: ${points}`, 16, 24, 22, "#ffffff", "left");
    } else if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      drawText("Dodge the falling rocks for as long as you can", WIDTH / 2, 245, 22, "#b9c3e6");
      drawText("Move: \u2190 \u2192 or A / D     Restart: R", WIDTH / 2, 300, 22, "#b9c3e6");
      drawText("Press Enter or Space to start", WIDTH / 2, 370, 28, "#5ce1ff");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff5a5a");
      drawText(`Points: ${points}`, WIDTH / 2, 275, 36, "#ffffff");
      drawText("Press R to play again", WIDTH / 2, 355, 28, "#5ce1ff");
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = scale * (window.devicePixelRatio || 1);
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * ratio);
    canvas.height = Math.round(HEIGHT * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " " || key === "enter") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (state === "title") {
      if (key === "enter" || key === " ") startRound();
    } else if (key === "r") {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("resize", resize);

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    // Cap the catch-up so a stalled or hidden tab does not jump the rocks forward.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
