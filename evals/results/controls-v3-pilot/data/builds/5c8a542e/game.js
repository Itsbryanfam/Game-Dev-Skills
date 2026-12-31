(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = H - 40;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 20;
  // Seconds the frozen collision stays uncovered before the game-over panel.
  const MOMENT = 1.5;
  // Circles that approximate the drawn hull, relative to the ship's centre.
  const HULL = [
    { x: 0, y: -13, r: 4 },
    { x: 0, y: -3, r: 7 },
    { x: 0, y: 8, r: 10 },
    { x: -13, y: 12, r: 5 },
    { x: 13, y: 12, r: 5 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.2 ? 2 : 1,
    v: 8 + Math.random() * 22,
  }));

  const held = new Set();
  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let time = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let impact = null;
  let sinceHit = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    time = 0;
    spawnIn = 0.6;
    points = 0;
    impact = null;
    sinceHit = 0;
    log("start");
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks are aimed at the ship so that standing still is never safe.
    const x = Math.random() < 0.25
      ? Math.min(W - r, Math.max(r, shipX))
      : r + Math.random() * (W - 2 * r);
    const speed = Math.min(620, 170 + time * 6) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.82 + Math.random() * 0.22);
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    });
    rocks.push({ x, y: -r, r, speed, shape, angle: 0, spin: (Math.random() - 0.5) * 2.4 });
  }

  function collision(rock) {
    for (const c of HULL) {
      const cx = shipX + c.x;
      const cy = SHIP_Y + c.y;
      const dx = cx - rock.x;
      const dy = cy - rock.y;
      const dist = Math.hypot(dx, dy);
      if (dist < c.r + rock.r * 0.9) {
        const k = dist ? Math.max(0, dist - c.r) / dist : 0;
        return { x: rock.x + dx * k, y: rock.y + dy * k };
      }
    }
    return null;
  }

  function update(dt) {
    if (state === "over") {
      sinceHit += dt;
      return;
    }

    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) { s.y -= H; s.x = Math.random() * W; }
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, shipX));

    time += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 - time * 0.009);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const at = collision(rock);
      if (at) {
        impact = { ...at, rock };
        state = "over";
        best = Math.max(best, points);
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(time * 10 + 1e-6);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function drawShip(hit) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb03a";
      ctx.beginPath();
      ctx.moveTo(-6, 16);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(6, 16);
      ctx.fill();
    }
    ctx.fillStyle = hit ? "#ff3b4e" : "#59e0ff";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = hit ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(8, -2);
    ctx.lineTo(19, 16);
    ctx.lineTo(6, 13);
    ctx.lineTo(0, 17);
    ctx.lineTo(-6, 13);
    ctx.lineTo(-19, 16);
    ctx.lineTo(-8, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawRock(rock, hit) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    for (const p of rock.shape) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fillStyle = hit ? "#c4622d" : "#7d6b5d";
    ctx.strokeStyle = hit ? "#ffe45c" : "#b9a594";
    ctx.lineWidth = hit ? 4 : 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Burst and ring around the contact point, to make the spot easy to find.
  function drawImpact() {
    const grow = Math.min(1, sinceHit / 0.35);
    ctx.save();
    ctx.translate(impact.x, impact.y);

    ctx.strokeStyle = "#ffe45c";
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const inner = 22 + 12 * grow;
      const outer = inner + (i % 2 ? 9 : 18) * (0.4 + 0.6 * grow);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }

    ctx.strokeStyle = "#ff3b4e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 64 + 5 * Math.sin(sinceHit * 7), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function text(str, y, size, color = "#fff", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function render() {
    ctx.fillStyle = "#0a0f22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#56628f";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#59e0ff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#c5cde8");
      text("Move:  ← →  or  A D          Restart:  R", 300, 20, "#c5cde8");
      text("Press Enter or Space to start", 374, 28, "#ffe45c");
      drawShip(false);
      return;
    }

    if (state === "playing") {
      for (const rock of rocks) drawRock(rock, false);
      drawShip(false);
    } else {
      ctx.globalAlpha = 0.35;
      for (const rock of rocks) if (rock !== impact.rock) drawRock(rock, false);
      ctx.globalAlpha = 1;
      // The burst goes underneath so both shapes stay readable.
      drawImpact();
      drawRock(impact.rock, true);
      drawShip(true);
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(impact.x, impact.y, 4, 0, Math.PI * 2);
      ctx.fill();
      const flash = 0.45 * Math.max(0, 1 - sinceHit / 0.2);
      if (flash) {
        ctx.fillStyle = `rgba(255, 255, 255, ${flash})`;
        ctx.fillRect(0, 0, W, H);
      }
    }

    text(`Points: ${points}`, 28, 24, "#fff", 18, "left");

    // The panel sits high enough to leave the ship and the rock uncovered.
    if (state === "over" && sinceHit >= MOMENT) {
      ctx.fillStyle = "rgba(5, 7, 15, 0.9)";
      ctx.strokeStyle = "#59e0ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 80, 440, 250, 14);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", 130, 48, "#ff6b7a");
      text(`Points: ${points}`, 195, 36);
      text(`Best: ${best}`, 240, 20, "#c5cde8");
      text("Press R to play again", 293, 24, "#ffe45c");
    }
  }

  const GAME_KEYS = new Set([
    "ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space",
  ]);

  function codeOf(event) {
    if (event.code) return event.code;
    if (event.key === " ") return "Space";
    return event.key.length === 1 ? "Key" + event.key.toUpperCase() : event.key;
  }

  window.addEventListener("keydown", (event) => {
    const code = codeOf(event);
    // Leave browser shortcuts such as Ctrl+R alone.
    if (!GAME_KEYS.has(code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (code === "KeyR") startRound();
    else if (state === "title" && (code === "Enter" || code === "NumpadEnter" || code === "Space")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(codeOf(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that a stalled or hidden tab does not skip the round ahead.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
