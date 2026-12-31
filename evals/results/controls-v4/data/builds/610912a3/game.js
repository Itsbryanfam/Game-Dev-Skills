"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_HALF_W = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen collision stays uncovered before the game-over panel fades in.
  const MOMENT = 1.6;
  const PANEL_FADE = 0.35;
  // Outline relative to the ship's position; used for both drawing and collision.
  const HULL = [[0, -24], [9, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
    v: 8 + Math.random() * 26,
  }));

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let overTime = 0;
  let impact = null;
  const held = new Set();

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    log("points", { v });
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    overTime = 0;
    impact = null;
    log("start");
    setPoints(0);
  }

  function spawnRock() {
    const r = 16 + Math.random() * 20;
    // Some rocks aim near the ship so that standing still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed ? shipX + (Math.random() - 0.5) * 60 : Math.random() * W;
    const sides = 11;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed: Math.min(620, 170 + elapsed * 5) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.88 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  // Returns the point on the ship where the circle touches it, or null.
  function contactPoint(cx, cy, radius) {
    let inside = false;
    let best = null;
    let bestDist = Infinity;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const ax = shipX + HULL[j][0], ay = SHIP_Y + HULL[j][1];
      const bx = shipX + HULL[i][0], by = SHIP_Y + HULL[i][1];
      if ((ay > cy) !== (by > cy) && cx < ((bx - ax) * (cy - ay)) / (by - ay) + ax) inside = !inside;
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / (dx * dx + dy * dy)));
      const px = ax + dx * t, py = ay + dy * t;
      const dist = Math.hypot(cx - px, cy - py);
      if (dist < bestDist) {
        bestDist = dist;
        best = { x: px, y: py };
      }
    }
    return inside || bestDist <= radius ? best : null;
  }

  function hit(rock, point) {
    state = "over";
    overTime = 0;
    impact = {
      rock,
      x: point.x,
      y: point.y,
      shards: Array.from({ length: 16 }, (_, i) => ({
        a: (i / 16) * Math.PI * 2 + Math.random() * 0.3,
        d: 24 + Math.random() * 34,
      })),
    };
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    if (state === "over") {
      overTime += dt;
      return;
    }

    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) {
        s.y -= H;
        s.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    const dir =
      (held.has("arrowright") || held.has("d") ? 1 : 0) -
      (held.has("arrowleft") || held.has("a") ? 1 : 0);
    shipX = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, shipX + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    for (const rock of rocks) {
      const point = contactPoint(rock.x, rock.y, rock.r * 0.93);
      if (point) {
        hit(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function drawRock(rock, fill, stroke) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fill();
    ctx.restore();
  }

  function drawShip(x, y, damaged) {
    ctx.save();
    ctx.translate(x, y);
    if (!damaged && state === "playing") {
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 24 + Math.random() * 10);
      ctx.lineTo(6, 13);
      ctx.fillStyle = "#ffb347";
      ctx.fill();
    }
    ctx.beginPath();
    HULL.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = damaged ? "#ff3b4e" : "#5fe3ff";
    ctx.strokeStyle = damaged ? "#ffffff" : "#d8faff";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#10233f";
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
    const { rock, x, y, shards } = impact;
    const burst = Math.min(1, overTime / 0.35);
    const pulse = 0.5 + 0.5 * Math.sin(overTime * 8);

    drawRock(rock, "#d9822b", "#ffe08a");
    drawShip(shipX, SHIP_Y, true);

    ctx.beginPath();
    ctx.arc(rock.x, rock.y, rock.r + 9 + pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Sparks clear away so they don't hide the ship and rock.
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, Math.min(1, (0.8 - overTime) / 0.4))})`;
    ctx.lineWidth = 3;
    for (const s of shards) {
      const from = s.d * burst * 0.6;
      const to = 10 + s.d * burst;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(s.a) * from, y + Math.sin(s.a) * from);
      ctx.lineTo(x + Math.cos(s.a) * to, y + Math.sin(s.a) * to);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, 6 + pulse * 2, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    const side = shipX > W - 170 ? -1 : 1;
    text("HIT!", shipX + side * 100, SHIP_Y - 24, 34, "#ff6b7a");
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0b1026";
    ctx.fillRect(0, 0, W, H);

    if (state === "over" && overTime < 0.3) {
      const k = (1 - overTime / 0.3) * 9;
      ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
    }

    ctx.fillStyle = "#8b96c9";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#5fe3ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 228, 24, "#c7cff2");
      text("Move: \u2190 \u2192 or A / D        Restart: R", W / 2, 282, 22, "#c7cff2");
      text("Press Enter or Space to start", W / 2, 360, 30, "#ffe08a");
      drawShip(shipX, SHIP_Y, false);
      return;
    }

    for (const rock of rocks) {
      if (impact && rock === impact.rock) continue;
      ctx.globalAlpha = impact ? 0.35 : 1;
      drawRock(rock, "#8d7b6c", "#c9b7a3");
    }
    ctx.globalAlpha = 1;

    if (state === "playing") {
      drawShip(shipX, SHIP_Y, false);
      text(`Points: ${points}`, 20, 28, 26, "#ffffff", "left");
      return;
    }

    if (overTime < 0.15) {
      ctx.fillStyle = `rgba(255,60,80,${0.4 * (1 - overTime / 0.15)})`;
      ctx.fillRect(0, 0, W, H);
    }
    drawImpact();

    if (overTime < MOMENT) {
      text(`Points: ${points}`, 20, 28, 26, "#ffffff", "left");
      return;
    }
    // The panel sits high enough that the collision below it stays visible.
    ctx.globalAlpha = Math.min(1, (overTime - MOMENT) / PANEL_FADE);
    ctx.fillStyle = "rgba(20,28,62,0.94)";
    ctx.strokeStyle = "#5fe3ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 220, 80, 440, 250, 16);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 135, 48, "#ff6b7a");
    text(`Points: ${points}`, W / 2, 208, 36, "#ffffff");
    text("Press R to play again", W / 2, 283, 26, "#ffe08a");
    ctx.globalAlpha = 1;
  }

  const CODES = { ArrowLeft: "arrowleft", ArrowRight: "arrowright", KeyA: "a", KeyD: "d", KeyR: "r", Enter: "enter", NumpadEnter: "enter", Space: " " };
  const keyName = (e) => CODES[e.code] || e.key.toLowerCase();

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = keyName(e);
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) e.preventDefault();
    held.add(key);
    if (e.repeat) return;
    if (state === "title" && (key === "enter" || key === " ")) startRound();
    else if (state !== "title" && key === "r") startRound();
  });
  window.addEventListener("keyup", (e) => held.delete(keyName(e)));
  window.addEventListener("blur", () => held.clear());

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
