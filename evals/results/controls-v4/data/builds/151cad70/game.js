(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;

  // Outline relative to the ship's position; used for both drawing and collision.
  const HULL = [[0, -24], [9, -4], [22, 14], [8, 11], [-8, 11], [-22, 14], [-9, -4]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 36 };
  const held = new Map();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let lastFrame = null;
  let accumulator = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    accumulator = 0;
    ship.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const speed = Math.min(180 + elapsed * 5, 640) * (0.9 + Math.random() * 0.2);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: r + Math.random() * (WIDTH - 2 * r),
      y: -r * 1.1,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.86 + Math.random() * 0.24);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.r * 0.94;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[j];
      const [bx, by] = HULL[i];
      if (segmentDistance(px, py, ax, ay, bx, by) <= reach) return true;
      if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function direction() {
    const active = new Set(held.values());
    return (active.has(1) ? 1 : 0) - (active.has(-1) ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.16, 0.8 / (1 + elapsed / 28));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(touchesShip)) endRound();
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
      ctx.fillStyle = "#ff9f43";
      tracePolygon([[-6, 11], [0, 20 + Math.random() * 9], [6, 11]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b2340";
    ctx.beginPath();
    ctx.arc(0, -3, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7f73";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#cbbdaf";
    ctx.stroke();
    ctx.fillStyle = "#6c6058";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(content, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1022";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6f7fb0";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
    } else if (state === "title") {
      text("ROCK DODGE", 170, 72, "#5ee7ff");
      text("Dodge the falling rocks for as long as you can", 248, 22, "#c9d2f0");
      text("Move: Left / Right arrows or A / D     Restart: R", 290, 20, "#8f9bc4");
      text("Press Enter or Space to start", 370, 28, "#ffffff");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ff5d5d");
      text(`Points: ${points}`, 265, 36, "#ffffff");
      text("Press R, Enter or Space to play again", 350, 24, "#c9d2f0");
    }
  }

  function frame(now) {
    if (lastFrame !== null) {
      // Capped so a stalled or backgrounded tab does not jump rocks into the ship.
      accumulator += Math.min((now - lastFrame) / 1000, 0.1);
    }
    lastFrame = now;
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  function directionFor(event) {
    // The typed letter wins so A/D follow the keyboard layout; the physical key covers non-Latin layouts.
    const letter = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : null;
    if (event.key === "ArrowLeft" || (letter ? letter === "a" : event.code === "KeyA")) return -1;
    if (event.key === "ArrowRight" || (letter ? letter === "d" : event.code === "KeyD")) return 1;
    return 0;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const move = directionFor(event);
    const isStart = event.key === "Enter" || event.key === " " || event.code === "Space";
    const isRestart = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() === "r" : event.code === "KeyR";
    if (!move && !isStart && !isRestart) return;
    event.preventDefault();

    if (move) held.set(event.code || event.key, move);
    else if (!event.repeat && (isRestart || state !== "playing")) startRound();
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || event.key);
  });

  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
