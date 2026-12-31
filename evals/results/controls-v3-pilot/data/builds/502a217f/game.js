(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 60;
  const STEPS_PER_POINT = 6;

  const SHIP_SPEED = 420;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = HEIGHT - 44;
  // Slightly inside the drawn hull, so that near misses count as misses.
  const SHIP_HITBOX = [
    { dx: 0, dy: -12, r: 7 },
    { dx: 0, dy: 3, r: 11 },
    { dx: -13, dy: 10, r: 6 },
    { dx: 13, dy: 10, r: 6 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = WIDTH * pixelRatio;
  canvas.height = HEIGHT * pixelRatio;
  ctx.scale(pixelRatio, pixelRatio);

  const stars = Array.from({ length: 90 }, (_, i) => ({
    x: (i * 397) % WIDTH,
    y: (i * i * 73 + i * 29) % HEIGHT,
    size: 1 + (i % 3) * 0.6,
    speed: 12 + (i % 3) * 16,
  }));

  const player = { x: WIDTH / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let steps = 0;
  let points = 0;
  let spawnTimer = 0;
  let accumulator = 0;
  let lastFrame = null;
  let clock = 0;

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
    accumulator = 0;
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function random(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnRock(elapsed) {
    const r = random(14, 34);
    const sides = 9;
    rocks.push({
      x: random(r, WIDTH - r),
      y: -r,
      r,
      speed: Math.min(170 + elapsed * 6, 620) * random(0.85, 1.15),
      angle: random(0, Math.PI * 2),
      spin: random(-1.8, 1.8),
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * random(0.82, 1.1);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some((part) => {
      const dx = rock.x - (player.x + part.dx);
      const dy = rock.y - (player.y + part.dy);
      const reach = part.r + rock.r * 0.9;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update() {
    const elapsed = steps * STEP;

    player.x = Math.max(
      SHIP_HALF_WIDTH,
      Math.min(WIDTH - SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * STEP)
    );

    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(elapsed);
      spawnTimer += Math.max(0.16, 0.75 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }

    steps += 1;
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function polygon(vertices, fill) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      const flame = 26 + Math.sin(clock * 40) * 4;
      polygon([[-7, 13], [0, flame], [7, 13]], "#ffb020");
    }
    polygon([[0, -24], [SHIP_HALF_WIDTH, 18], [0, 10], [-SHIP_HALF_WIDTH, 18]], "#4fd8ff");
    polygon([[0, -12], [6, 4], [-6, 4]], "#0b2a44");
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(rock.shape, "#9a8576");
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d8c3b0";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "#6f5d52";
    ctx.fill();
    ctx.restore();
  }

  function text(value, y, size, color, x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#8d97c4";
    for (const star of stars) {
      ctx.fillRect(star.x, (star.y + clock * star.speed) % HEIGHT, star.size, star.size);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Dodge the falling rocks for as long as you can", 250, 22, "#b9c2ee");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 300, 20, "#b9c2ee");
      text("Press Enter or Space to start", 370, 28, "#ffd45e");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#ffffff", 18, "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 18, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 190, 64, "#ff7a6b");
      text(`Points: ${points}`, 274, 36, "#ffffff");
      text("Press R to play again", 354, 28, "#ffd45e");
    }
  }

  function frame(now) {
    // Capped so that a stalled or hidden tab does not jump the round ahead.
    const delta = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    clock += delta;

    if (state === "playing") {
      accumulator += delta;
      while (accumulator >= STEP && state === "playing") {
        accumulator -= STEP;
        update();
      }
    }

    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();

    if (["arrowleft", "arrowright", "a", "d"].includes(key)) {
      held.add(key);
      event.preventDefault();
    } else if (key === "enter" || key === " ") {
      event.preventDefault();
      if (state === "title" && !event.repeat) startRound();
    } else if (key === "r" && !event.repeat) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
