"use strict";

(() => {
  const WIDTH = 960;
  const HEIGHT = 540;
  const STEP = 1 / 120;
  const TICKS_PER_POINT = 12;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 20;
  // Circles relative to the ship centre, kept just inside the drawn outline.
  const SHIP_HITBOX = [
    { x: 0, y: -10, r: 5 },
    { x: 0, y: 4, r: 11 },
    { x: -13, y: 11, r: 5 },
    { x: 13, y: 11, r: 5 },
  ];
  const RAMP_SECONDS = 90;
  const AIMED_EVERY = 4;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const ship = { x: WIDTH / 2, y: HEIGHT - 42 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let ticks = 0;
  let points = 0;
  let spawnTimer = 0;
  let spawned = 0;
  let lastTime = null;
  let backlog = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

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
    rocks = [];
    ticks = 0;
    spawnTimer = 0.6;
    spawned = 0;
    backlog = 0;
    lastTime = null;
    ship.x = WIDTH / 2;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  function spawnRock(progress) {
    const r = 14 + Math.random() * 22;
    spawned += 1;
    // Some rocks target the ship so that sitting still is never safe.
    const x = spawned % AIMED_EVERY === 0 ? ship.x : r + Math.random() * (WIDTH - 2 * r);
    const speed = (170 + 330 * progress) * (0.9 + Math.random() * 0.2);
    const corners = 9;
    rocks.push({
      x: Math.min(WIDTH - r, Math.max(r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.88 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some((c) =>
      Math.hypot(rock.x - ship.x - c.x, rock.y - ship.y - c.y) < rock.r * 0.92 + c.r);
  }

  function direction() {
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    return Number(right) - Number(left);
  }

  function update() {
    ship.x = Math.min(WIDTH - SHIP_HALF_WIDTH,
      Math.max(SHIP_HALF_WIDTH, ship.x + direction() * SHIP_SPEED * STEP));

    const progress = Math.min(1, (ticks * STEP) / RAMP_SECONDS);
    spawnTimer -= STEP;
    if (spawnTimer <= 0) {
      spawnRock(progress);
      spawnTimer += 0.75 - 0.53 * progress;
    }

    for (const rock of rocks) {
      rock.y += rock.speed * STEP;
      rock.angle += rock.spin * STEP;
    }
    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < HEIGHT);

    ticks += 1;
    setPoints(Math.floor(ticks / TICKS_PER_POINT));
  }

  function text(value, y, size, color = "#fff", x = WIDTH / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function polygon(vertices, fill, stroke) {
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
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      polygon([[-7, 13], [0, 24 + Math.random() * 7], [7, 13]], "#ffa726");
    }
    polygon([[0, -20], [9, -3], [20, 16], [6, 13], [-6, 13], [-20, 16], [-9, -3]],
      state === "over" ? "#ef5350" : "#4dd0e1", "#e0f7fa");
    polygon([[0, -8], [5, 3], [-5, 3]], "#0b1026");
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b1026";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#64709c";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    for (const rock of rocks) {
      ctx.save();
      ctx.translate(rock.x, rock.y);
      ctx.rotate(rock.angle);
      polygon(rock.shape, "#8d7764", "#d7c3ae");
      ctx.restore();
    }

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffd54f");
      text("Dodge the falling rocks. Survive to score.", 250, 24);
      text("Move: \u2190 \u2192 or A / D        Restart: R", 300, 22, "#b0bec5");
      text("Press Enter or Space to start", 380, 28, "#4dd0e1");
    } else if (state === "playing") {
      text(`Points: ${points}`, 28, 24, "#fff", 20, "left");
    } else {
      ctx.fillStyle = "rgba(5, 8, 20, 0.7)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text("GAME OVER", 180, 64, "#ef5350");
      text(`Points: ${points}`, 270, 40);
      text("Press R, Enter or Space to play again", 350, 26, "#4dd0e1");
    }
    drawShip();
  }

  function frame(time) {
    // The cap stops rocks jumping into the ship after a stall or a hidden tab.
    const elapsed = lastTime === null ? 0 : Math.min(0.1, (time - lastTime) / 1000);
    lastTime = time;

    if (state !== "over") {
      for (const star of stars) star.y = (star.y + star.speed * elapsed) % HEIGHT;
    }
    if (state === "playing") {
      backlog += elapsed;
      while (backlog >= STEP && state === "playing") {
        backlog -= STEP;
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
    } else if (key === "r") {
      if (!event.repeat) startRound();
    } else if (key === "enter" || key === " ") {
      if (!event.repeat && state !== "playing") startRound();
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  requestAnimationFrame(frame);
})();
