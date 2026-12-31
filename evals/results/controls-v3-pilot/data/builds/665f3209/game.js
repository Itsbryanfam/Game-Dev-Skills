(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 460;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HALF_HEIGHT = 20;
  const SHIP_Y = HEIGHT - 40;
  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const held = new Set();
  const ship = { x: WIDTH / 2, y: SHIP_Y };
  let rocks = [];
  let screen = "title";
  let elapsed = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawnCount = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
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
    screen = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    spawnCount = 0;
    log("start");
    setPoints(0);
  }

  function endRound() {
    screen = "over";
    log("hit");
    log("game_over", { points });
  }

  function random(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock() {
    // Keeps speeding up slowly after the main ramp, so no round can last forever.
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const overtime = Math.max(elapsed - RAMP_SECONDS, 0);
    const radius = random(14, 34);
    spawnCount += 1;

    // Every fourth rock is aimed at the ship so that standing still is never safe.
    // The others may overlap the walls so that the corners are not a refuge.
    const x = spawnCount % 4 === 0
      ? ship.x
      : random(-SHIP_HALF_WIDTH, WIDTH + SHIP_HALF_WIDTH);

    const corners = 11;
    const outline = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = radius * random(0.82, 1.08);
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });

    rocks.push({
      x,
      y: -radius * 1.1,
      radius,
      outline,
      speed: (170 + 290 * ramp + overtime * 2) * random(0.85, 1.15),
      angle: random(0, Math.PI * 2),
      spin: random(-1.5, 1.5),
    });

    spawnTimer += Math.max(0.75 - 0.53 * ramp - overtime * 0.001, 0.12);
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const { x, y } = rock;
    const reach = rock.radius * 0.9;
    const nose = [ship.x, ship.y - SHIP_HALF_HEIGHT];
    const right = [ship.x + SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT];
    const left = [ship.x - SHIP_HALF_WIDTH, ship.y + SHIP_HALF_HEIGHT];
    const edges = [[nose, right], [right, left], [left, nose]];

    const inside = edges.every(([a, b]) =>
      (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0);

    return inside || edges.some(([a, b]) => distanceToSegment(x, y, ...a, ...b) < reach);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (screen !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    if (screen === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, SHIP_HALF_HEIGHT - 4);
      ctx.lineTo(0, SHIP_HALF_HEIGHT + 8 + Math.random() * 7);
      ctx.lineTo(7, SHIP_HALF_HEIGHT - 4);
      ctx.fill();
    }

    ctx.fillStyle = screen === "over" ? "#ff5d5d" : "#5ce1e6";
    ctx.beginPath();
    ctx.moveTo(0, -SHIP_HALF_HEIGHT);
    ctx.lineTo(SHIP_HALF_WIDTH, SHIP_HALF_HEIGHT);
    ctx.lineTo(0, SHIP_HALF_HEIGHT - 7);
    ctx.lineTo(-SHIP_HALF_WIDTH, SHIP_HALF_HEIGHT);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#05070f";
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    for (const [x, y] of rock.outline) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = "#8a7b6f";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b8a8";
    ctx.stroke();
    ctx.fillStyle = "#6b5e55";
    ctx.beginPath();
    ctx.arc(rock.radius * 0.3, -rock.radius * 0.2, rock.radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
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
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = "#6f7da8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    drawShip();

    if (screen === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#aab4d4");
      text("Move: Left / Right arrows or A / D", 300, 20, "#aab4d4");
      text("Restart: R", 330, 20, "#aab4d4");
      text("Press Enter or Space to start", 400, 28, "#5ce1e6");
    } else if (screen === "playing") {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points: ${points}`, 16, 14);
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 190, 64, "#ff5d5d");
      text(`Points: ${points}`, 275, 36, "#ffffff");
      text("Press R to play again", 355, 26, "#5ce1e6");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    if (screen === "title" && (key === "enter" || key === " ")) {
      startRound();
    } else if (screen !== "title" && key === "r") {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // The cap stops a stalled or hidden tab from fast-forwarding the round.
    pending += Math.min(Math.max(now - previous, 0) / 1000, 0.1);
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
