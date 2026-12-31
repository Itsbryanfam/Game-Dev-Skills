(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const STEPS_PER_POINT = 6;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = HEIGHT - 42;
  // Circles approximating the drawn hull, as [dx, dy, radius].
  const SHIP_HITBOX = [[0, -13, 4], [0, 0, 9], [-12, 10, 6], [12, 10, 6]];
  const AIMED_ROCK_CHANCE = 0.25;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 40,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnTimer = 0;
  let best = 0;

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
    rocks = [];
    steps = 0;
    spawnTimer = 0.6;
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock(elapsed) {
    const r = 15 + Math.random() * 21;
    const aimed = Math.random() < AIMED_ROCK_CHANCE;
    const x = aimed ? player.x : r + Math.random() * (WIDTH - 2 * r);
    const baseSpeed = Math.min(190 + elapsed * 6, 620);
    const sides = 9;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.82 + Math.random() * 0.18);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function hitsShip(rock) {
    return SHIP_HITBOX.some(([dx, dy, radius]) =>
      Math.hypot(rock.x - player.x - dx, rock.y - player.y - dy) < rock.r * 0.9 + radius);
  }

  function update() {
    for (const star of stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (right - left) * SHIP_SPEED * STEP;
    player.x = Math.min(WIDTH - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    steps += 1;
    const elapsed = steps * STEP;

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(elapsed);
      spawnTimer += Math.max(0.2, 0.75 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < HEIGHT);

    setPoints(Math.floor(steps / STEPS_PER_POINT));

    if (rocks.some(hitsShip)) endRound();
  }

  function drawPolygon(vertices, fill, stroke) {
    ctx.beginPath();
    for (const [x, y] of vertices) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      const flame = 24 + Math.random() * 7;
      drawPolygon([[-6, 12], [0, flame], [6, 12]], "#ffb347");
    }
    drawPolygon([[0, -18], [8, 2], [20, 16], [0, 11], [-20, 16], [-8, 2]],
      state === "over" ? "#ff5d5d" : "#5ce1e6", "#e8fdff");
    ctx.fillStyle = "#0b2e4a";
    ctx.beginPath();
    ctx.arc(0, -1, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawText(text, y, size, color = "#ffffff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawDim() {
    ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c7398";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      drawPolygon(rock.shape, "#8a7560", "#c9b49a");
      ctx.restore();
    }
    drawShip();

    if (state === "playing") {
      drawText(`Points ${points}`, 28, 24, "#ffffff", 20, "left");
    } else if (state === "title") {
      drawText("ROCK DODGE", 170, 72, "#5ce1e6");
      drawText("Dodge the falling rocks. Survive to score.", 250, 22, "#c5cbe8");
      drawText("Move with \u2190 \u2192 or A / D", 290, 22, "#c5cbe8");
      drawText("Press Enter or Space to start", 370, 28);
    } else {
      drawDim();
      drawText("GAME OVER", 170, 64, "#ff7a7a");
      drawText(`Points: ${points}`, 260, 40);
      drawText(`Best this session: ${best}`, 310, 20, "#c5cbe8");
      drawText("Press R, Enter or Space to play again", 385, 26);
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    const isStartKey = code === "Enter" || code === "NumpadEnter" || code === "Space";
    if (isStartKey || code === "ArrowLeft" || code === "ArrowRight") event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (code === "KeyR" || (isStartKey && state !== "playing")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a backgrounded tab does not fast-forward the round on return.
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
    while (pending >= STEP) {
      update();
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
