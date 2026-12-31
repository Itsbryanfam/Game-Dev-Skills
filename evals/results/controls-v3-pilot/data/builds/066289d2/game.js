(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_Y = H - 48;
  const SHIP_HALF_W = 20;
  const SHIP_SPEED = 430;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  const player = { x: W / 2, y: SHIP_Y };
  const held = { left: new Set(), right: new Set() };
  let mode = "title";
  let rocks = [];
  let steps = 0;
  let points = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    mode = "playing";
    player.x = W / 2;
    rocks = [];
    steps = 0;
    points = 0;
    spawnIn = 0.6;
    log("start");
  }

  function spawnRock(time) {
    const r = 14 + Math.random() * 22;
    // Some rocks aim at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : Math.random() * W;
    const baseSpeed = 170 + time * 6;
    const corners = 11;
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r * 1.2,
      r,
      vy: Math.min(620, baseSpeed) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.28);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const hull = [
      [player.x, player.y - 24],
      [player.x + SHIP_HALF_W, player.y + 16],
      [player.x - SHIP_HALF_W, player.y + 16],
    ];
    const reach = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = hull[i];
      const [bx, by] = hull[(i + 1) % 3];
      if (distToSegment(rock.x, rock.y, ax, ay, bx, by) < reach) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    for (const s of stars) {
      s.y = (s.y + s.speed * dt) % H;
    }
    if (mode !== "playing") return;

    const dir = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    player.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, player.x + dir * SHIP_SPEED * dt));

    steps++;
    const time = steps * STEP;

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(time);
      spawnIn += Math.max(0.16, 0.75 / (1 + time / 28));
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    const total = Math.floor(steps / STEPS_PER_POINT);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    if (rocks.some(hitsShip)) {
      log("hit");
      mode = "over";
      log("game_over", { points });
    }
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function polygon(verts, fill, stroke) {
    ctx.beginPath();
    verts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (mode === "playing") {
      polygon([[-7, 14], [0, 24 + Math.random() * 10], [7, 14]], "#ffb23e");
    }
    const hit = mode === "over";
    polygon(
      [[0, -24], [SHIP_HALF_W, 16], [0, 8], [-SHIP_HALF_W, 16]],
      hit ? "#ff5a5a" : "#4fd8ff",
      hit ? "#ffd0d0" : "#d8f6ff",
    );
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0a0c1c";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6b74a8";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#7d6a5c", "#c3ab97");
      ctx.restore();
    }

    drawShip();

    if (mode === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22, "#aab4e8");
      text("Move: \u2190 \u2192 or A D     Restart: R", W / 2, 292, 20, "#aab4e8");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffd166");
    } else if (mode === "playing") {
      text(`POINTS ${points}`, 20, 28, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.65)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 180, 64, "#ff6b6b");
      text(`Points: ${points}`, W / 2, 270, 40, "#ffffff");
      text("Press R to play again", W / 2, 360, 28, "#ffd166");
    }
  }

  function direction(e) {
    if (e.code === "ArrowLeft" || e.key === "ArrowLeft" || e.code === "KeyA" || e.key === "a" || e.key === "A") return "left";
    if (e.code === "ArrowRight" || e.key === "ArrowRight" || e.code === "KeyD" || e.key === "d" || e.key === "D") return "right";
    return null;
  }

  // Shift or Caps Lock can change e.key between press and release.
  const keyId = (e) => e.code || e.key.toLowerCase();

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = direction(e);
    const confirm = e.key === "Enter" || e.key === " " || e.code === "Space";
    if (dir || confirm) e.preventDefault();

    if (dir) held[dir].add(keyId(e));
    if (e.repeat) return;
    if (e.key === "r" || e.key === "R" || e.code === "KeyR") startRound();
    else if (confirm && mode === "title") startRound();
  });

  window.addEventListener("keyup", (e) => {
    held.left.delete(keyId(e));
    held.right.delete(keyId(e));
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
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
