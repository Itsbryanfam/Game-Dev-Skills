(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 22;
  const POINTS_PER_SECOND = 10;
  // How long the frozen collision stays uncovered before the game-over panel.
  const MOMENT_SECONDS = 1.6;

  // Ship outline relative to its center; used for both drawing and collision.
  const HULL = [[0, -24], [9, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-9, -6]];

  const ship = { x: W / 2, y: H - 40 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  let state = "title";
  let rocks = [];
  let sparks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let hit = null;
  let sinceHit = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    rocks = [];
    sparks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    hit = null;
    sinceHit = 0;
    log("start");
  }

  function spawnRock() {
    const r = 15 + Math.random() * 20;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? ship.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 11) * Math.PI * 2;
      const d = r * (0.88 + Math.random() * 0.18);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function closestOnSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return [ax + dx * t, ay + dy * t];
  }

  // Returns the contact point if the rock touches the hull, else null.
  function contact(rock) {
    const px = rock.x - ship.x;
    const py = rock.y - ship.y;
    const reach = rock.r * 0.95;
    let inside = false;
    let nearest = null;
    let nearestDist = Infinity;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[i];
      const [bx, by] = HULL[j];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      const c = closestOnSegment(px, py, ax, ay, bx, by);
      const d = Math.hypot(px - c[0], py - c[1]);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = c;
      }
    }
    if (!inside && nearestDist > reach) return null;
    return { x: ship.x + nearest[0], y: ship.y + nearest[1] };
  }

  function endRound(rock, point) {
    state = "hit";
    hit = { rock, x: point.x, y: point.y };
    sinceHit = 0;
    best = Math.max(best, points);
    sparks = Array.from({ length: 28 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      return { x: point.x, y: point.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.6 };
    });
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    if (state === "hit" || state === "over") {
      sinceHit += dt;
      for (const p of sparks) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
      }
      sparks = sparks.filter((p) => p.life > 0);
      if (state === "hit" && sinceHit >= MOMENT_SECONDS) state = "over";
      return;
    }

    for (const s of stars) {
      s.y += s.s * 18 * dt;
      if (s.y > H) {
        s.y = 0;
        s.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    const dir =
      (held.has("arrowright") || held.has("d") ? 1 : 0) -
      (held.has("arrowleft") || held.has("a") ? 1 : 0);
    ship.x = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, ship.x + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.75 - elapsed * 0.01) * (0.7 + Math.random() * 0.6);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    for (const rock of rocks) {
      const point = contact(rock);
      if (point) {
        endRound(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function tracePolygon(points_) {
    ctx.beginPath();
    points_.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, culprit) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = culprit ? "#c8603a" : "#7d7468";
    ctx.fill();
    ctx.lineWidth = culprit ? 4 : 2;
    ctx.strokeStyle = culprit ? "#ffe066" : "#b9ae9c";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip() {
    const damaged = hit !== null;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      tracePolygon([[-6, 13], [0, 24 + Math.random() * 7], [6, 13]]);
      ctx.fill();
    }
    tracePolygon(HULL);
    ctx.fillStyle = damaged ? (sinceHit < MOMENT_SECONDS && sinceHit % 0.3 < 0.15 ? "#ffffff" : "#ff4d5e") : "#4fd8ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#eafaff";
    ctx.stroke();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.ellipse(0, -4, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const grow = Math.min(1, sinceHit / 0.25);
    ctx.save();
    ctx.strokeStyle = "#ff3048";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, 14 + 46 * grow + Math.sin(sinceHit * 8) * 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.translate(hit.x, hit.y);
    tracePolygon(Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 6 : 19;
      return [Math.cos(a) * d, Math.sin(a) * d];
    }));
    ctx.fillStyle = "#ffe066";
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#ffd166";
    for (const p of sparks) ctx.fillRect(p.x - 2, p.y - 2, 4, 4);

    const labelX = Math.max(60, Math.min(W - 60, hit.x));
    const labelY = Math.min(hit.y, hit.rock.y - hit.rock.r) - 42;
    text("HIT!", labelX, labelY, 34, "#ff5d6e");
  }

  function text(value, x, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(3, size / 8);
    ctx.strokeStyle = "#05060f";
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = "rgba(14,18,40,0.92)";
    ctx.strokeStyle = "#4fd8ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8a93c4";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    ctx.save();
    if (hit && sinceHit < 0.3) {
      const amp = 7 * (1 - sinceHit / 0.3);
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }
    if (hit) {
      // Fade the bystanders so the rock that did it stands out.
      ctx.globalAlpha = 0.35;
      for (const rock of rocks) if (rock !== hit.rock) drawRock(rock, false);
      ctx.globalAlpha = 1;
      drawRock(hit.rock, true);
    } else {
      for (const rock of rocks) drawRock(rock, false);
    }
    if (state !== "title") drawShip();
    if (hit) drawImpact();
    ctx.restore();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#4fd8ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 22, "#e6e9ff");
      text("Move:  \u2190 \u2192  or  A D        Restart:  R", W / 2, 280, 20, "#aab2dd");
      text("Press Enter or Space to start", W / 2, 360, 28, "#ffe066");
      drawShip();
      return;
    }

    if (state !== "over") {
      text(`Points: ${points}`, W / 2, 26, 24, "#e6e9ff");
    } else {
      // Kept in the upper part of the screen so the collision stays visible below.
      panel(W / 2 - 210, 40, 420, 230);
      text("GAME OVER", W / 2, 88, 46, "#ff5d6e");
      text(`Points: ${points}`, W / 2, 147, 34, "#ffffff");
      text(`Best: ${best}`, W / 2, 188, 20, "#aab2dd");
      text("Press R, Enter or Space to play again", W / 2, 235, 19, "#ffe066");
    }
  }

  addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const confirm = key === "enter" || key === " ";
    if (confirm || key.startsWith("arrow")) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (confirm && (state === "title" || state === "over"))) startRound();
  });
  addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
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
