"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 60;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 24;
  const POINTS_PER_SECOND = 10;
  // How long the frozen collision is shown before the game-over panel appears.
  const HIT_HOLD = 1.6;

  // Circles approximating the ship's hull, relative to its centre.
  const HULL = [
    { x: 0, y: -13, r: 6 },
    { x: 0, y: 3, r: 11 },
    { x: -15, y: 12, r: 7 },
    { x: 15, y: 12, r: 7 },
  ];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let hit = null;
  let hitAge = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    hit = null;
    hitAge = 0;
    telemetry("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    const corners = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: corners }, (_, i) => {
      const a = (i / corners) * Math.PI * 2;
      const d = r * (0.9 + Math.random() * 0.18);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    // Some rocks are aimed near the ship so that standing still is never safe.
    const x = Math.random() < 0.25
      ? shipX + (Math.random() - 0.5) * 80
      : Math.random() * W;
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function findContact(rock) {
    for (const part of HULL) {
      const px = shipX + part.x;
      const py = SHIP_Y + part.y;
      const dx = px - rock.x;
      const dy = py - rock.y;
      const dist = Math.hypot(dx, dy);
      if (dist < part.r + rock.r * 0.94) {
        const t = dist > 0 ? Math.min(1, rock.r / dist) : 0;
        return { x: rock.x + dx * t, y: rock.y + dy * t };
      }
    }
    return null;
  }

  function endRound(rock, contact) {
    state = "hit";
    hitAge = 0;
    hit = {
      rock,
      x: contact.x,
      y: contact.y,
      sparks: Array.from({ length: 22 }, () => {
        const a = Math.random() * Math.PI * 2;
        const v = 60 + Math.random() * 170;
        return { vx: Math.cos(a) * v, vy: Math.sin(a) * v };
      }),
    };
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;
    if (state === "hit" || state === "over") {
      hitAge += dt;
      if (state === "hit" && hitAge >= HIT_HOLD) state = "over";
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.s * 18 * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.75 - elapsed * 0.009);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND + 1e-6);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    for (const rock of rocks) {
      const contact = findContact(rock);
      if (contact) {
        endRound(rock, contact);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawRock(rock, fill, stroke, lineWidth) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.fill();
    ctx.restore();
  }

  function drawShip(x, y, damaged) {
    ctx.save();
    ctx.translate(x, y);
    if (state === "playing") {
      ctx.beginPath();
      ctx.moveTo(-7, 15);
      ctx.lineTo(0, 28 + Math.sin(clock * 40) * 4);
      ctx.lineTo(7, 15);
      ctx.fillStyle = "#ffb14a";
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(9, -2);
    ctx.lineTo(24, 14);
    ctx.lineTo(22, 19);
    ctx.lineTo(8, 14);
    ctx.lineTo(-8, 14);
    ctx.lineTo(-22, 19);
    ctx.lineTo(-24, 14);
    ctx.lineTo(-9, -2);
    ctx.closePath();
    ctx.fillStyle = damaged ? (Math.floor(hitAge * 8) % 2 && state === "hit" ? "#fff" : "#ff3b3b") : "#5fe3ff";
    ctx.fill();
    ctx.strokeStyle = damaged ? "#fff" : "#d8f8ff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#12324a";
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { rock, x, y, sparks } = hit;
    drawRock(rock, "#c96a3d", "#fff27a", 4);
    drawShip(shipX, SHIP_Y, true);

    const t = Math.min(hitAge, HIT_HOLD);
    ctx.strokeStyle = "#ffd24a";
    ctx.lineWidth = 3;
    for (const spark of sparks) {
      const d = 1 - Math.exp(-t * 3);
      const px = x + spark.vx * d * 0.45;
      const py = y + spark.vy * d * 0.45;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - spark.vx * 0.05, py - spark.vy * 0.05);
      ctx.stroke();
    }

    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 4 : 11;
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.strokeStyle = "#ff3b3b";
    ctx.stroke();

    const ring = state === "hit" ? 62 + Math.sin(hitAge * 12) * 6 : 62;
    ctx.beginPath();
    ctx.arc(x, y, ring, 0, Math.PI * 2);
    ctx.strokeStyle = "#ff5252";
    ctx.lineWidth = 4;
    ctx.stroke();

    if (state === "hit") {
      const labelX = Math.max(60, Math.min(W - 60, x));
      const labelY = Math.min(y, rock.y - rock.r) - 55;
      text("HIT!", labelX, labelY, 40, "#ff5252");
    }
  }

  function draw() {
    ctx.fillStyle = "#0b1022";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8c9ac4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#fff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 228, 24, "#b9c4e8");
      text("Move:  \u2190 \u2192  or  A / D", W / 2, 290, 22, "#5fe3ff");
      text("Restart:  R", W / 2, 324, 22, "#5fe3ff");
      text("Press Enter or Space to start", W / 2, 400, 28, "#ffd24a");
      drawShip(shipX, SHIP_Y, false);
      return;
    }

    const impacted = state === "hit" || state === "over";
    ctx.globalAlpha = impacted ? 0.35 : 1;
    for (const rock of rocks) {
      if (!impacted || rock !== hit.rock) drawRock(rock, "#8a7564", "#c4ae99", 2);
    }
    ctx.globalAlpha = 1;

    if (impacted) {
      drawImpact();
      if (hitAge < 0.18) {
        ctx.fillStyle = `rgba(255, 60, 60, ${0.45 * (1 - hitAge / 0.18)})`;
        ctx.fillRect(0, 0, W, H);
      }
    } else {
      drawShip(shipX, SHIP_Y, false);
    }

    if (state === "over") {
      // The panel stays in the upper part of the screen, clear of the collision.
      ctx.fillStyle = "rgba(20, 28, 58, 0.94)";
      ctx.fillRect(W / 2 - 220, 60, 440, 240);
      ctx.strokeStyle = "#5fe3ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 60, 440, 240);
      text("GAME OVER", W / 2, 110, 48, "#fff");
      text("Points", W / 2, 162, 22, "#b9c4e8");
      text(String(points), W / 2, 206, 52, "#ffd24a");
      text("Press R to play again", W / 2, 266, 24, "#5fe3ff");
    } else {
      text(`Points: ${points}`, 18, 26, 24, "#fff", "left");
    }
  }

  addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow") || key === " " || key === "enter") event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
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
