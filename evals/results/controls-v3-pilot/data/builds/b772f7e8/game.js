(() => {
  "use strict";

  const W = 960, H = 540;
  const SHIP_Y = 494, SHIP_HALF = 20, SHIP_SPEED = 430;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  // Time the frozen crash stays uncovered before the game-over panel appears.
  const MOMENT = 1.6;
  // Hit circles [dx, dy, r] that follow the drawn hull.
  const HULL = [[0, -16, 4], [0, -6, 7], [0, 5, 10], [-13, 11, 6], [13, 11, 6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  let state = "title"; // title | playing | hit | over
  let shipX = W / 2;
  let rocks = [];
  let elapsed, points, spawnIn, spawnCount, hitTime, impact;
  let clock = 0;
  const held = new Set();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.6 + 0.4, v: Math.random() * 30 + 8,
  }));

  const log = (e, fields) => console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  const rand = (a, b) => a + Math.random() * (b - a);

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    spawnCount = 0;
    impact = null;
    log("start");
  }

  function spawnRock() {
    const r = rand(16, 34);
    spawnCount++;
    // Every third rock aims near the ship so that no spot is safe to sit in.
    const aimed = spawnCount % 3 === 0;
    const x = Math.min(W - r, Math.max(r, aimed ? shipX + rand(-30, 30) : rand(r, W - r)));
    const speed = Math.min(520, 170 + elapsed * 5) * rand(0.85, 1.15);
    const shape = Array.from({ length: 11 }, () => rand(0.84, 1.08));
    rocks.push({ x, y: -r - 4, r, speed, shape, angle: rand(0, 6.28), spin: rand(-1.8, 1.8) });
  }

  function findHit(rock) {
    for (const [dx, dy, hr] of HULL) {
      const cx = shipX + dx, cy = SHIP_Y + dy;
      const ddx = cx - rock.x, ddy = cy - rock.y;
      const d = Math.hypot(ddx, ddy);
      if (d < hr + rock.r * 0.92) {
        const t = d ? Math.min(1, rock.r * 0.92 / d) : 0;
        return { x: rock.x + ddx * t, y: rock.y + ddy * t, rock };
      }
    }
    return null;
  }

  function crash(found) {
    state = "hit";
    hitTime = 0;
    impact = found;
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    clock += dt;
    if (state === "hit") {
      hitTime += dt;
      if (hitTime >= MOMENT) state = "over";
      return;
    }
    if (state === "over") {
      hitTime += dt;
      return;
    }
    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) { s.y = 0; s.x = Math.random() * W; }
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.01);
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const found = findHit(rock);
      if (found) { crash(found); return; }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = struck ? "#d9482f" : "#8b7f78";
    ctx.strokeStyle = struck ? "#ffe066" : "#c9bcb1";
    ctx.lineWidth = struck ? 4 : 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, 7);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(x, y, struck) {
    ctx.save();
    ctx.translate(x, y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 24 + Math.sin(clock * 40) * 4);
      ctx.lineTo(6, 13);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(9, -2);
    ctx.lineTo(20, 16);
    ctx.lineTo(5, 12);
    ctx.lineTo(-5, 12);
    ctx.lineTo(-20, 16);
    ctx.lineTo(-9, -2);
    ctx.closePath();
    ctx.fillStyle = struck ? "#fff" : "#4fd8ff";
    ctx.strokeStyle = struck ? "#ff3b30" : "#d8f7ff";
    ctx.lineWidth = struck ? 4 : 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#10233f";
    ctx.beginPath();
    ctx.ellipse(0, -2, 4, 7, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  // Drawn behind the ship and rock so it frames them without hiding the contact.
  function drawBurst() {
    const { x, y } = impact;
    const grow = Math.min(1, hitTime / 0.35);
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const outer = 30 + grow * (i % 2 ? 14 : 24);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMarker() {
    const { x, y } = impact;
    const ringR = 58 + Math.sin(hitTime * 7) * 3;
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#ff3b30";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#ff3b30";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.stroke();
    text("HIT!", Math.min(W - 50, Math.max(50, x)), y - ringR - 22, 34, "#ffe066");
  }

  function text(str, x, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6c78a8";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#4fd8ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 24, "#d8def5");
      text("Move: ← → or A / D      Restart: R", W / 2, 278, 22, "#9aa5cf");
      text("Press Enter or Space to start", W / 2, 360, 28, "#ffe066");
      drawShip(shipX, SHIP_Y, false);
      return;
    }

    const crashed = state !== "playing";
    if (crashed && hitTime < 0.3) {
      const k = 9 * (1 - hitTime / 0.3);
      ctx.translate(rand(-k, k), rand(-k, k));
    }

    ctx.globalAlpha = crashed ? 0.3 : 1;
    for (const rock of rocks) if (!impact || rock !== impact.rock) drawRock(rock, false);
    ctx.globalAlpha = 1;

    if (impact) {
      drawBurst();
      drawRock(impact.rock, true);
      drawShip(shipX, SHIP_Y, true);
      drawMarker();
    } else {
      drawShip(shipX, SHIP_Y, false);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#fff";
    ctx.fillText(`Points: ${points}`, 18, 16);

    if (state === "over") {
      // Kept to the upper part of the screen so the crash below stays visible.
      ctx.fillStyle = "rgba(16,20,44,0.94)";
      ctx.strokeStyle = "#4fd8ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 70, 440, 240, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 122, 48, "#ff6b5e");
      text(`Points: ${points}`, W / 2, 188, 36, "#fff");
      text("Press R, Enter or Space to play again", W / 2, 262, 20, "#ffe066");
    }
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !GAME_KEYS.has(e.code)) return;
    e.preventDefault();
    held.add(e.code);
    if (e.repeat) return;
    if (e.code === "KeyR") startRound();
    // Enter and Space wait for the panel, so a late press cannot skip the crash.
    else if (["Enter", "NumpadEnter", "Space"].includes(e.code) && (state === "title" || state === "over")) startRound();
  });
  window.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now(), pending = 0;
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
