(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP = { halfWidth: 20, halfHeight: 22, speed: 430, y: H - 46 };
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let debris = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let overFor = 0;
  const held = new Set();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 40,
  }));

  window.getPlayer = () => ({ x: shipX, y: SHIP.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    debris = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    overFor = 0;
    best = Math.max(best, points);
    for (let i = 0; i < 28; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 220;
      debris.push({
        x: shipX,
        y: SHIP.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.5 + Math.random() * 0.6,
      });
    }
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 15 + Math.random() * 21;
    // Some rocks target the ship so that standing still is never safe.
    const target = Math.random() < 0.25 ? shipX : r + Math.random() * (W - 2 * r);
    const baseSpeed = Math.min(170 + elapsed * 6, 540);
    const sides = 9;
    rocks.push({
      x: Math.min(W - r, Math.max(r, target)),
      y: -r * 1.2,
      r,
      vy: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.86 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const tri = [
      [shipX, SHIP.y - SHIP.halfHeight],
      [shipX + SHIP.halfWidth, SHIP.y + SHIP.halfHeight],
      [shipX - SHIP.halfWidth, SHIP.y + SHIP.halfHeight],
    ];
    const radius = rock.r * 0.92;
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const a = tri[i];
      const b = tri[(i + 1) % 3];
      if (distanceToSegment(rock.x, rock.y, a, b) <= radius) return true;
      if ((b[0] - a[0]) * (rock.y - a[1]) - (b[1] - a[1]) * (rock.x - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }

    for (const bit of debris) {
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      bit.life -= dt;
    }
    debris = debris.filter((bit) => bit.life > 0);

    if (state === "over") overFor += dt;
    if (state !== "playing") return;

    elapsed += dt;
    shipX = Math.min(W - SHIP.halfWidth, Math.max(SHIP.halfWidth, shipX + direction() * SHIP.speed * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    if (rocks.some(hitsShip)) {
      endRound();
      return;
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function polygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip() {
    const { halfWidth: w, halfHeight: h, y } = SHIP;
    ctx.save();
    ctx.translate(shipX, y);
    if (state === "playing") {
      ctx.fillStyle = "#ffa63d";
      polygon([[-7, h - 4], [0, h + 10 + Math.random() * 8], [7, h - 4]]);
      ctx.fill();
    }
    ctx.fillStyle = "#5ee7ff";
    polygon([[0, -h], [w, h], [0, h - 9], [-w, h]]);
    ctx.fill();
    ctx.fillStyle = "#0b1b33";
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(message, y, size, color = "#eef2ff", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(message, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#7d86b8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    ctx.lineWidth = 2;
    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape);
      ctx.fillStyle = "#8a7466";
      ctx.strokeStyle = "#d3bca9";
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#6b594e";
      ctx.beginPath();
      ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (state !== "over") drawShip();

    ctx.fillStyle = "#ffa63d";
    for (const bit of debris) ctx.fillRect(bit.x - 2, bit.y - 2, 4, 4);

    if (state === "title") {
      text("ROCK DODGE", 160, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", 235, 22);
      text("Move: Left / Right arrows or A / D        Restart: R", 290, 20, "#aab3e0");
      text("Press Enter or Space to start", 370, 28, "#ffd166");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#eef2ff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 170, 64, "#ff6b6b");
      text(`Points: ${points}`, 255, 36);
      text(`Best: ${best}`, 302, 20, "#aab3e0");
      text("Press R, Enter or Space to play again", 380, 26, "#ffd166");
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H) || 1;
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }

  function keyName(event) {
    // Physical key codes keep A, D and R working on non-Latin keyboard layouts.
    const byCode = { KeyA: "a", KeyD: "d", KeyR: "r", Space: " " }[event.code];
    const key = event.key.toLowerCase();
    return /^[a-z]$/.test(key) ? key : byCode || key;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    const confirm = key === "enter" || key === " ";
    // The short delay stops a key mashed at the moment of impact from skipping the score.
    if (key === "r" || (confirm && (state === "title" || (state === "over" && overFor > 0.5)))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("resize", resize);

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min((now - last) / 1000, 0.1);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
