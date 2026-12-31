(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_HALF = 22;
  const SHIP_SPEED = 430;
  const POINTS_PER_SECOND = 10;
  const HIT_PAUSE = 1.6;
  // Outline relative to the ship's position; used for both drawing and collision.
  const HULL = [[0, -24], [9, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let hit = null;
  let hitTime = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    player.x = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    hit = null;
    hitTime = 0;
    telemetry("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(170 + elapsed * 6, 560) * (0.85 + Math.random() * 0.3);
    const sides = 11;
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.9 + Math.random() * 0.16);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  // Returns the point of the ship touching the rock, or null.
  function contact(rock) {
    const cx = rock.x - player.x;
    const cy = rock.y - player.y;
    const radius = rock.r * 0.95;
    let inside = false;
    let nearest = null;
    let nearestDist = Infinity;
    for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
      const [ax, ay] = HULL[j];
      const [bx, by] = HULL[i];
      if ((ay > cy) !== (by > cy) && cx < ax + ((cy - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / (dx * dx + dy * dy)));
      const px = ax + dx * t;
      const py = ay + dy * t;
      const dist = Math.hypot(cx - px, cy - py);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = { x: player.x + px, y: player.y + py };
      }
    }
    return inside || nearestDist <= radius ? nearest : null;
  }

  function update(dt) {
    clock += dt;
    if (state === "hit" || state === "over") {
      hitTime += dt;
      if (state === "hit" && hitTime >= HIT_PAUSE) state = "over";
      return;
    }

    for (const star of stars) star.y = (star.y + star.s * 22 * dt) % H;
    if (state !== "playing") return;

    const left = held.has("left");
    const right = held.has("right");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF, Math.min(W - SHIP_HALF, player.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.75 / (1 + elapsed / 22));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const point = contact(rock);
      if (point) {
        state = "hit";
        hit = { rock, x: point.x, y: point.y };
        hitTime = 0;
        best = Math.max(best, points);
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function path(pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip(x, y, struck) {
    ctx.save();
    ctx.translate(x, y);
    if (state === "playing") {
      const flame = 24 + Math.sin(clock * 40) * 4;
      ctx.fillStyle = "#ffb347";
      path([[-5, 12], [0, flame], [5, 12]]);
      ctx.fill();
    }
    path(HULL);
    ctx.fillStyle = struck && (state === "over" || Math.floor(hitTime * 8) % 2 === 0) ? "#ff4d5e" : "#6fe7ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#e9fcff";
    ctx.stroke();
    ctx.fillStyle = "#14365c";
    ctx.beginPath();
    ctx.ellipse(0, -5, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    path(rock.shape);
    ctx.fillStyle = struck ? "#c4553f" : "#8a7a6d";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffe066" : "#c9b8a8";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawImpact() {
    const grow = Math.min(1, hitTime / 0.25);
    // The burst sits outside the ring so it never hides the ship or the rock.
    const cx = (player.x + hit.rock.x) / 2;
    const cy = (player.y + hit.rock.y) / 2;
    const radius = hit.rock.r + 40 + (1 - grow) * 60;
    ctx.strokeStyle = "#ff4d5e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (radius + 6), cy + Math.sin(a) * (radius + 6));
      ctx.lineTo(cx + Math.cos(a) * (radius + 20), cy + Math.sin(a) * (radius + 20));
      ctx.stroke();
    }

    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, 4, 0, Math.PI * 2);
    ctx.fill();

    const labelX = Math.max(60, Math.min(W - 60, hit.x));
    text("HIT!", labelX, Math.min(hit.rock.y, player.y) - hit.rock.r - 62, 34, "#ffe066");
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8890b8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 165, 76, "#6fe7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 24, "#e6e9ff");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 298, 20, "#aab0d6");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffe066");
      drawShip(player.x, player.y, false);
      return;
    }

    ctx.save();
    if (state === "hit" && hitTime < 0.3) {
      const amp = 6 * (1 - hitTime / 0.3);
      ctx.translate(Math.sin(hitTime * 90) * amp, Math.cos(hitTime * 70) * amp);
    }
    for (const rock of rocks) {
      if (!hit || rock !== hit.rock) drawRock(rock, false);
    }
    if (hit) {
      ctx.fillStyle = "rgba(3,4,12,0.55)";
      ctx.fillRect(-10, -10, W + 20, H + 20);
      drawRock(hit.rock, true);
    }
    drawShip(player.x, player.y, Boolean(hit));
    if (hit) drawImpact();
    ctx.restore();

    text(`Points: ${points}`, 90, 28, 22, "#e6e9ff");

    if (state === "over") {
      // The panel stays in the upper part of the screen so the crash remains visible below it.
      ctx.fillStyle = "rgba(20,25,55,0.94)";
      ctx.fillRect(W / 2 - 220, 70, 440, 240);
      ctx.strokeStyle = "#6fe7ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 70, 440, 240);
      text("GAME OVER", W / 2, 118, 46, "#ff6b78");
      text(`Points: ${points}`, W / 2, 180, 34, "#ffffff");
      text(`Best this visit: ${best}`, W / 2, 222, 18, "#aab0d6");
      text("Press R to play again", W / 2, 272, 24, "#ffe066");
    }
  }

  function direction(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  // Each physical key is tracked separately so releasing A keeps a held Left arrow working.
  const down = new Map();
  function syncHeld() {
    held.clear();
    for (const dir of down.values()) held.add(dir);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = direction(event);
    const confirm = event.key === "Enter" || event.key === " ";
    if (dir || confirm) event.preventDefault();
    if (dir) {
      down.set(event.code || event.key.toLowerCase(), dir);
      syncHeld();
    }
    if (event.repeat) return;
    if (confirm && (state === "title" || state === "over")) startRound();
    else if (event.key.toLowerCase() === "r" && state !== "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    down.delete(event.code || event.key.toLowerCase());
    syncHeld();
  });

  window.addEventListener("blur", () => {
    down.clear();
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
