(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 22;
  const SHIP_SPEED = 430;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 40 };
  const held = { left: new Set(), right: new Set() };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 10 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let steps = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    const previous = points;
    state = "playing";
    rocks = [];
    steps = 0;
    points = 0;
    spawnIn = 0.6;
    ship.x = WIDTH / 2;
    telemetry("start");
    if (previous !== 0) telemetry("points", { v: 0 });
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock(elapsed) {
    const radius = 14 + Math.random() * 20;
    const fallSpeed = Math.min(170 + elapsed * 6, 540);
    const sides = 9;
    rocks.push({
      x: Math.random() * WIDTH,
      y: -radius,
      radius,
      speed: fallSpeed * (0.85 + Math.random() * 0.3),
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const r = radius * (0.82 + Math.random() * 0.22);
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

  // Circle against the ship's triangle, so near misses past the slanted sides stay misses.
  function hitsShip(rock) {
    const r = rock.radius * 0.9;
    const corners = [
      [ship.x, ship.y - SHIP_HALF_HEIGHT],
      [ship.x + SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
      [ship.x - SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT],
    ];
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, ax, ay, bx, by) <= r) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    if (state !== "playing") return;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + direction * SHIP_SPEED * STEP),
    );

    const elapsed = steps * STEP;
    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock(elapsed);
      spawnIn += Math.max(0.2, 0.8 / (1 + elapsed / 25));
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
    if (steps % STEPS_PER_POINT === 0) {
      points += 1;
      telemetry("points", { v: points });
    }
  }

  function polygon(vertices) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
  }

  function text(content, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(content, x, y);
  }

  function drawShip() {
    const { x, y } = ship;
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      polygon([
        [x - 8, y + SHIP_HALF_HEIGHT - 4],
        [x + 8, y + SHIP_HALF_HEIGHT - 4],
        [x, y + SHIP_HALF_HEIGHT + 6 + Math.random() * 8],
      ]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5c6c" : "#5ce1e6";
    polygon([
      [x, y - SHIP_HALF_HEIGHT],
      [x + SHIP_HALF_WIDTH, y + SHIP_HALF_HEIGHT],
      [x, y + SHIP_HALF_HEIGHT - 8],
      [x - SHIP_HALF_WIDTH, y + SHIP_HALF_HEIGHT],
    ]);
    ctx.fill();
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#47557a";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape);
      ctx.fillStyle = "#8d7b6c";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#cbb8a5";
      ctx.stroke();
      ctx.restore();
    }

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 22, "#aab6d6");
      text("Move: Left / Right or A / D    Restart: R", WIDTH / 2, 290, 22, "#aab6d6");
      text("Press Enter or Space to start", WIDTH / 2, 370, 28, "#ffd166");
    }

    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 20, 30, 24, "#ffffff", "left");
    } else if (state === "over") {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 180, 64, "#ff5c6c");
      text(`Points: ${points}`, WIDTH / 2, 260, 36, "#ffffff");
      text(`Best: ${best}`, WIDTH / 2, 305, 22, "#aab6d6");
      text("Press R to play again", WIDTH / 2, 380, 28, "#ffd166");
    }
  }

  // Physical key codes keep WASD positions on other layouts; `key` covers events without a code.
  function actionFor(event) {
    const key = (event.key || "").toLowerCase();
    if (event.code === "ArrowLeft" || event.code === "KeyA" || key === "arrowleft" || key === "a") return "left";
    if (event.code === "ArrowRight" || event.code === "KeyD" || key === "arrowright" || key === "d") return "right";
    if (event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Space" || key === "enter" || key === " ") return "start";
    if (event.code === "KeyR" || key === "r") return "restart";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionFor(event);
    if (!action) return;
    event.preventDefault();
    if (action === "left" || action === "right") {
      held[action].add(event.code || event.key.toLowerCase());
    } else if (!event.repeat) {
      if (action === "restart" || state === "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    const action = actionFor(event);
    if (action === "left" || action === "right") {
      held[action].delete(event.code || event.key.toLowerCase());
    }
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min((now - last) / 1000, 0.1);
    last = now;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
