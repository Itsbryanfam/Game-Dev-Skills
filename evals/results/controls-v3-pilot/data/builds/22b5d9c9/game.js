(function () {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;

  const SHIP_Y = HEIGHT - 40;
  const SHIP_HALF_WIDTH = 18;
  const SHIP_SPEED = 430;
  // Circles relative to the ship's centre, kept just inside the drawn hull.
  const SHIP_HITBOX = [
    { x: 0, y: -9, r: 6 },
    { x: -8, y: 7, r: 9 },
    { x: 8, y: 7, r: 9 },
  ];

  const ROCK_MIN_RADIUS = 14;
  const ROCK_MAX_RADIUS = 34;
  const ROCK_HIT_SCALE = 0.9;

  const POINTS_PER_SECOND = 10;
  const RAMP_SECONDS = 90;
  const START_FALL_SPEED = 170;
  const END_FALL_SPEED = 500;
  const START_SPAWN_GAP = 0.8;
  const END_SPAWN_GAP = 0.22;

  const KEY_ACTIONS = {
    arrowleft: "left",
    a: "left",
    keya: "left",
    arrowright: "right",
    d: "right",
    keyd: "right",
    enter: "start",
    numpadenter: "start",
    " ": "start",
    space: "start",
    r: "restart",
    keyr: "restart",
  };

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: SHIP_Y };
  const heldKeys = new Map();
  const stars = Array.from({ length: 80 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let lastTime = null;
  let accumulator = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function logEvent(name, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    logEvent("points", { v: points });
  }

  function startRound() {
    state = "playing";
    ship.x = WIDTH / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = START_SPAWN_GAP;
    accumulator = 0;
    logEvent("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    logEvent("hit");
    logEvent("game_over", { points });
  }

  function lerp(from, to, t) {
    return from + (to - from) * t;
  }

  function difficulty() {
    const t = Math.min(elapsed / RAMP_SECONDS, 1);
    return {
      fallSpeed: lerp(START_FALL_SPEED, END_FALL_SPEED, t),
      spawnGap: lerp(START_SPAWN_GAP, END_SPAWN_GAP, t),
    };
  }

  function createRock(fallSpeed) {
    const radius = lerp(ROCK_MIN_RADIUS, ROCK_MAX_RADIUS, Math.random());
    const corners = 10;
    const shape = Array.from({ length: corners }, (_, i) => {
      const angle = (i / corners) * Math.PI * 2;
      const reach = radius * lerp(0.82, 1.08, Math.random());
      return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
    });
    return {
      // Centres span the full width so hugging an edge is not a safe spot.
      x: Math.random() * WIDTH,
      y: -radius * 1.1,
      radius,
      shape,
      speed: fallSpeed * lerp(0.9, 1.1, Math.random()),
      angle: 0,
      spin: lerp(-1.5, 1.5, Math.random()),
    };
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some((part) => {
      const reach = part.r + rock.radius * ROCK_HIT_SCALE;
      return Math.hypot(ship.x + part.x - rock.x, ship.y + part.y - rock.y) < reach;
    });
  }

  function steering() {
    const held = new Set(heldKeys.values());
    return (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0);
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % HEIGHT;
    }
    if (state !== "playing") return;

    ship.x += steering() * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(WIDTH - SHIP_HALF_WIDTH, ship.x));

    elapsed += dt;
    const { fallSpeed, spawnGap } = difficulty();

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      rocks.push(createRock(fallSpeed));
      spawnTimer += spawnGap;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.radius * 1.1 < HEIGHT);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function drawPolygon(vertices, fill, stroke) {
    ctx.beginPath();
    vertices.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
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
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      const flame = 24 + Math.random() * 8;
      drawPolygon([{ x: -6, y: 14 }, { x: 0, y: flame }, { x: 6, y: 14 }], "#ffa53b");
    }
    drawPolygon(
      [{ x: 0, y: -20 }, { x: SHIP_HALF_WIDTH, y: 17 }, { x: 0, y: 10 }, { x: -SHIP_HALF_WIDTH, y: 17 }],
      state === "over" ? "#ff5a5a" : "#5ee6ff",
      "#ffffff"
    );
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    drawPolygon(rock.shape, "#8a7766", "#d2bca6");
    ctx.restore();
  }

  function drawText(text, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function dim() {
    ctx.fillStyle = "rgba(5, 8, 20, 0.72)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function render() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#55608a";
    for (const star of stars) {
      ctx.fillRect(star.x, star.y, 2, 2);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      drawText("ROCK DODGE", WIDTH / 2, 170, 72, "#ffffff");
      drawText("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 22, "#b8c4ee");
      drawText("Move: Left / Right or A / D     Restart: R", WIDTH / 2, 290, 20, "#b8c4ee");
      drawText("Press Enter or Space to start", WIDTH / 2, 370, 28, "#5ee6ff");
    } else if (state === "playing") {
      drawText(`Points: ${points}`, 16, 26, 24, "#ffffff", "left");
    } else {
      dim();
      drawText("GAME OVER", WIDTH / 2, 190, 64, "#ff5a5a");
      drawText(`Points: ${points}`, WIDTH / 2, 275, 36, "#ffffff");
      drawText("Press R to play again", WIDTH / 2, 360, 28, "#5ee6ff");
    }
  }

  function frame(time) {
    if (lastTime !== null) {
      accumulator += Math.min((time - lastTime) / 1000, MAX_FRAME);
    }
    lastTime = time;
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  function actionFor(event) {
    return KEY_ACTIONS[event.key.toLowerCase()] || KEY_ACTIONS[event.code.toLowerCase()];
  }

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionFor(event);
    if (!action) return;
    event.preventDefault();

    if (action === "left" || action === "right") {
      heldKeys.set(event.code || event.key.toLowerCase(), action);
    } else if (!event.repeat && (action === "restart" || state === "title")) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    heldKeys.delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => heldKeys.clear());

  requestAnimationFrame(frame);
})();
