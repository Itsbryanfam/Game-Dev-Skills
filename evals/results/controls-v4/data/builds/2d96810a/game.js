(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 494;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 24;
  const POINTS_PER_SECOND = 10;
  const MOMENT_SECONDS = 1.6;

  // Outline is used for both drawing and collision, so a hit is always visible contact.
  const HULL = [[0, -26], [8, -8], [24, 12], [22, 18], [8, 14], [-8, 14], [-22, 18], [-24, 12], [-8, -8]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
    v: 10 + Math.random() * 40,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let points = 0;
  let best = 0;
  let newBest = false;
  let elapsed = 0;
  let spawnIn = 0;
  let sinceHit = 0;
  let killer = null;
  let contact = null;
  let clock = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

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
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    sinceHit = 0;
    killer = null;
    contact = null;
    newBest = false;
    player.x = W / 2;
    log("start");
    setPoints(0);
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / 75, 1);
    const r = 15 + Math.random() * 21;
    // Some rocks are aimed near the ship so that sitting still (or hugging a wall) is never safe.
    const aimed = Math.random() < 0.25;
    const rawX = aimed ? player.x + (Math.random() - 0.5) * 60 : Math.random() * W;
    const speed = (170 + 260 * ramp + Math.max(0, elapsed - 75) * 1.5) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, rawX)),
      y: -r * 1.2,
      r,
      vy: Math.min(speed, 640),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.26);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function inside([px, py], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) result = !result;
    }
    return result;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function findContact(rock) {
    if (Math.abs(rock.x - player.x) > rock.r * 1.1 + SHIP_HALF) return null;
    if (Math.abs(rock.y - player.y) > rock.r * 1.1 + 28) return null;
    const ship = HULL.map(([x, y]) => [x + player.x, y + player.y]);
    const poly = rockPolygon(rock);
    const found = [
      ...ship.filter((p) => inside(p, poly)),
      ...poly.filter((p) => inside(p, ship)),
    ];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < poly.length; j++) {
        const p = crossing(ship[i], ship[(i + 1) % ship.length], poly[j], poly[(j + 1) % poly.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) return null;
    return {
      x: found.reduce((sum, p) => sum + p[0], 0) / found.length,
      y: found.reduce((sum, p) => sum + p[1], 0) / found.length,
    };
  }

  function crash(rock, at) {
    state = "hit";
    killer = rock;
    contact = at;
    sinceHit = 0;
    newBest = points > best;
    best = Math.max(best, points);
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    clock += dt;
    if (state === "hit" || state === "over") {
      sinceHit += dt;
      if (state === "hit" && sinceHit >= MOMENT_SECONDS) state = "over";
      return;
    }
    for (const star of stars) {
      star.y = (star.y + star.v * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, player.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      const interval = Math.max(0.17, 0.68 - 0.46 * Math.min(elapsed / 75, 1) - Math.max(0, elapsed - 75) * 0.001);
      spawnIn += interval * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      const at = findContact(rock);
      if (at) {
        crash(rock, at);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function tracePolygon(points_) {
    ctx.beginPath();
    points_.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, deadly) {
    tracePolygon(rockPolygon(rock));
    ctx.fillStyle = deadly ? "#d9482f" : "#7d7488";
    ctx.fill();
    ctx.lineWidth = deadly ? 4 : 2;
    ctx.strokeStyle = deadly ? "#ffe2a8" : "#b7adc4";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(rock.x + Math.cos(rock.angle) * rock.r * 0.35, rock.y + Math.sin(rock.angle) * rock.r * 0.35, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawShip(damaged) {
    const { x, y } = player;
    ctx.save();
    ctx.translate(x, y);
    if (state === "playing" || state === "title") {
      ctx.fillStyle = "#ffb338";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 27 + Math.sin(clock * 40) * 4);
      ctx.lineTo(6, 14);
      ctx.fill();
    }
    tracePolygon(HULL);
    ctx.fillStyle = damaged && sinceHit % 0.3 < 0.15 ? "#ffffff" : "#4fe0ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#e8fbff";
    ctx.stroke();
    ctx.fillStyle = "#10304a";
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const pulse = Math.min(sinceHit / 0.35, 1);
    const { x, y } = contact;
    ctx.save();
    ctx.strokeStyle = "#ffe45c";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 14 + pulse * 40, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const from = 8 + pulse * 12;
      const to = from + 10 + (i % 2) * 10;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * from, y + Math.sin(a) * from);
      ctx.lineTo(x + Math.cos(a) * to, y + Math.sin(a) * to);
      ctx.stroke();
    }
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const labelX = Math.max(50, Math.min(W - 50, x));
    text("HIT!", labelX, Math.min(y, SHIP_Y) - 80, 30, "#ffe45c");
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(3, size / 8);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#05060f";
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8d93c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 140, 76, "#4fe0ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 222, 24, "#e8e9ff");
      text("\u2190 \u2192  or  A D  to move      R  to restart", W / 2, 268, 22, "#aab0e0");
      text("Press Enter or Space to start", W / 2, 350, 28, "#ffe45c");
      drawShip(false);
      return;
    }

    const crashed = state !== "playing";
    for (const rock of rocks) if (rock !== killer) drawRock(rock, false);
    if (crashed) {
      // Dim the bystanders, then draw the two things involved on top.
      ctx.fillStyle = "rgba(5,6,15,0.6)";
      ctx.fillRect(0, 0, W, H);
      drawRock(killer, true);
    }
    drawShip(crashed);
    if (crashed) drawImpact();

    text(`Points: ${points}`, 20, 30, 26, "#fff", "left");

    if (state === "over") {
      // The panel stays in the upper part of the screen so the crash remains visible below it.
      ctx.fillStyle = "rgba(18,22,52,0.94)";
      ctx.strokeStyle = "#4fe0ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(260, 70, 440, 260, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 122, 52, "#ff7a5c");
      text(`Points: ${points}`, W / 2, 190, 40, "#fff");
      text(newBest ? "New best!" : `Best: ${best}`, W / 2, 236, 22, newBest ? "#ffe45c" : "#aab0e0");
      text("Press R, Enter or Space to play again", W / 2, 292, 20, "#e8e9ff");
    }
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);
  const KEY_CODES = { ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", a: "KeyA", d: "KeyD", r: "KeyR", Enter: "Enter", " ": "Space" };

  // Letters follow the typed character (any layout); synthetic events may only set one of key or code.
  function keyId(event) {
    const key = event.key && event.key.length === 1 ? event.key.toLowerCase() : event.key;
    return KEY_CODES[key] || event.code;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const id = keyId(event);
    if (!GAME_KEYS.has(id)) return;
    event.preventDefault();
    held.add(id);
    if (event.repeat) return;
    const confirm = id === "Enter" || id === "NumpadEnter" || id === "Space";
    if (id === "KeyR" || (confirm && (state === "title" || state === "over"))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyId(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min(Math.max(now - last, 0) / 1000, 0.1);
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
