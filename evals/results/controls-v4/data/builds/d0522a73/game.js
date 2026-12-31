(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Ship outline relative to its position; used for both drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_WIDTH, 18], [0, 10], [-SHIP_HALF_WIDTH, 18]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 40 };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    log("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    ship.x = WIDTH / 2;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that no spot stays safe.
    const target = Math.random() < 0.25
      ? ship.x + (Math.random() - 0.5) * 60
      : r + Math.random() * (WIDTH - 2 * r);
    const fallSpeed = Math.min(190 + elapsed * 7, 620);
    rocks.push({
      x: Math.max(r, Math.min(WIDTH - r, target)),
      y: -r,
      r,
      speed: fallSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.22),
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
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
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.16, 0.75 - elapsed * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9d3c";
      tracePolygon([[-7, 13], [7, 13], [0, 24 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5a5a" : "#5fe3ff";
    tracePolygon(HULL);
    ctx.fill();
    ctx.fillStyle = "#0b1026";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape.map((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      return [Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale];
    }));
    ctx.fillStyle = "#8d8478";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9bfae";
    ctx.stroke();
    ctx.restore();
  }

  function text(content, y, size, color) {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(content, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1026";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#7d89b8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Press Enter or Space to start", 270, 26, "#5fe3ff");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 320, 20, "#aab3d6");
      return;
    }

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`Points: ${points}`, 16, 14);

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 8, 20, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ff5a5a");
      text(`Points: ${points}`, 265, 36, "#ffffff");
      text("Press R to play again", 340, 24, "#5fe3ff");
    }
  }

  function fit() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.style.margin = `${(window.innerHeight - HEIGHT * scale) / 2}px 0 0 ${(window.innerWidth - WIDTH * scale) / 2}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === " " || key.startsWith("arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r") startRound();
    else if (state === "title" && (key === "enter" || key === " ")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("resize", fit);

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or hidden tab does not fast-forward the round.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  fit();
  requestAnimationFrame(frame);
})();
