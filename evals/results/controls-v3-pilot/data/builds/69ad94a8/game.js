(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds the collision stays uncovered before the game-over panel appears.
  const MOMENT_SECONDS = 1.6;

  // Ship outline relative to its position; used for both drawing and collision.
  const SHIP_SHAPE = [
    [0, -24],
    [9, -6],
    [SHIP_HALF_WIDTH, 14],
    [8, 10],
    [-8, 10],
    [-SHIP_HALF_WIDTH, 14],
    [-9, -6],
  ];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
  }));

  const ship = { x: W / 2, y: SHIP_Y };
  const held = { left: new Set(), right: new Set() };

  let state = "title"; // "title" | "playing" | "hit" | "over"
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let hitAge = 0;
  let hitRock = null;
  let hitPoint = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    hitAge = 0;
    hitRock = null;
    hitPoint = null;
    ship.x = W / 2;
    log("start");
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / 60, 1);
    const r = 16 + Math.random() * 22;
    // Some rocks target the ship so that standing still is never safe.
    const x = Math.random() < 0.25 ? ship.x : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed: (170 + 230 * ramp + elapsed * 1.5) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.84 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([px, py]) => [rock.x + px * c - py * s, rock.y + px * s + py * c]);
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([px, py]) => [ship.x + px, ship.y + py]);
  }

  function inside([x, y], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
    }
    return result;
  }

  function crossing(a, b, c, d) {
    const rx = b[0] - a[0];
    const ry = b[1] - a[1];
    const sx = d[0] - c[0];
    const sy = d[1] - c[1];
    const den = rx * sy - ry * sx;
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
    const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * rx, a[1] + t * ry];
  }

  // Returns the point where the two outlines touch, or null if they do not.
  function contact(a, b) {
    const points = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = crossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) points.push(p);
      }
    }
    if (!points.length) {
      return a.find((p) => inside(p, b)) || b.find((p) => inside(p, a)) || null;
    }
    return [
      points.reduce((sum, p) => sum + p[0], 0) / points.length,
      points.reduce((sum, p) => sum + p[1], 0) / points.length,
    ];
  }

  function update(dt) {
    if (state === "hit") {
      hitAge += dt;
      if (hitAge >= MOMENT_SECONDS) state = "over";
      return;
    }
    if (state === "over") return;

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(W - SHIP_HALF_WIDTH, ship.x + direction * SHIP_SPEED * dt),
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.01) * (0.75 + Math.random() * 0.5);
    }

    const outline = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const point = contact(outline, rockPolygon(rock));
      if (point) {
        state = "hit";
        hitRock = rock;
        hitPoint = point;
        hitAge = 0;
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function trace(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(content, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function drawRock(rock, fill, stroke, width) {
    trace(rockPolygon(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  function drawShip(damaged) {
    if (state === "playing") {
      const flame = 10 + Math.random() * 8;
      trace([
        [ship.x - 6, ship.y + 10],
        [ship.x, ship.y + 10 + flame],
        [ship.x + 6, ship.y + 10],
      ]);
      ctx.fillStyle = "#ffb13b";
      ctx.fill();
    }
    trace(shipPolygon());
    ctx.fillStyle = damaged ? "#ff3b4e" : "#5ce1ff";
    ctx.fill();
    ctx.lineWidth = damaged ? 3 : 2;
    ctx.strokeStyle = damaged ? "#ffffff" : "#d8f8ff";
    ctx.stroke();
  }

  function drawImpact() {
    const [x, y] = hitPoint;

    const wave = Math.min(hitAge / 0.6, 1);
    if (wave < 1) {
      ctx.beginPath();
      ctx.arc(x, y, 10 + wave * 90, 0, Math.PI * 2);
      ctx.lineWidth = 5 * (1 - wave) + 1;
      ctx.strokeStyle = `rgba(255, 240, 150, ${1 - wave})`;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc((ship.x + hitRock.x) / 2, (ship.y + hitRock.y) / 2, hitRock.r + 38, 0, Math.PI * 2);
    ctx.setLineDash([8, 8]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffe36e";
    ctx.stroke();
    ctx.setLineDash([]);

    const burst = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 5 : 15;
      burst.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
    }
    trace(burst);
    ctx.fillStyle = "#ffe36e";
    ctx.fill();

    const labelX = Math.max(60, Math.min(W - 60, ship.x + (ship.x < W / 2 ? 110 : -110)));
    text("HIT!", labelX, SHIP_Y - 30, 34, "#ffe36e");
  }

  function drawGameOver() {
    // The panel sits high enough to leave the collision at the bottom uncovered.
    ctx.fillStyle = "rgba(12, 15, 34, 0.94)";
    ctx.fillRect(280, 100, 400, 230);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ff3b4e";
    ctx.strokeRect(280, 100, 400, 230);
    text("GAME OVER", W / 2, 146, 42, "#ff6b79");
    text("Points", W / 2, 198, 20, "#a9b4d6");
    text(String(points), W / 2, 238, 48, "#ffffff");
    text("Press R to play again", W / 2, 296, 20, "#5ce1ff");
  }

  function draw() {
    ctx.fillStyle = "#0a0c1c";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#56608a";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 160, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 232, 20, "#a9b4d6");
      text("Move: Left / Right or A / D      Restart: R", W / 2, 300, 18, "#a9b4d6");
      text("Press Enter or Space to start", W / 2, 370, 26, "#5ce1ff");
      drawShip(false);
      return;
    }

    const crashed = state === "hit" || state === "over";
    ctx.globalAlpha = crashed ? 0.3 : 1;
    for (const rock of rocks) {
      if (rock !== hitRock) drawRock(rock, "#6f6257", "#b7a593", 2);
    }
    ctx.globalAlpha = 1;

    if (crashed) drawRock(hitRock, "#a8653f", "#ffe36e", 4);
    drawShip(crashed);
    if (crashed) drawImpact();

    text(`Points ${points}`, 20, 28, 22, "#ffffff", "left");
    if (state === "over") drawGameOver();
  }

  function keyName(event) {
    return event.code || event.key;
  }

  function direction(name) {
    if (name === "ArrowLeft" || name === "KeyA" || name === "a" || name === "A") return "left";
    if (name === "ArrowRight" || name === "KeyD" || name === "d" || name === "D") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    const side = direction(name);
    if (side) {
      held[side].add(name);
      event.preventDefault();
    } else if (name === "KeyR" || name === "r" || name === "R") {
      if (!event.repeat) startRound();
    } else if (name === "Enter" || name === "NumpadEnter" || name === "Space" || name === " ") {
      event.preventDefault();
      if (state === "title" && !event.repeat) startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    const side = direction(name);
    if (side) held[side].delete(name);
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
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
