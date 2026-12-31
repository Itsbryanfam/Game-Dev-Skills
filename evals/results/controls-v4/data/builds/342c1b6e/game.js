(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_HALF_W = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen crash stays uncovered before the results panel appears.
  const MOMENT_SECONDS = 1.6;

  // Ship hull relative to the ship position; used for both drawing and collision.
  const HULL = [
    [0, -26],
    [9, -6],
    [SHIP_HALF_W, 12],
    [8, 9],
    [0, 14],
    [-8, 9],
    [-SHIP_HALF_W, 12],
    [-9, -6],
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 110 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title"; // title | playing | crashed | over
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let crash = null;
  let crashAge = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.5;
    spawnCount = 0;
    crash = null;
    crashAge = 0;
    telemetry("start");
  }

  function fallSpeed() {
    return Math.min(540, 170 + elapsed * 6);
  }

  function spawnInterval() {
    return Math.max(0.22, 0.85 - elapsed * 0.012);
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    spawnCount += 1;
    // Every third rock aims near the ship so that standing still is never safe.
    let x = spawnCount % 3 === 0
      ? ship.x + (Math.random() - 0.5) * 60
      : r + Math.random() * (W - 2 * r);
    x = Math.max(r, Math.min(W - r, x));

    const sides = 11;
    const shape = [];
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const radius = r * (0.88 + Math.random() * 0.18);
      shape.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
    }

    rocks.push({
      x,
      y: -r - 4,
      r,
      shape,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function worldShape(rock) {
    const cos = Math.cos(rock.angle);
    const sin = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * cos - y * sin, rock.y + x * sin + y * cos]);
  }

  function cross(ax, ay, bx, by, cx, cy) {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  }

  function segmentHit(a, b, c, d) {
    const d1 = cross(c[0], c[1], d[0], d[1], a[0], a[1]);
    const d2 = cross(c[0], c[1], d[0], d[1], b[0], b[1]);
    const d3 = cross(a[0], a[1], b[0], b[1], c[0], c[1]);
    const d4 = cross(a[0], a[1], b[0], b[1], d[0], d[1]);
    if (d1 * d2 >= 0 || d3 * d4 >= 0) return null;
    const t = d1 / (d1 - d2);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function inside(point, polygon) {
    let result = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > point[1] !== yj > point[1] &&
          point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) {
        result = !result;
      }
    }
    return result;
  }

  // Returns the point where the outlines touch, or null when they do not.
  function contactPoint(rock) {
    if (Math.abs(rock.x - ship.x) > rock.r * 1.1 + SHIP_HALF_W ||
        Math.abs(rock.y - ship.y) > rock.r * 1.1 + 28) {
      return null;
    }
    const hull = HULL.map(([x, y]) => [ship.x + x, ship.y + y]);
    const stone = worldShape(rock);
    const points = [];
    for (let i = 0; i < hull.length; i++) {
      for (let j = 0; j < stone.length; j++) {
        const p = segmentHit(hull[i], hull[(i + 1) % hull.length], stone[j], stone[(j + 1) % stone.length]);
        if (p) points.push(p);
      }
    }
    if (!points.length) {
      return inside(hull[0], stone) ? hull[0] : null;
    }
    return [
      points.reduce((sum, p) => sum + p[0], 0) / points.length,
      points.reduce((sum, p) => sum + p[1], 0) / points.length,
    ];
  }

  function hitShip(rock, point) {
    state = "crashed";
    crash = { rock, x: point[0], y: point[1] };
    crashAge = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  function update(dt) {
    if (state === "crashed" || state === "over") {
      crashAge += dt;
      if (state === "crashed" && crashAge >= MOMENT_SECONDS) state = "over";
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + direction() * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const point = contactPoint(rock);
      if (point) {
        hitShip(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    tracePolygon(worldShape(rock));
    ctx.fillStyle = struck ? "#d9542f" : "#8a7766";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffe45c" : "#c4b09b";
    ctx.stroke();

    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    ctx.beginPath();
    ctx.arc(
      rock.x + Math.cos(rock.angle) * rock.r * 0.35,
      rock.y + Math.sin(rock.angle) * rock.r * 0.35,
      rock.r * 0.22, 0, Math.PI * 2,
    );
    ctx.fill();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(ship.x, ship.y);

    if (!struck) {
      const flame = 8 + Math.random() * 7;
      ctx.fillStyle = "#ff9d3c";
      tracePolygon([[-6, 11], [0, 14 + flame], [6, 11]]);
      ctx.fill();
    }

    const flash = struck && Math.floor(crashAge * 8) % 2 === 0 && crashAge < MOMENT_SECONDS;
    tracePolygon(HULL);
    ctx.fillStyle = struck ? (flash ? "#ffffff" : "#ff4d5e") : "#5ee6ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.ellipse(0, -5, 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y } = crash;
    const grow = Math.min(1, crashAge / 0.35);

    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = "#fff6a8";
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const radius = (i % 2 ? 4 : 13) * (0.5 + grow * 0.5);
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#ff4d5e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 30 + grow * 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const labelX = Math.max(50, Math.min(W - 50, x));
    text("HIT!", labelX, y - 100, 34, "#ffe45c");
  }

  function text(content, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, size / 7);
    ctx.strokeStyle = "#05070f";
    ctx.strokeText(content, x, y);
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0f22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#7f8bb8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#5ee6ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 24, "#e8ecff");
      text("Move: Left / Right or A / D        Restart: R", W / 2, 280, 20, "#aab4dd");
      text("Press Enter or Space to start", W / 2, 360, 30, "#ffe45c");
      drawShip(false);
      return;
    }

    if (!crash) {
      for (const rock of rocks) drawRock(rock, false);
      drawShip(false);
    } else {
      ctx.save();
      if (crashAge < 0.3) {
        const shake = (0.3 - crashAge) * 24;
        ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      }
      ctx.globalAlpha = 0.3;
      for (const rock of rocks) {
        if (rock !== crash.rock) drawRock(rock, false);
      }
      ctx.globalAlpha = 1;
      drawShip(true);
      drawRock(crash.rock, true);
      drawImpact();
      ctx.restore();
    }

    text(`Points: ${points}`, 20, 30, 26, "#ffffff", "left");

    if (state === "over") {
      // Kept in the upper part of the screen so the crash below stays visible.
      ctx.fillStyle = "rgba(5, 7, 15, 0.9)";
      ctx.strokeStyle = "#5ee6ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 230, 70, 460, 230, 14);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 122, 52, "#ff4d5e");
      text(`Points: ${points}`, W / 2, 190, 36, "#ffffff");
      text("Press R to play again", W / 2, 255, 26, "#ffe45c");
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " "].includes(key)) event.preventDefault();

    if (key === "r") {
      if (!event.repeat) startRound();
    } else if (state === "title" && (key === "enter" || key === " ")) {
      if (!event.repeat) startRound();
    } else {
      held.add(key);
    }
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that a backgrounded tab does not fast-forward the round on return.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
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
