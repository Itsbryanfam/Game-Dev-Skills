(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 22;
  const SHIP_SHAPE = [[0, -24], [22, 18], [0, 10], [-22, 18]];
  const POINTS_PER_SECOND = 10;
  // The frozen hit is shown alone for this long before the game-over panel fades in.
  const HIT_HOLD = 1.6;
  const PANEL_FADE = 0.35;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 26,
  }));

  const held = { left: new Set(), right: new Set() };

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;
  let best = 0;
  let impact = null;
  let sinceHit = 0;

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    points = 0;
    impact = null;
    sinceHit = 0;
    telemetry("start");
  }

  // Rises from 0 toward 1 without ever levelling off completely.
  function difficulty() {
    return elapsed / (elapsed + 45);
  }

  function spawnRock() {
    const k = difficulty();
    const r = 16 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    const outline = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.82 + Math.random() * 0.3);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r * 1.2,
      r,
      outline,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      vy: (180 + 420 * k) * (0.85 + Math.random() * 0.3),
    });
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [shipX + x, SHIP_Y + y]);
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.outline.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function inside(point, poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > point[1] !== yj > point[1] &&
          point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) {
        result = !result;
      }
    }
    return result;
  }

  // Returns where the two shapes touch, or null if they do not.
  function contactPoint(a, b) {
    const hits = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = segmentCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) hits.push(p);
      }
    }
    if (!hits.length) {
      if (inside(a[0], b)) return a[0];
      if (inside(b[0], a)) return b[0];
      return null;
    }
    return [
      hits.reduce((sum, p) => sum + p[0], 0) / hits.length,
      hits.reduce((sum, p) => sum + p[1], 0) / hits.length,
    ];
  }

  function hitShip(rock, at) {
    state = "over";
    sinceHit = 0;
    best = Math.max(best, points);
    impact = {
      rock,
      x: at[0],
      y: at[1],
      sparks: Array.from({ length: 26 }, () => {
        const a = Math.random() * Math.PI * 2;
        const v = 60 + Math.random() * 200;
        return { dx: Math.cos(a) * v, dy: Math.sin(a) * v };
      }),
    };
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    elapsed += dt;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    shipX = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, shipX + direction * SHIP_SPEED * dt));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += (0.85 - 0.65 * difficulty()) * (0.75 + Math.random() * 0.5);
    }

    const ship = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    for (const rock of rocks) {
      if (Math.abs(rock.x - shipX) > rock.r * 1.2 + SHIP_HALF) continue;
      if (Math.abs(rock.y - SHIP_Y) > rock.r * 1.2 + 24) continue;
      const at = contactPoint(ship, rockPolygon(rock));
      if (at) {
        hitShip(rock, at);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    while (points < total) {
      points += 1;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawRock(rock, fill, stroke, lineWidth) {
    tracePolygon(rockPolygon(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(
      rock.x + Math.cos(rock.angle) * rock.r * 0.35,
      rock.y + Math.sin(rock.angle) * rock.r * 0.35,
      rock.r * 0.2, 0, Math.PI * 2,
    );
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.fill();
  }

  function drawShip(damaged) {
    if (!damaged && state === "playing") {
      const flicker = 8 + Math.random() * 9;
      tracePolygon([[shipX - 7, SHIP_Y + 13], [shipX + 7, SHIP_Y + 13], [shipX, SHIP_Y + 14 + flicker]]);
      ctx.fillStyle = "#ffb347";
      ctx.fill();
    }
    tracePolygon(shipPolygon());
    ctx.fillStyle = damaged ? "#ff4d5e" : "#5ce1ff";
    ctx.fill();
    ctx.lineWidth = damaged ? 3 : 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(shipX, SHIP_Y - 4, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#08324a";
    ctx.fill();
  }

  function drawImpact() {
    const { x, y, rock, sparks } = impact;

    const flash = Math.max(0, 1 - sinceHit / 0.25);
    ctx.fillStyle = `rgba(255, 60, 70, ${0.4 * flash})`;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    drawRock(rock, "#c9772f", "#ffe066", 4);
    drawShip(true);

    const travel = Math.min(sinceHit, 0.5);
    ctx.strokeStyle = "#ffd23f";
    ctx.lineWidth = 3;
    for (const { dx, dy } of sparks) {
      ctx.beginPath();
      ctx.moveTo(x + dx * travel * 0.55, y + dy * travel * 0.55);
      ctx.lineTo(x + dx * travel * 0.7, y + dy * travel * 0.7);
      ctx.stroke();
    }

    const pulse = 1 + Math.sin(sinceHit * 7) * 0.05;
    ctx.beginPath();
    ctx.arc(x, y, 58 * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = "#ff4d5e";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 5 : 15;
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    const labelX = Math.min(W - 50, Math.max(50, x));
    const labelY = Math.min(rock.y - rock.r, y - 58) - 26;
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#05070f";
    ctx.font = 'bold 34px "Trebuchet MS", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeText("HIT!", labelX, labelY);
    text("HIT!", labelX, labelY, 34, "#ff6b78");
  }

  // Sits in the top half so the ship and the rock stay uncovered below it.
  function drawGameOver(alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(14, 20, 40, 0.94)";
    ctx.strokeStyle = "#34406b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 220, 56, 440, 220, 16);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 102, 42, "#ff6b78");
    text(`Points: ${points}`, W / 2, 162, 36, "#ffffff");
    text(`Best: ${best}`, W / 2, 202, 20, "#9aa6cc");
    text("Press R to play again", W / 2, 244, 22, "#5ce1ff");
    ctx.restore();
  }

  function drawTitle() {
    text("ROCK DODGE", W / 2, 150, 78, "#ffffff");
    text("Dodge the falling rocks. Survive to score.", W / 2, 222, 22, "#9aa6cc");
    text("\u2190 \u2192  or  A D   move", W / 2, 298, 22, "#ffffff");
    text("R   restart", W / 2, 332, 22, "#ffffff");
    text("Press Enter or Space to start", W / 2, 402, 28, "#5ce1ff");
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0f22";
    ctx.fillRect(0, 0, W, H);

    if (state === "over") {
      const shake = Math.max(0, 1 - sinceHit / 0.35) * 7;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = "#56618c";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      drawShip(false);
      drawTitle();
      return;
    }

    const over = state === "over";
    for (const rock of rocks) {
      if (over && rock === impact.rock) continue;
      ctx.globalAlpha = over ? 0.3 : 1;
      drawRock(rock, "#8b7765", "#c9b49c", 2);
    }
    ctx.globalAlpha = 1;

    if (!over) {
      drawShip(false);
      text(`Points: ${points}`, 18, 26, 24, "#ffffff", "left");
      return;
    }

    drawImpact();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    text(`Points: ${points}`, 18, 26, 24, "#ffffff", "left");
    if (sinceHit >= HIT_HOLD) {
      drawGameOver(Math.min(1, (sinceHit - HIT_HOLD) / PANEL_FADE));
    }
  }

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;

    if (state === "playing") {
      pending += dt;
      while (pending >= STEP && state === "playing") {
        update(STEP);
        pending -= STEP;
      }
    } else {
      pending = 0;
      if (state === "over") sinceHit += dt;
    }

    if (state !== "over") {
      for (const star of stars) star.y = (star.y + star.speed * dt) % H;
    }

    draw();
    requestAnimationFrame(frame);
  }

  function directionOf(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = directionOf(event);
    if (direction) {
      event.preventDefault();
      held[direction].add(event.code || event.key.toLowerCase());
      return;
    }
    const confirm = event.key === "Enter" || event.key === " " || event.code === "Space";
    const restart = event.key.toLowerCase() === "r" || event.code === "KeyR";
    if (confirm) event.preventDefault();
    if (event.repeat) return;
    if ((confirm && state === "title") || (restart && state !== "title")) startRound();
  });

  window.addEventListener("keyup", (event) => {
    const direction = directionOf(event);
    if (direction) held[direction].delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  requestAnimationFrame(frame);
})();
