(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;

  // Smaller than the drawn ship so that near misses feel fair.
  const SHIP_HITBOX = [
    { dx: 0, dy: -9, r: 7 },
    { dx: -10, dy: 6, r: 9 },
    { dx: 10, dy: 6, r: 9 },
  ];

  const ctx = document.getElementById("game").getContext("2d");
  const player = { x: W / 2, y: H - 44 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 48,
  }));

  let state = "title";
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let rocks = [];
  let debris = [];

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    elapsed = 0;
    spawnIn = 0.6;
    rocks = [];
    debris = [];
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    for (let i = 0; i < 36; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 220;
      debris.push({
        x: player.x,
        y: player.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.5 + Math.random() * 0.7,
      });
    }
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks target the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x : Math.random() * W;
    const baseSpeed = Math.min(170 + elapsed * 6, 560);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.28),
    });
  }

  function collides(rock) {
    return SHIP_HITBOX.some((part) => {
      const dx = rock.x - (player.x + part.dx);
      const dy = rock.y - (player.y + part.dy);
      const reach = rock.r * 0.9 + part.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function update(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    for (const piece of debris) {
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.life -= dt;
    }
    debris = debris.filter((piece) => piece.life > 0);

    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, player.x));

    elapsed += dt;

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.75 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(collides)) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb13b";
      ctx.beginPath();
      ctx.moveTo(-7, 13);
      ctx.lineTo(0, 22 + Math.random() * 9);
      ctx.lineTo(7, 13);
      ctx.fill();
    }
    ctx.fillStyle = "#5ee7ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_WIDTH, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0b2b3a";
    ctx.beginPath();
    ctx.arc(0, -3, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7768";
    ctx.strokeStyle = "#d8c3ac";
    ctx.lineWidth = 2;
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6b594d";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1c";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6f7aa8";
    for (const star of stars) {
      const size = star.speed > 40 ? 2 : 1;
      ctx.fillRect(star.x, star.y, size, size);
    }

    rocks.forEach(drawRock);
    if (state !== "over") drawShip();

    ctx.fillStyle = "#ffb13b";
    for (const piece of debris) {
      ctx.fillRect(piece.x - 2, piece.y - 2, 4, 4);
    }

    if (state === "title") {
      text("ROCK DODGE", 170, 76, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#b7c0e6");
      text("Move: \u2190 \u2192 or A / D     Restart: R", 290, 20, "#8c96c0");
      text("Press Enter or Space to start", 370, 26, "#5ee7ff");
      return;
    }

    if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");
      return;
    }

    ctx.fillStyle = "rgba(5, 6, 13, 0.72)";
    ctx.fillRect(0, 0, W, H);
    text("GAME OVER", 180, 68, "#ff6b6b");
    text(`Points: ${points}`, 265, 36, "#ffffff");
    text(`Best: ${best}`, 310, 20, "#8c96c0");
    text("Press R to play again", 385, 26, "#5ee7ff");
  }

  function keyName(event) {
    if (event.key === " " || event.code === "Space") return "space";
    return (event.key || "").toLowerCase();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", "space", "enter"].includes(key)) {
      event.preventDefault();
    }
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === "space"))) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // The cap stops a backgrounded tab from fast-forwarding into a collision.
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
