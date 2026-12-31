(() => {
  "use strict";

  const W = 960, H = 540;
  const STEP = 1 / 60;
  const SHIP_Y = H - 46;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 24;
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen hit stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;
  // Circles approximating the drawn ship, as [dx, dy, radius].
  const HULL = [[0, -15, 5], [0, -4, 8], [0, 7, 10], [-15, 11, 6], [15, 11, 6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.2 ? 2 : 1,
    v: 8 + Math.random() * 30,
  }));

  const held = new Set();
  let state = "title";
  let player = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let spawned = 0;
  let hit = null;
  let hitTime = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    player = { x: W / 2, y: SHIP_Y };
    rocks = [];
    points = 0;
    elapsed = 0;
    spawnIn = 0.5;
    spawned = 0;
    hit = null;
    hitTime = 0;
    log("start");
  }

  function spawnRock() {
    const r = 15 + Math.random() * 19;
    spawned++;
    // Every third rock is aimed at the ship so that sitting still is never safe.
    const x = spawned % 3 === 0 ? player.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(170 + elapsed * 5, 520) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.86 + Math.random() * 0.2),
    });
  }

  function findContact(rock) {
    for (const [dx, dy, hr] of HULL) {
      const cx = player.x + dx, cy = player.y + dy;
      const d = Math.hypot(rock.x - cx, rock.y - cy);
      if (d < rock.r * 0.94 + hr) {
        const t = d ? hr / d : 0;
        return { x: cx + (rock.x - cx) * t, y: cy + (rock.y - cy) * t };
      }
    }
    return null;
  }

  function update(dt) {
    if (state === "hit" || state === "over") {
      hitTime += dt;
      if (state === "hit" && hitTime >= HIT_HOLD) state = "over";
      return;
    }

    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) { s.y = 0; s.x = Math.random() * W; }
    }
    if (state !== "playing") return;

    elapsed += dt;
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, player.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND + 1e-6);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    for (const rock of rocks) {
      const contact = findContact(rock);
      if (contact) {
        hit = { rock, ...contact };
        hitTime = 0;
        state = "hit";
        log("hit");
        log("game_over", { points });
        break;
      }
    }
  }

  function drawRock(rock, fill, stroke, lineWidth) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.15, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.3, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function polygon(points, fill) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawShip(damaged) {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      const flame = 8 + Math.random() * 8;
      polygon([[-6, 14], [0, 14 + flame], [6, 14]], "#ffb347");
    }
    polygon([[0, -22], [9, -2], [22, 14], [8, 11], [0, 16], [-8, 11], [-22, 14], [-9, -2]],
      damaged ? "#ff5a4f" : "#5fe3ff");
    polygon([[0, -12], [5, 2], [0, 6], [-5, 2]], damaged ? "#fff0ee" : "#0b2545");
    if (damaged) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawImpact() {
    const burst = Math.min(1, hitTime / 0.25);
    ctx.save();
    ctx.translate(hit.x, hit.y);
    ctx.strokeStyle = "#ffe66d";
    ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const inner = 6 + burst * 10;
      const outer = inner + 8 + (i % 2) * 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const pulse = state === "hit" ? 6 * Math.abs(Math.sin(hitTime * 7)) : 0;
    ctx.strokeStyle = "#ff5a4f";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc((player.x + hit.rock.x) / 2, (player.y + hit.rock.y) / 2,
      hit.rock.r + 30 + pulse + (1 - burst) * 60, 0, Math.PI * 2);
    ctx.stroke();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    const impact = state === "hit" || state === "over";
    if (impact && hitTime < 0.35) {
      const shake = 9 * (1 - hitTime / 0.35);
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = "#8b93c4";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#5fe3ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 225, 22, "#dfe4ff");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 275, 20, "#9aa3d9");
      text("Press Enter or Space to start", W / 2, 355, 28, "#ffe66d");
      drawShip(false);
      return;
    }

    for (const rock of rocks) {
      if (hit && rock === hit.rock) continue;
      ctx.globalAlpha = impact ? 0.3 : 1;
      drawRock(rock, "#8a7565", "#c2ab97", 2);
    }
    ctx.globalAlpha = 1;

    if (impact) {
      drawRock(hit.rock, "#b5654a", "#ffe66d", 4);
      drawShip(true);
      drawImpact();
    } else {
      drawShip(false);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    text(`Points: ${points}`, 20, 28, 24, "#fff", "left");

    if (state === "over") {
      // The panel stays in the upper half so the ship and rock remain visible below it.
      ctx.globalAlpha = Math.min(1, (hitTime - HIT_HOLD) / 0.25);
      ctx.fillStyle = "rgba(16, 20, 48, 0.94)";
      ctx.fillRect(W / 2 - 220, 80, 440, 250);
      ctx.strokeStyle = "#5fe3ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 80, 440, 250);
      text("GAME OVER", W / 2, 130, 48, "#ff5a4f");
      text(`Points: ${points}`, W / 2, 205, 36, "#fff");
      text("Press R, Enter or Space to play again", W / 2, 295, 20, "#ffe66d");
      ctx.globalAlpha = 1;
    }
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);

  window.addEventListener("keydown", (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || !GAME_KEYS.has(ev.code)) return;
    ev.preventDefault();
    held.add(ev.code);
    if (ev.repeat) return;
    const confirm = ev.code === "Enter" || ev.code === "NumpadEnter" || ev.code === "Space";
    if (ev.code === "KeyR" || (confirm && (state === "title" || state === "over"))) startRound();
  });
  window.addEventListener("keyup", (ev) => held.delete(ev.code));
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
