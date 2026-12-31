(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 420;
  const SHIP_HALF = 22;
  const POINTS_PER_SECOND = 10;
  // How long the frozen crash scene stays uncovered before the game-over panel.
  const MOMENT_SECONDS = 1.6;

  const ctx = document.getElementById("game").getContext("2d");
  const ship = { x: W / 2, y: H - 46 };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));
  const held = new Set();

  let state = "title";
  let rocks = [];
  let culprit = null;
  let contact = null;
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let momentTime = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    rocks = [];
    culprit = null;
    contact = null;
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    momentTime = 0;
    log("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 18;
    // Some rocks aim at the ship so that standing still is never safe.
    const aimed = Math.random() < 0.22;
    const x = aimed ? ship.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(620, 180 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const d = r * (0.86 + Math.random() * 0.22);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      speed,
      shape,
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function hull() {
    return [
      [ship.x, ship.y - 24],
      [ship.x + SHIP_HALF, ship.y + 16],
      [ship.x - SHIP_HALF, ship.y + 16],
    ];
  }

  // Returns the point of the ship touching the rock, or null if they are apart.
  function touching(rock) {
    const pts = hull();
    let inside = true;
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      const dx = bx - ax;
      const dy = by - ay;
      if (dx * (rock.y - ay) - dy * (rock.x - ax) < 0) inside = false;
      const t = Math.max(0, Math.min(1, ((rock.x - ax) * dx + (rock.y - ay) * dy) / (dx * dx + dy * dy)));
      const px = ax + dx * t;
      const py = ay + dy * t;
      const d = Math.hypot(rock.x - px, rock.y - py);
      if (d < bestDist) {
        bestDist = d;
        best = { x: px, y: py };
      }
    }
    return inside || bestDist <= rock.r * 0.92 ? best : null;
  }

  function update(dt) {
    clock += dt;
    if (state === "moment") {
      momentTime += dt;
      if (momentTime >= MOMENT_SECONDS) state = "over";
      return;
    }
    if (state === "over") return;

    for (const s of stars) {
      s.y += s.s * 18 * dt;
      if (s.y > H) s.y -= H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, ship.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.011);
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const at = touching(rock);
      if (at) {
        culprit = rock;
        contact = at;
        state = "moment";
        momentTime = 0;
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function drawShip(crashed) {
    const { x, y } = ship;
    ctx.save();
    ctx.translate(x, y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb03a";
      ctx.beginPath();
      ctx.moveTo(-8, 14);
      ctx.lineTo(0, 26 + Math.sin(clock * 40) * 4);
      ctx.lineTo(8, 14);
      ctx.fill();
    }
    ctx.fillStyle = crashed ? "#ff4d5e" : "#5ee7ff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(SHIP_HALF, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock, hit) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = hit ? "#ffb02e" : "#8b7d74";
    ctx.strokeStyle = hit ? "#ffffff" : "#c9bcb0";
    ctx.lineWidth = hit ? 4 : 2;
    ctx.beginPath();
    rock.shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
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

  function drawCrash() {
    // Dim everything else so the ship and the rock that hit it stand out.
    ctx.fillStyle = "rgba(5,6,15,0.55)";
    ctx.fillRect(0, 0, W, H);
    drawShip(true);
    drawRock(culprit, true);

    const pulse = Math.min(1, momentTime / 0.45);
    const cx = (ship.x + culprit.x) / 2;
    const cy = (ship.y + culprit.y) / 2;
    ctx.strokeStyle = "#ff4d5e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, culprit.r + 38 + (1 - pulse) * 60, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#fff6a8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const len = i % 2 ? 14 : 24;
      ctx.moveTo(contact.x + Math.cos(a) * 5, contact.y + Math.sin(a) * 5);
      ctx.lineTo(contact.x + Math.cos(a) * len, contact.y + Math.sin(a) * len);
    }
    ctx.stroke();

    const labelX = Math.max(50, Math.min(W - 50, cx));
    text("HIT!", labelX, cy - culprit.r - 62, 32, "#ff4d5e");
  }

  function draw() {
    ctx.save();
    ctx.fillStyle = "#0a0c1c";
    ctx.fillRect(0, 0, W, H);
    if (state === "moment" && momentTime < 0.3) {
      const k = (1 - momentTime / 0.3) * 7;
      ctx.translate(Math.sin(momentTime * 110) * k, Math.cos(momentTime * 90) * k);
    }
    ctx.fillStyle = "#7f8bb8";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 225, 24, "#d7dcf5");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 280, 22, "#9aa3cc");
      text("Press Enter or Space to start", W / 2, 360, 28, "#ffd166");
      drawShip(false);
    } else {
      for (const rock of rocks) if (rock !== culprit) drawRock(rock, false);
      if (culprit) drawCrash();
      else drawShip(false);
      text(`Points: ${points}`, 20, 30, 26, "#ffffff", "left");
    }

    if (state === "over") {
      // The panel stays in the upper half so the crash below remains visible.
      ctx.fillStyle = "rgba(16,20,44,0.94)";
      ctx.strokeStyle = "#5ee7ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 70, 440, 210, 14);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 118, 48, "#ff4d5e");
      text(`Points: ${points}`, W / 2, 180, 32, "#ffffff");
      text("Press R to play again", W / 2, 240, 24, "#ffd166");
    }
    ctx.restore();
  }

  function keyName(event) {
    if (event.code) return event.code;
    const k = event.key;
    if (k === " ") return "Space";
    return k && k.length === 1 ? "Key" + k.toUpperCase() : k;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["ArrowLeft", "ArrowRight", "Space"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "KeyR") startRound();
    else if (state === "title" && (key === "Enter" || key === "NumpadEnter" || key === "Space")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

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
