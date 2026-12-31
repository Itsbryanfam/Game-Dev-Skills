(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 460;
  const SHIP_HALF_WIDTH = 22;
  // The outline is used both for drawing and for collision, so hits match what is on screen.
  const SHIP_SHAPE = [[0, -24], [8, -6], [22, 14], [8, 10], [0, 16], [-8, 10], [-22, 14], [-8, -6]];
  const POINTS_PER_SECOND = 10;
  // How long the collision stays uncovered before the game-over panel appears.
  const MOMENT_SECONDS = 1.6;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let sparks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let momentAge = 0;
  let killer = null;
  let impact = null;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    sparks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    momentAge = 0;
    killer = null;
    impact = null;
    telemetry("start");
    telemetry("points", { v: 0 });
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? shipX + (Math.random() - 0.5) * 40 : r + Math.random() * (W - 2 * r);
    const corners = 11;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r - 4,
      r,
      speed: Math.min(560, 170 + elapsed * 5.5) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.24);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function rockOutline(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function shipOutline() {
    return SHIP_SHAPE.map(([x, y]) => [shipX + x, SHIP_Y + y]);
  }

  function pointInPolygon([px, py], poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function segmentCrossing([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
    const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (den === 0) return null;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den;
    const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [ax + t * (bx - ax), ay + t * (by - ay)];
  }

  function contactPoint(a, b) {
    const found = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = segmentCrossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) found.push(...a.filter((p) => pointInPolygon(p, b)), ...b.filter((p) => pointInPolygon(p, a)));
    if (!found.length) return null;
    return {
      x: found.reduce((sum, p) => sum + p[0], 0) / found.length,
      y: found.reduce((sum, p) => sum + p[1], 0) / found.length,
    };
  }

  function hitShip(rock, at) {
    state = "hit";
    killer = rock;
    impact = at;
    momentAge = 0;
    best = Math.max(best, points);
    sparks = Array.from({ length: 28 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      return { x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.6 };
    });
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    if (state === "title" || state === "playing") {
      for (const star of stars) {
        star.y += star.speed * dt;
        if (star.y > H) {
          star.y -= H;
          star.x = Math.random() * W;
        }
      }
    }

    if (state === "hit" || state === "over") {
      momentAge += dt;
      for (const p of sparks) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
      }
      sparks = sparks.filter((p) => p.life > 0);
      if (state === "hit" && momentAge >= MOMENT_SECONDS) state = "over";
      return;
    }

    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, shipX));

    elapsed += dt;
    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 28));
    }

    const ship = shipOutline();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - shipX) > rock.r * 1.1 + SHIP_HALF_WIDTH || Math.abs(rock.y - SHIP_Y) > rock.r * 1.1 + 24) continue;
      const at = contactPoint(ship, rockOutline(rock));
      if (at) {
        hitShip(rock, at);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function trace(points2d) {
    ctx.beginPath();
    points2d.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, fill, edge, width) {
    trace(rockOutline(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawShip(wrecked) {
    if (state === "playing") {
      const flame = 10 + Math.random() * 10;
      trace([[shipX - 6, SHIP_Y + 13], [shipX, SHIP_Y + 16 + flame], [shipX + 6, SHIP_Y + 13]]);
      ctx.fillStyle = "#ffb347";
      ctx.fill();
    }
    trace(shipOutline());
    ctx.fillStyle = wrecked ? "#ff3b4e" : "#5ce1ff";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = wrecked ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = "#06223a";
    ctx.beginPath();
    ctx.ellipse(shipX, SHIP_Y - 2, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawImpact() {
    const pulse = (Math.sin(momentAge * 9) + 1) / 2;
    ctx.strokeStyle = "#ffe45c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(impact.x, impact.y, 58 + pulse * 7 + Math.max(0, 0.3 - momentAge) * 300, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 4 : 11;
      const x = impact.x + Math.cos(a) * d;
      const y = impact.y + Math.sin(a) * d;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffe45c";
    ctx.fill();

    for (const p of sparks) {
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = "#ffb347";
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    ctx.fillStyle = "#090b1a";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8d96c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#5ce1ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 20, "#dfe4ff");
      text("Move: \u2190 \u2192  or  A D      Restart: R", W / 2, 270, 20, "#8d96c4");
      text("Press ENTER or SPACE to start", W / 2, 350, 26, "#ffe45c");
      drawShip(false);
      return;
    }

    const dead = state !== "playing";
    for (const rock of rocks) {
      if (rock !== killer) drawRock(rock, "#7a6a5d", "#c7b4a1", 2);
    }

    if (dead) {
      // Everything except the ship and the rock that hit it recedes.
      ctx.fillStyle = "rgba(5, 6, 15, 0.62)";
      ctx.fillRect(0, 0, W, H);
      drawRock(killer, "#e0782f", "#ffe45c", 4);
    }

    drawShip(dead);
    if (dead) drawImpact();

    text(`POINTS ${points}`, 20, 28, 24, "#ffffff", "left");
    if (best) text(`BEST ${best}`, W - 20, 28, 20, "#8d96c4", "right");

    if (state === "hit" && momentAge < 0.12) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.5 * (1 - momentAge / 0.12)})`;
      ctx.fillRect(0, 0, W, H);
    }

    if (state === "over") {
      ctx.fillStyle = "rgba(14, 17, 40, 0.94)";
      ctx.fillRect(W / 2 - 230, 90, 460, 230);
      ctx.strokeStyle = "#5ce1ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 230, 90, 460, 230);
      text("GAME OVER", W / 2, 140, 48, "#ff6675");
      text(`Points: ${points}`, W / 2, 205, 32, "#ffffff");
      text("Press R, ENTER or SPACE to play again", W / 2, 275, 18, "#ffe45c");
    }
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);

  function keyCode(event) {
    if (GAME_KEYS.has(event.code)) return event.code;
    // Synthetic events may carry only `key`.
    const k = event.key;
    if (k === " ") return "Space";
    if (k && k.length === 1) return "Key" + k.toUpperCase();
    return k;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const code = keyCode(event);
    if (!GAME_KEYS.has(code)) return;
    event.preventDefault();
    held.add(code);
    if (event.repeat) return;

    const confirm = code === "Enter" || code === "NumpadEnter" || code === "Space";
    if (code === "KeyR" && state !== "title") startRound();
    else if (confirm && (state === "title" || state === "over")) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(keyCode(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a hidden tab does not fast-forward the round.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
