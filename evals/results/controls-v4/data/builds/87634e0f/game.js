(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 24;
  const POINTS_PER_SECOND = 10;
  // How long the collision is shown, uncovered, before the game-over panel.
  const HIT_PAUSE = 1.6;

  const SHIP_SHAPE = [
    [0, -24], [8, -8], [24, 12], [9, 10], [0, 16], [-9, 10], [-24, 12], [-8, -8],
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;
  let hitRock = null;
  let contact = null;
  let hitTime = 0;
  let clock = 0;
  const held = new Set();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.6;
    points = 0;
    hitRock = null;
    contact = null;
    hitTime = 0;
    telemetry("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 20;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.22;
    const x = aimed
      ? Math.min(W - r, Math.max(r, shipX + (Math.random() - 0.5) * 30))
      : r + Math.random() * (W - 2 * r);
    const baseSpeed = Math.min(520, 170 + elapsed * 5);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.3);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x,
      y: -r * 1.2,
      r,
      speed: baseSpeed * (0.9 + Math.random() * 0.25),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape,
    });
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [shipX + x, SHIP_Y + y]);
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function pointInPolygon([px, py], poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function segmentCrossing(a, b, c, d) {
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

  // Returns a point where the drawn outlines touch, so every hit is a visible one.
  function findContact(rock) {
    if (Math.abs(rock.x - shipX) > rock.r * 1.1 + SHIP_HALF_WIDTH) return null;
    if (Math.abs(rock.y - SHIP_Y) > rock.r * 1.1 + 24) return null;
    const ship = shipPolygon();
    const poly = rockPolygon(rock);
    const found = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < poly.length; j++) {
        const p = segmentCrossing(
          ship[i], ship[(i + 1) % ship.length],
          poly[j], poly[(j + 1) % poly.length],
        );
        if (p) found.push(p);
      }
    }
    if (found.length) {
      return [
        found.reduce((n, p) => n + p[0], 0) / found.length,
        found.reduce((n, p) => n + p[1], 0) / found.length,
      ];
    }
    return ship.find((p) => pointInPolygon(p, poly)) || null;
  }

  function hit(rock, point) {
    state = "hit";
    hitRock = rock;
    contact = point;
    hitTime = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;

    if (state === "hit" || state === "over") {
      hitTime += dt;
      if (state === "hit" && hitTime >= HIT_PAUSE) state = "over";
      return;
    }

    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, shipX));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      const interval = Math.max(0.2, 0.8 * Math.exp(-elapsed / 45));
      spawnTimer += interval * (0.8 + Math.random() * 0.4);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    for (const rock of rocks) {
      const point = findContact(rock);
      if (point) {
        hit(rock, point);
        return;
      }
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, fill, stroke, lineWidth) {
    tracePolygon(rockPolygon(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  function drawShip(wasHit) {
    if (!wasHit && state === "playing") {
      const flame = 10 + Math.sin(clock * 40) * 4;
      tracePolygon([
        [shipX - 6, SHIP_Y + 13],
        [shipX, SHIP_Y + 14 + flame],
        [shipX + 6, SHIP_Y + 13],
      ]);
      ctx.fillStyle = "#ffb03a";
      ctx.fill();
    }
    tracePolygon(shipPolygon());
    ctx.fillStyle = wasHit ? "#ff3b4e" : "#5ee7ff";
    ctx.fill();
    ctx.lineWidth = wasHit ? 3 : 2;
    ctx.strokeStyle = wasHit ? "#ffffff" : "#d8fbff";
    ctx.stroke();
    ctx.fillStyle = "#0b1630";
    ctx.beginPath();
    ctx.arc(shipX, SHIP_Y - 3, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawImpact() {
    const [x, y] = contact;
    const burst = Math.min(1, hitTime / 0.3);

    ctx.strokeStyle = "#ffe45c";
    ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const inner = 8 + burst * 10;
      const outer = inner + (i % 2 ? 9 : 18);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
      ctx.stroke();
    }

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();

    const pulse = (hitTime % 0.8) / 0.8;
    ctx.strokeStyle = `rgba(255, 228, 92, ${1 - pulse})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(shipX, SHIP_Y, 34 + pulse * 46, 0, Math.PI * 2);
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function render() {
    ctx.fillStyle = "#080c1c";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#7d8bb5";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      drawShip(false);
      text("ROCK DODGE", W / 2, 150, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 225, 22, "#c5cde8");
      text("Move: \u2190 \u2192  or  A / D        Restart: R", W / 2, 285, 20, "#8f9bc4");
      text("Press Enter or Space to start", W / 2, 355, 28, "#ffe45c");
      return;
    }

    const stopped = state !== "playing";
    ctx.save();
    if (state === "hit" && hitTime < 0.25) {
      const shake = (0.25 - hitTime) * 24;
      ctx.translate(Math.sin(hitTime * 110) * shake, Math.cos(hitTime * 90) * shake);
    }

    for (const rock of rocks) {
      if (rock === hitRock) continue;
      if (stopped) drawRock(rock, "#2a2b36", "#444758", 2);
      else drawRock(rock, "#8b7564", "#c4ab95", 2);
    }
    if (stopped) {
      drawRock(hitRock, "#d9822b", "#ffe45c", 4);
      drawShip(true);
      drawImpact();
    } else {
      drawShip(false);
    }
    ctx.restore();

    text(`Points: ${points}`, 20, 30, 26, "#ffffff", "left");

    if (state === "over") {
      // The panel stays in the upper part of the screen, clear of the collision.
      ctx.fillStyle = "rgba(14, 20, 44, 0.94)";
      ctx.fillRect(280, 80, 400, 250);
      ctx.strokeStyle = "#5ee7ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(280, 80, 400, 250);
      text("GAME OVER", W / 2, 130, 46, "#ff5d6c");
      text("Points", W / 2, 180, 20, "#8f9bc4");
      text(String(points), W / 2, 225, 56, "#ffffff");
      text("Press R, Enter or Space to play again", W / 2, 295, 18, "#ffe45c");
    }
  }

  function keyName(event) {
    // event.code keeps A, D and R in place on non-Latin keyboard layouts.
    if (/^Key[ADR]$/.test(event.code) && !/^[a-z]$/i.test(event.key)) {
      return event.code.slice(3).toLowerCase();
    }
    return event.key.toLowerCase();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    if (key === "r" && state !== "title") {
      startRound();
    } else if ((key === "enter" || key === " ") && (state === "title" || state === "over")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a hidden tab does not skip the game ahead.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
