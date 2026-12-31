(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 494;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;
  let best = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry("points", { v });
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.6;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 15 + Math.random() * 19;
    const baseSpeed = Math.min(190 + elapsed * 6, 620);
    const corners = 10;
    rocks.push({
      // Spanning the full width, edges included, leaves no safe spot to camp in.
      x: Math.random() * W,
      y: -r * 1.1,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.26);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function shipOutline() {
    return [
      [shipX, SHIP_Y - 22],
      [shipX + SHIP_HALF_WIDTH, SHIP_Y + 16],
      [shipX, SHIP_Y + 9],
      [shipX - SHIP_HALF_WIDTH, SHIP_Y + 16],
    ];
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function insidePolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function touchesShip(rock) {
    const poly = shipOutline();
    const reach = rock.r * 0.9;
    return (
      insidePolygon(rock.x, rock.y, poly) ||
      poly.some((a, i) => distanceToSegment(rock.x, rock.y, a, poly[(i + 1) % poly.length]) < reach)
    );
  }

  function update(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    elapsed += dt;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, shipX));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.2, 0.62 - elapsed * 0.007);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    if (rocks.some(touchesShip)) endRound();
  }

  function tracePolygon(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    if (state === "playing") {
      const flame = 10 + Math.random() * 8;
      tracePolygon([
        [shipX - 7, SHIP_Y + 12],
        [shipX + 7, SHIP_Y + 12],
        [shipX, SHIP_Y + 12 + flame],
      ]);
      ctx.fillStyle = "#ff9f43";
      ctx.fill();
    }
    tracePolygon(shipOutline());
    ctx.fillStyle = state === "over" ? "#ff5c6c" : "#5ee7ff";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(shipX, SHIP_Y - 3, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#05060f";
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.strokeStyle = "#d2bfa8";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#6c5d51";
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#5a6186";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22, "#b8c0e8");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 292, 20, "#b8c0e8");
      text("Press ENTER or SPACE to start", W / 2, 370, 26, "#5ee7ff");
      return;
    }

    if (state === "playing") {
      text(`POINTS ${points}`, 20, 30, 24, "#ffffff", "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", W / 2, 180, 64, "#ff5c6c");
    text(`Points: ${points}`, W / 2, 262, 34, "#ffffff");
    text(`Best: ${best}`, W / 2, 308, 20, "#b8c0e8");
    text("Press R to play again", W / 2, 380, 26, "#5ee7ff");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so a stalled or hidden tab resumes where it was instead of jumping ahead.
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
