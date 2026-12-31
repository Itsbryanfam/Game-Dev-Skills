(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = 495;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const player = { x: WIDTH / 2, y: SHIP_Y };
  const held = { left: new Set(), right: new Set() };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let steps = 0;
  let spawnIn = 0;
  let spawned = 0;
  let accumulator = 0;
  let lastFrame = null;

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
    spawned = 0;
    spawnIn = 0.5;
    accumulator = 0;
    lastFrame = null;
    player.x = WIDTH / 2;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock(elapsed) {
    const r = 15 + Math.random() * 20;
    spawned += 1;
    // Every third rock drops on the ship, so sitting still is never safe.
    const x = spawned % 3 === 0 ? player.x : r + Math.random() * (WIDTH - 2 * r);
    const sides = 9;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed: Math.min(560, 190 + elapsed * 6) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function shipOutline() {
    const { x, y } = player;
    return [
      [x, y - 22],
      [x + SHIP_HALF_WIDTH, y + 16],
      [x, y + 8],
      [x - SHIP_HALF_WIDTH, y + 16],
    ];
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function insidePolygon(px, py, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[j];
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function touchesShip(rock, outline) {
    const reach = rock.r * 0.92;
    return insidePolygon(rock.x, rock.y, outline) ||
      outline.some((a, i) => distanceToSegment(rock.x, rock.y, a, outline[(i + 1) % outline.length]) < reach);
  }

  function update() {
    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    player.x = Math.min(
      WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, player.x + direction * SHIP_SPEED * STEP),
    );

    const elapsed = steps * STEP;
    spawnIn -= STEP;
    if (spawnIn <= 0) {
      spawnRock(elapsed);
      spawnIn += Math.max(0.17, 0.7 - elapsed * 0.009);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);

    const outline = shipOutline();
    if (rocks.some((rock) => touchesShip(rock, outline))) {
      state = "over";
      telemetry("hit");
      telemetry("game_over", { points });
      return;
    }

    steps += 1;
    setPoints(Math.floor(steps / STEPS_PER_POINT));
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(content, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  }

  function drawShip() {
    if (state === "playing" && (held.left.size || held.right.size || steps % 16 < 8)) {
      ctx.fillStyle = "#ffa53b";
      tracePolygon([
        [player.x - 7, player.y + 11],
        [player.x + 7, player.y + 11],
        [player.x, player.y + 27],
      ]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5470" : "#4ee1ff";
    tracePolygon(shipOutline());
    ctx.fill();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.arc(player.x, player.y - 2, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw() {
    ctx.fillStyle = "#090b1a";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#6c739c";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    ctx.lineWidth = 2;
    ctx.fillStyle = "#7d6a5c";
    ctx.strokeStyle = "#c7b2a0";
    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      tracePolygon(rock.shape);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    drawShip();

    if (state === "title") {
      text("ROCK DODGE", WIDTH / 2, 170, 76, "#4ee1ff");
      text("Dodge the falling rocks. Survive to score.", WIDTH / 2, 250, 24, "#e8ebff");
      text("Move: Left / Right or A / D     Restart: R", WIDTH / 2, 295, 20, "#9aa1cc");
      text("Press Enter or Space to start", WIDTH / 2, 370, 28, "#ffd166");
    } else if (state === "playing") {
      text(`Points ${points}`, 20, 28, 24, "#e8ebff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", WIDTH / 2, 180, 68, "#ff5470");
      text(`Points: ${points}`, WIDTH / 2, 270, 40, "#e8ebff");
      text("Press R, Enter or Space to play again", WIDTH / 2, 360, 26, "#ffd166");
    }
  }

  function frame(now) {
    // Capped so a stalled or hidden tab resumes where it was instead of jumping ahead.
    const dt = lastFrame === null ? 0 : Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;

    for (const star of stars) star.y = (star.y + star.speed * dt) % HEIGHT;

    if (state === "playing") {
      accumulator += dt;
      while (accumulator >= STEP && state === "playing") {
        accumulator -= STEP;
        update();
      }
    }

    draw();
    requestAnimationFrame(frame);
  }

  const KEY_NAMES = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    KeyR: "restart",
    Enter: "confirm", NumpadEnter: "confirm", Space: "confirm",
  };
  const KEY_VALUES = {
    arrowleft: "left", a: "left",
    arrowright: "right", d: "right",
    r: "restart",
    enter: "confirm", " ": "confirm",
  };

  // The typed character wins, so letters follow the keyboard layout; the physical
  // key covers layouts that do not type Latin letters.
  function actionFor(event) {
    const key = event.key.toLowerCase();
    return KEY_VALUES[key] || (/^[a-z]$/.test(key) ? undefined : KEY_NAMES[event.code]);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = actionFor(event);
    if (!action) return;
    event.preventDefault();

    if (action === "left" || action === "right") {
      held[action].add(event.code || event.key);
    } else if (!event.repeat) {
      if (action === "restart" || state !== "playing") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    const id = event.code || event.key;
    held.left.delete(id);
    held.right.delete(id);
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  requestAnimationFrame(frame);
})();
