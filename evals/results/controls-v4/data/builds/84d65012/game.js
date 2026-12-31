(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const MAX_FRAME = 0.1;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const SHIP_Y = H - 46;
  const POINTS_PER_SECOND = 10;
  // Ship outline relative to its position; used for both drawing and collision.
  const HULL = [[0, -24], [SHIP_HALF_WIDTH, 18], [-SHIP_HALF_WIDTH, 18]];

  const KEYS = {
    ArrowLeft: "left", KeyA: "left", a: "left",
    ArrowRight: "right", KeyD: "right", d: "right",
    Enter: "confirm", NumpadEnter: "confirm", Space: "confirm", " ": "confirm",
    KeyR: "restart", r: "restart",
  };

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 12 + Math.random() * 38,
  }));

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Map();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let last = null;
  let pending = 0;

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
    elapsed = 0;
    spawnIn = 0.6;
    pending = 0;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? player.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(190 + elapsed * 6.5, 680) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 10 }, (_, i) => {
      const angle = (i / 10) * Math.PI * 2;
      const radius = r * (0.82 + Math.random() * 0.26);
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    });
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r * 1.1,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function distanceToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    const radius = rock.r * 0.9;
    let inside = true;
    for (let i = 0; i < HULL.length; i++) {
      const a = HULL[i];
      const b = HULL[(i + 1) % HULL.length];
      if (distanceToSegment(px, py, a, b) <= radius) return true;
      if ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) < 0) inside = false;
    }
    return inside;
  }

  function direction() {
    const actions = new Set(held.values());
    return (actions.has("right") ? 1 : 0) - (actions.has("left") ? 1 : 0);
  }

  function update(dt) {
    elapsed += dt;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    player.x = Math.min(
      W - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, player.x + direction() * SHIP_SPEED * dt),
    );

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.15, 0.75 / (1 + elapsed / 28));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (touchesShip(rock)) {
        endRound();
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function polygon(x, y, vertices) {
    ctx.beginPath();
    for (const [vx, vy] of vertices) ctx.lineTo(x + vx, y + vy);
    ctx.closePath();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    const { x, y } = player;
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      polygon(x, y, [[-8, 18], [8, 18], [0, 30 + Math.random() * 8]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d6c" : "#4de1ff";
    polygon(x, y, HULL);
    ctx.fill();
    ctx.fillStyle = "#05060f";
    ctx.beginPath();
    ctx.arc(x, y + 2, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    polygon(0, 0, rock.shape);
    ctx.fillStyle = "#8d8397";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d3c9dc";
    ctx.stroke();
    ctx.fillStyle = "#6c6377";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function shade() {
    ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
    ctx.fillRect(0, 0, W, H);
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#59618c";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#4de1ff");
      text("Dodge the falling rocks. Survive to score.", 250, 22, "#c9cde6");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 300, 20, "#8f96bd");
      text("Press Enter or Space to start", 380, 28, "#ffffff");
    } else if (state === "playing") {
      text(`Points: ${points}`, 30, 24, "#ffffff", 20, "left");
    } else {
      shade();
      text("GAME OVER", 185, 64, "#ff5d6c");
      text(`Points: ${points}`, 275, 40, "#ffffff");
      text("Press R to play again", 360, 26, "#c9cde6");
    }
  }

  function frame(now) {
    const dt = last === null ? 0 : Math.min(MAX_FRAME, Math.max(0, (now - last) / 1000));
    last = now;

    for (const star of stars) star.y = (star.y + star.speed * dt) % H;

    if (state === "playing") {
      // Fixed steps keep play identical across display refresh rates.
      pending += dt;
      while (pending >= STEP && state === "playing") {
        pending -= STEP;
        update(STEP);
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = KEYS[event.code] || KEYS[event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    if (action === "left" || action === "right") {
      held.set(event.code || event.key.toLowerCase(), action);
    } else if (!event.repeat) {
      if (action === "restart" || state === "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    held.delete(event.code || event.key.toLowerCase());
  });

  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
