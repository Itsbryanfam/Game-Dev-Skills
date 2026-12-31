(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;
  const MAX_SPEED = 560;

  const SHIP_Y = HEIGHT - 44;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_HIT_RADIUS = 14;
  const POINTS_PER_SECOND = 10;

  const KEYS = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    Enter: "go", NumpadEnter: "go", Space: "go",
    KeyR: "restart",
  };

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  let state = "title";
  let ship = { x: WIDTH / 2, vx: 0 };
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;
  const held = new Set();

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
    ship = { x: WIDTH / 2, vx: 0 };
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    spawned = 0;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    ship.vx = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  // Difficulty approaches its ceiling gradually: about 63% of the way after 40 s.
  function difficulty() {
    return 1 - Math.exp(-elapsed / 40);
  }

  function spawnRock() {
    const d = difficulty();
    const radius = 14 + Math.random() * 18;
    // Spawning past the walls keeps the corners as exposed as the middle; every
    // fourth rock targets the ship so that sitting still is never safe.
    const overhang = radius * 0.9 + SHIP_HIT_RADIUS - SHIP_HALF_WIDTH;
    spawned += 1;
    rocks.push({
      x: spawned % 4 === 0 ? ship.x : -overhang + Math.random() * (WIDTH + overhang * 2),
      y: -radius,
      radius,
      speed: (170 + 210 * d) * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.26),
    });
    spawnIn += (1.0 - 0.62 * d) * (0.8 + Math.random() * 0.4);
  }

  function moveShip(dt) {
    const direction =
      (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) -
      (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
    const target = direction * MAX_SPEED;
    const speedingUp = direction !== 0 && ship.vx * direction >= 0;
    const change = (MAX_SPEED / (speedingUp ? ACCEL_TIME : DECEL_TIME)) * dt;

    ship.vx += Math.max(-change, Math.min(change, target - ship.vx));
    ship.x += ship.vx * dt;

    const clamped = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));
    if (clamped !== ship.x) {
      ship.x = clamped;
      ship.vx = 0;
    }
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    elapsed += dt;
    moveShip(dt);

    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius < HEIGHT);

    const struck = rocks.some(
      (rock) => Math.hypot(rock.x - ship.x, rock.y - SHIP_Y) < rock.radius * 0.9 + SHIP_HIT_RADIUS
    );
    if (struck) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  let last = performance.now();
  let pending = 0;

  function advance() {
    const now = performance.now();
    // Capped so a backgrounded tab does not fast-forward the round on return.
    pending += Math.min(0.25, (now - last) / 1000);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
  }

  function applyKey(code, down) {
    advance();
    if (!down) {
      held.delete(code);
      return;
    }
    held.add(code);
    const action = KEYS[code];
    if (action === "restart" || (action === "go" && state === "title")) startRound();
  }

  const physicallyDown = new Set();

  function queueKey(code, down) {
    setTimeout(applyKey, INPUT_DELAY_MS, code, down);
  }

  window.addEventListener("keydown", (event) => {
    if (!KEYS[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || physicallyDown.has(event.code)) return;
    physicallyDown.add(event.code);
    queueKey(event.code, true);
  });

  window.addEventListener("keyup", (event) => {
    if (!physicallyDown.delete(event.code)) return;
    event.preventDefault();
    queueKey(event.code, false);
  });

  // Key releases are not delivered to an unfocused window.
  window.addEventListener("blur", () => {
    for (const code of physicallyDown) queueKey(code, false);
    physicallyDown.clear();
  });

  window.getPlayer = () => ({ x: ship.x, y: SHIP_Y });

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, SHIP_Y);
    ctx.rotate((ship.vx / MAX_SPEED) * 0.25);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-7, 12);
      ctx.lineTo(0, 22 + Math.random() * 8);
      ctx.lineTo(7, 12);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#6fe3ff";
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(SHIP_HALF_WIDTH, 14);
    ctx.lineTo(0, 7);
    ctx.lineTo(-SHIP_HALF_WIDTH, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      const r = rock.radius * scale;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d8079";
    ctx.strokeStyle = "#d3c4b8";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(content, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = color;
    ctx.fillText(content, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6b7299";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Left / Right or A / D to steer", 250, 24, "#c3c9ee");
      text("The ship is heavy: keys take effect after a short delay, so plan ahead", 288, 20, "#c3c9ee");
      text("R restarts at any time", 322, 20, "#c3c9ee");
      text("Press Enter or Space to start", 396, 28, "#6fe3ff");
    } else if (state === "playing") {
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`Points ${points}`, 20, 36);
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.65)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 210, 64, "#ff5d5d");
      text(`Points: ${points}`, 285, 36, "#ffffff");
      text("Press R to play again", 370, 26, "#6fe3ff");
    }
  }

  function frame() {
    advance();
    draw();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
