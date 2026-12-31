(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 46;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen impact stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.8;

  // Circles approximating the drawn hull, relative to the ship's centre.
  const HULL = [
    { x: 0, y: -13, r: 6 },
    { x: 0, y: 1, r: 11 },
    { x: -13, y: 10, r: 7 },
    { x: 13, y: 10, r: 7 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.8 + 0.4,
    v: Math.random() * 30 + 10,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let time = 0;
  let points = 0;
  let spawnIn = 0;
  let best = 0;
  let hit = null;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    time = 0;
    points = 0;
    spawnIn = 0.6;
    hit = null;
    log("start");
  }

  function spawnRock() {
    const r = 15 + Math.random() * 21;
    // Some rocks are aimed at the ship so that standing still is never safe.
    const x = Math.random() < 0.25
      ? Math.min(W - r, Math.max(r, shipX))
      : r + Math.random() * (W - 2 * r);
    const speed = Math.min(560, 170 + time * 6) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 11 }, () => 0.82 + Math.random() * 0.2);
    rocks.push({ x, y: -r, r, speed, shape, angle: Math.random() * 7, spin: Math.random() * 3 - 1.5 });
  }

  function findContact(rock) {
    for (const c of HULL) {
      const cx = shipX + c.x;
      const cy = SHIP_Y + c.y;
      const dx = rock.x - cx;
      const dy = rock.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < c.r + rock.r * 0.9) {
        const k = d ? Math.min(1, c.r / d) : 0;
        return { x: cx + dx * k, y: cy + dy * k };
      }
    }
    return null;
  }

  function endRound(rock, contact) {
    state = "hit";
    const newBest = points > best;
    best = Math.max(best, points);
    hit = { rock, x: contact.x, y: contact.y, age: 0, newBest };
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    if (state === "hit" || state === "over") {
      hit.age += dt;
      if (state === "hit" && hit.age >= HIT_HOLD) state = "over";
      return;
    }

    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) { s.y -= H; s.x = Math.random() * W; }
    }
    if (state !== "playing") return;

    time += dt;

    const dir = (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
    shipX = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, shipX + dir * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - time * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    for (const rock of rocks) {
      const contact = findContact(rock);
      if (contact) {
        endRound(rock, contact);
        return;
      }
    }

    const total = Math.floor(time * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function drawRock(rock, fill, stroke, width) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.25, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(x, y, damaged) {
    ctx.save();
    ctx.translate(x, y);
    if (state === "playing") {
      ctx.fillStyle = "#ffab3d";
      ctx.beginPath();
      ctx.moveTo(-7, 13);
      ctx.lineTo(0, 24 + Math.random() * 9);
      ctx.lineTo(7, 13);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(8, -3);
    ctx.lineTo(22, 16);
    ctx.lineTo(6, 12);
    ctx.lineTo(-6, 12);
    ctx.lineTo(-22, 16);
    ctx.lineTo(-8, -3);
    ctx.closePath();
    ctx.fillStyle = damaged ? "#ff4d5e" : "#5ee7ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.fillStyle = "#0b2545";
    ctx.beginPath();
    ctx.ellipse(0, -2, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawImpact() {
    const flash = Math.floor(hit.age * 8) % 2 === 0 || state === "over";

    drawRock(hit.rock, "#c2543f", flash ? "#ffe45c" : "#fff", 5);
    drawShip(shipX, SHIP_Y, true);

    ctx.save();
    ctx.translate(hit.x, hit.y);
    ctx.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const r = i % 2 ? 4 : 13;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffe45c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ff3b30";
    ctx.stroke();
    ctx.restore();

    const ring = 62 + Math.max(0, 0.35 - hit.age) * 220;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, ring, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ff4d5e";
    ctx.stroke();

    const labelX = Math.min(W - 40, Math.max(40, hit.x));
    text("HIT!", labelX, hit.y - 86, 32, "#ffe45c");
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    if (hit && hit.age < 0.3) {
      const amp = (0.3 - hit.age) * 30;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }

    ctx.fillStyle = "#8b93c4";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      drawShip(shipX, SHIP_Y, false);
      text("ROCK DODGE", W / 2, 150, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 228, 22, "#c9cff5");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 268, 20, "#8b93c4");
      text("Press Enter or Space to start", W / 2, 348, 28, "#ffe45c");
      return;
    }

    for (const rock of rocks) {
      if (!hit || rock !== hit.rock) drawRock(rock, "#8a7f76", "#b9ada2", 2);
    }

    if (hit) {
      // Push everything except the collision into the background.
      ctx.fillStyle = "rgba(10,13,31,0.55)";
      ctx.fillRect(-20, -20, W + 40, H + 40);
      drawImpact();
    } else {
      drawShip(shipX, SHIP_Y, false);
    }

    text(`Points: ${points}`, 18, 26, 22, "#fff", "left");

    if (state === "over") {
      // The panel stays in the upper screen so the ship and rock remain visible below.
      ctx.fillStyle = "rgba(20,25,56,0.95)";
      ctx.strokeStyle = "#5ee7ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 56, 440, 232, 14);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 102, 44, "#ff4d5e");
      text(`Points: ${points}`, W / 2, 162, 32, "#fff");
      text(hit.newBest ? "New best!" : `Best: ${best}`, W / 2, 204, 20, "#c9cff5");
      text("Press R to play again", W / 2, 254, 24, "#ffe45c");
    }
  }

  function keyName(event) {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "ArrowLeft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "ArrowRight" || key === "d" || event.code === "KeyD") return "right";
    if (key === "r" || event.code === "KeyR") return "restart";
    if (key === "Enter" || key === " " || event.code === "Space") return "confirm";
    return null;
  }

  // Tracked per physical key so releasing A does not cancel a held Left arrow.
  const keysDown = new Map();

  function syncHeld() {
    held.clear();
    for (const name of keysDown.values()) held.add(name);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();
    if (name === "left" || name === "right") {
      keysDown.set(event.code || event.key, name);
      syncHeld();
    } else if (!event.repeat) {
      if (name === "restart" || state === "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    keysDown.delete(event.code || event.key);
    syncHeld();
  });

  window.addEventListener("blur", () => {
    keysDown.clear();
    syncHeld();
  });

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
