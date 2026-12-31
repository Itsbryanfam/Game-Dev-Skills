(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 60;
  const SHIP_Y = H - 46;
  const SHIP_HALF = 20;
  const SHIP_SPEED = 460;
  const POINTS_PER_SECOND = 10;
  // Every Nth rock drops on the ship, so sitting still is never safe.
  const AIMED_EVERY = 5;
  // Hit circles sit slightly inside the drawn ship so near misses feel fair.
  const SHIP_HITBOX = [
    { dx: 0, dy: -9, r: 7 },
    { dx: -9, dy: 6, r: 8 },
    { dx: 9, dy: 6, r: 8 },
  ];

  const ctx = document.getElementById("game").getContext("2d");

  const stars = Array.from({ length: 110 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
    size: Math.random() < 0.85 ? 1 : 2,
  }));

  let state = "title";
  let player = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let sparks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let spawned = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    log("points", { v: points });
  }

  function startRound() {
    state = "playing";
    player = { x: W / 2, y: SHIP_Y };
    rocks = [];
    sparks = [];
    elapsed = 0;
    spawnIn = 0.6;
    spawned = 0;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    for (let i = 0; i < 36; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 220;
      sparks.push({
        x: player.x,
        y: player.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.4 + Math.random() * 0.6,
      });
    }
    log("hit");
    log("game_over", { points });
  }

  const fallSpeed = () => Math.min(190 + elapsed * 7, 640);
  const spawnInterval = () => Math.max(0.75 / (1 + elapsed / 28), 0.17);

  function spawnRock() {
    spawned++;
    const r = 14 + Math.random() * 22;
    const aimed = spawned % AIMED_EVERY === 0;
    const x = aimed ? player.x : Math.random() * W;
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(Math.max(x, r), W - r),
      y: -r * 1.2,
      r,
      vy: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, () => 0.82 + Math.random() * 0.26),
    });
  }

  function collides(rock) {
    return SHIP_HITBOX.some((c) =>
      Math.hypot(rock.x - (player.x + c.dx), rock.y - (player.y + c.dy)) < rock.r * 0.9 + c.r);
  }

  function update(dt) {
    for (const s of stars) {
      s.y += s.speed * dt;
      if (s.y > H) {
        s.y -= H;
        s.x = Math.random() * W;
      }
    }
    for (const p of sparks) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    sparks = sparks.filter((p) => p.life > 0);

    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.min(Math.max(player.x, SHIP_HALF), W - SHIP_HALF);

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    if (rocks.some(collides)) {
      endRound();
      return;
    }
    // The epsilon keeps accumulated float error from delaying a point by a frame.
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND + 1e-6));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      ctx.beginPath();
      ctx.moveTo(-7, 13);
      ctx.lineTo(0, 22 + Math.random() * 9);
      ctx.lineTo(7, 13);
      ctx.fill();
    }
    ctx.fillStyle = "#4de3ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(0, -3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = "#8a7563";
    ctx.strokeStyle = "#d1b89d";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b5849";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6c7aa8";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);
    rocks.forEach(drawRock);
    if (state !== "over") drawShip();
    ctx.fillStyle = "#ffb454";
    for (const p of sparks) ctx.fillRect(p.x - 2, p.y - 2, 4, 4);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 165, 72, "#4de3ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 245, 22, "#c7d0ee");
      text("Move: ← →  or  A D      Restart: R", W / 2, 290, 20, "#8f9ac4");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffffff");
      return;
    }

    if (state === "playing") {
      text(`POINTS ${points}`, 18, 26, 22, "#ffffff", "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", W / 2, 165, 64, "#ff6b6b");
    text(`Points: ${points}`, W / 2, 255, 40, "#ffffff");
    text(`Best: ${best}`, W / 2, 305, 22, "#8f9ac4");
    text("Press R to play again", W / 2, 385, 28, "#4de3ff");
  }

  const KEY_CODES = {
    ArrowLeft: "ArrowLeft",
    ArrowRight: "ArrowRight",
    a: "KeyA",
    A: "KeyA",
    d: "KeyD",
    D: "KeyD",
    r: "KeyR",
    R: "KeyR",
    Enter: "Enter",
    " ": "Space",
  };
  const USED = new Set(Object.values(KEY_CODES));

  // The typed letter wins over the physical position, so A/D/R work on any Latin layout.
  const keyOf = (event) => KEY_CODES[event.key] || event.code;

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyOf(event);
    if (!USED.has(key)) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "KeyR") startRound();
    else if (state === "title" && (key === "Enter" || key === "Space")) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(keyOf(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(Math.max((now - last) / 1000, 0), 0.25);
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
