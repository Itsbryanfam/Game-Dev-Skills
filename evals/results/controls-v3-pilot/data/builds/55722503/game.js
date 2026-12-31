(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 470;
  const SHIP_HALF_WIDTH = 24;
  const HIT_HOLD = 1.6;
  const POINTS_PER_SECOND = 10;

  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [9, -6], [24, 14], [8, 10], [0, 16], [-8, 10], [-24, 14], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title"; // title | playing | hit | over
  let shipX = W / 2;
  let rocks = [];
  let sparks = [];
  let points = 0;
  let best = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let hitTime = 0;
  let killer = null;
  let contact = null;
  let clock = 0;
  const held = new Set();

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
    sparks = [];
    elapsed = 0;
    spawnIn = 0.6;
    hitTime = 0;
    killer = null;
    contact = null;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / 75, 1);
    const r = 16 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.22
      ? shipX + (Math.random() - 0.5) * 40
      : Math.random() * W;
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      vy: (190 + 300 * ramp + Math.max(0, elapsed - 75) * 1.5) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.92 + Math.random() * 0.14);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function nextSpawnDelay() {
    const ramp = Math.min(elapsed / 75, 1);
    return (0.75 - 0.51 * ramp) * (0.75 + Math.random() * 0.5);
  }

  // Closest point on the ship's outline to (px, py), and whether (px, py) is inside it.
  function probeShip(px, py) {
    let inside = false;
    let nearest = { x: 0, y: 0, d: Infinity };
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const ax = shipX + SHIP_SHAPE[j][0];
      const ay = SHIP_Y + SHIP_SHAPE[j][1];
      const bx = shipX + SHIP_SHAPE[i][0];
      const by = SHIP_Y + SHIP_SHAPE[i][1];
      if ((ay > py) !== (by > py) && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
      const x = ax + dx * t;
      const y = ay + dy * t;
      const d = Math.hypot(px - x, py - y);
      if (d < nearest.d) nearest = { x, y, d };
    }
    return { inside, nearest };
  }

  function hitShip(rock, point) {
    state = "hit";
    hitTime = 0;
    killer = rock;
    contact = point;
    best = Math.max(best, points);
    sparks = Array.from({ length: 34 }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 240;
      return { x: point.x, y: point.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.8 };
    });
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;

    if (state === "title" || state === "playing") {
      for (const s of stars) {
        s.y += s.speed * dt;
        if (s.y > H) {
          s.y = 0;
          s.x = Math.random() * W;
        }
      }
    }

    if (state === "hit" || state === "over") {
      hitTime += dt;
      for (const p of sparks) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
      }
      sparks = sparks.filter((p) => p.life > 0);
      if (state === "hit" && hitTime >= HIT_HOLD) state = "over";
      return;
    }

    if (state !== "playing") return;

    const dir =
      (held.has("arrowright") || held.has("d") ? 1 : 0) -
      (held.has("arrowleft") || held.has("a") ? 1 : 0);
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, shipX + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += nextSpawnDelay();
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    for (const rock of rocks) {
      if (rock.y + rock.r * 1.1 < SHIP_Y - 24) continue;
      const { inside, nearest } = probeShip(rock.x, rock.y);
      if (inside || nearest.d < rock.r * 0.94) {
        hitShip(rock, { x: nearest.x, y: nearest.y });
        return;
      }
    }

    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function tracePolygon(outline) {
    ctx.beginPath();
    outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, fill, stroke, lineWidth) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(x, fill, stroke, lineWidth, thrust) {
    ctx.save();
    ctx.translate(x, SHIP_Y);
    if (thrust) {
      ctx.fillStyle = "#ffb03a";
      tracePolygon([[-6, 13], [0, 27 + Math.sin(clock * 40) * 5], [6, 13]]);
      ctx.fill();
    }
    tracePolygon(SHIP_SHAPE);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = "#14385c";
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color, weight = "bold") {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawHit() {
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(contact.x, contact.y, 0, contact.x, contact.y, 130);
    glow.addColorStop(0, "rgba(255, 90, 60, 0.6)");
    glow.addColorStop(1, "rgba(255, 90, 60, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    const blink = hitTime < HIT_HOLD && Math.floor(hitTime * 8) % 2 === 0;
    drawRock(killer, "#c4553f", "#ffe14d", 4);
    drawShip(shipX, blink ? "#ffffff" : "#ff5468", "#ffffff", 2.5, false);

    ctx.strokeStyle = "#ffe14d";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = i % 2 ? 4 : 10;
      const x = contact.x + Math.cos(a) * d;
      const y = contact.y + Math.sin(a) * d;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.stroke();

    const ring = Math.min(hitTime / 0.5, 1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(255, 255, 255, ${1 - ring * 0.4})`;
    ctx.beginPath();
    ctx.arc(contact.x, contact.y, 160 - 90 * ring, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#ffd36b";
    for (const p of sparks) ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);

    if (state === "hit" && hitTime < 0.3) {
      const shake = (0.3 - hitTime) * 24;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = "#6c7599";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 140, 76, "#ffffff", "900");
      text("Dodge the falling rocks. The longer you last, the more you score.", W / 2, 215, 22, "#aeb8dd", "normal");
      text("\u2190 \u2192  or  A D  to move        R  to restart", W / 2, 270, 22, "#7fd8ff");
      text("Press Enter or Space to start", W / 2, 350, 30, "#ffe14d");
      drawShip(shipX, "#7fd8ff", "#e8faff", 2, true);
      return;
    }

    for (const rock of rocks) {
      if (rock !== killer) drawRock(rock, "#8a7564", "#c9b29c", 2);
    }

    if (state === "playing") {
      drawShip(shipX, "#7fd8ff", "#e8faff", 2, true);
    } else {
      drawHit();
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (state === "over") {
      // The panel stays well above the ship so the collision remains visible.
      ctx.fillStyle = "rgba(12, 16, 36, 0.92)";
      ctx.strokeStyle = "#55629a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 50, 440, 260, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 100, 48, "#ff6b7d", "900");
      text(`Points: ${points}`, W / 2, 167, 38, "#ffffff");
      text(`Best this visit: ${best}`, W / 2, 210, 20, "#aeb8dd", "normal");
      text("Press R, Enter or Space to play again", W / 2, 270, 21, "#ffe14d");
    } else {
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`Points: ${points}`, 18, 14);
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "enter"].includes(key)) {
      event.preventDefault();
    }
    held.add(key);
    if (event.repeat) return;
    const confirm = key === "enter" || key === " ";
    // Enter and Space are ignored during the hit moment so a stray press cannot skip it.
    if (key === "r" || (confirm && (state === "title" || state === "over"))) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
  }
  window.addEventListener("resize", resize);
  resize();

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min((now - last) / 1000, 0.1);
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
