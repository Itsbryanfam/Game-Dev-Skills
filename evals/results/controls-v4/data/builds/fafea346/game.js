(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds of survival until rocks reach top speed and spawn rate.
  const RAMP_SECONDS = 90;
  // Share of rocks dropped above the ship, so that sitting still is never safe.
  const AIMED_SHARE = 0.25;

  // Circles approximating the hull, relative to the ship's centre.
  const HULL = [
    { x: 0, y: -12, r: 6 },
    { x: 0, y: 2, r: 10 },
    { x: -13, y: 10, r: 7 },
    { x: 13, y: 10, r: 7 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: WIDTH / 2, y: HEIGHT - 40 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title";
  let rocks = [];
  let sparks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;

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
    player.x = WIDTH / 2;
    rocks = [];
    sparks = [];
    elapsed = 0;
    spawnIn = 0.6;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    for (let i = 0; i < 40; i++) {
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

  function spawnRock(difficulty) {
    const r = 14 + Math.random() * 22;
    const aimed = Math.random() < AIMED_SHARE;
    const x = aimed
      ? player.x + (Math.random() - 0.5) * 60
      : r + Math.random() * (WIDTH - 2 * r);
    const corners = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed: (180 + 340 * difficulty) * (0.85 + Math.random() * 0.3),
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.24);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function collides(rock) {
    return HULL.some((part) => {
      const dx = rock.x - (player.x + part.x);
      const dy = rock.y - (player.y + part.y);
      const reach = rock.r * 0.9 + part.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    for (const spark of sparks) {
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.life -= dt;
    }
    sparks = sparks.filter((spark) => spark.life > 0);

    if (state !== "playing") return;

    elapsed += dt;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    player.x += (right - left) * SHIP_SPEED * dt;
    player.x = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    const difficulty = Math.min(1, elapsed / RAMP_SECONDS);
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(difficulty);
      spawnIn += 0.7 - 0.5 * difficulty;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    if (rocks.some(collides)) {
      endRound();
      return;
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function polygon(vertices, fill) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      const flame = 24 + Math.random() * 8;
      polygon([[-6, 12], [0, flame], [6, 12]], "#ffb347");
    }
    polygon([[0, -22], [9, -2], [22, 14], [7, 11], [-7, 11], [-22, 14], [-9, -2]], "#6fe3ff");
    polygon([[0, -10], [5, 3], [-5, 3]], "#0b3a63");
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape, "#8d7b6c");
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b8a6";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-rock.r * 0.25, -rock.r * 0.15, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#6a5a4e";
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#56608a";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) drawRock(rock);
    if (state !== "over") drawShip();
    ctx.fillStyle = "#ffb347";
    for (const spark of sparks) ctx.fillRect(spark.x - 2, spark.y - 2, 4, 4);

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 170, 72, "#6fe3ff");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 248, 22, "#d7def5");
      text("Move: \u2190 \u2192 or A / D      Restart: R", WIDTH / 2, 290, 20, "#9aa5cc");
      text("Press Enter or Space to start", WIDTH / 2, 370, 26, "#ffd166");
    } else if (state === "playing") {
      text(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 185, 64, "#ff6b6b");
      text(`Points: ${points}`, WIDTH / 2, 275, 36, "#ffffff");
      text("Press R to play again", WIDTH / 2, 360, 26, "#ffd166");
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${WIDTH * scale}px`;
    canvas.style.height = `${HEIGHT * scale}px`;
    canvas.width = Math.round(WIDTH * scale * ratio);
    canvas.height = Math.round(HEIGHT * scale * ratio);
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r") startRound();
    else if (state === "title" && (key === "enter" || key === " ")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());
  window.addEventListener("resize", resize);

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that a stalled or backgrounded tab does not jump ahead.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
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
