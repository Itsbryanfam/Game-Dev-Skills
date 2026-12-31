(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 494;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Seconds the hit stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;

  // Outline relative to the ship's center; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [9, -4], [22, 14], [8, 11], [0, 17], [-8, 11], [-22, 14], [-9, -4]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 30,
  }));

  const held = new Set();
  const ship = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let hitAge = 0;
  let impact = null;
  let clock = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    hitAge = 0;
    impact = null;
    telemetry("start");
    if (points !== 0) {
      points = 0;
      telemetry("points", { v: points });
    }
  }

  const random = (min, max) => min + Math.random() * (max - min);

  function spawnRock() {
    const r = random(15, 36);
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const target = Math.random() < 0.25 ? ship.x + random(-30, 30) : random(r, W - r);
    const sides = 11;
    rocks.push({
      x: Math.min(W - r, Math.max(r, target)),
      y: -r,
      r,
      speed: Math.min(560, 170 + elapsed * 5) * random(0.88, 1.15),
      angle: random(0, Math.PI * 2),
      spin: random(-1.6, 1.6),
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * random(0.88, 1.08);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function closestOnSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return { x: ax + dx * t, y: ay + dy * t };
  }

  // Returns the contact point if the rock touches the ship, otherwise null.
  function contact(rock) {
    const reach = rock.r * 0.94;
    let inside = false;
    let nearest = null;
    let nearestDistance = Infinity;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const ax = ship.x + SHIP_SHAPE[i][0];
      const ay = ship.y + SHIP_SHAPE[i][1];
      const bx = ship.x + SHIP_SHAPE[j][0];
      const by = ship.y + SHIP_SHAPE[j][1];
      if ((ay > rock.y) !== (by > rock.y) && rock.x < ((bx - ax) * (rock.y - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
      const p = closestOnSegment(rock.x, rock.y, ax, ay, bx, by);
      const distance = Math.hypot(p.x - rock.x, p.y - rock.y);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = p;
      }
    }
    return inside || nearestDistance <= reach ? nearest : null;
  }

  function endRound(rock, point) {
    state = "hit";
    hitAge = 0;
    impact = { x: point.x, y: point.y, rock };
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;

    if (state === "hit" || state === "over") {
      hitAge += dt;
      if (state === "hit" && hitAge >= HIT_HOLD) state = "over";
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("left");
    const right = held.has("right");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    ship.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, ship.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 28)) * random(0.75, 1.25);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const point = contact(rock);
      if (point) {
        endRound(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = struck ? "#d9552f" : "#8b7b6b";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffe08a" : "#c4b29d";
    ctx.stroke();
    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (!struck && state === "playing") {
      ctx.fillStyle = "#ffb02e";
      tracePolygon([[-6, 13], [0, 26 + Math.sin(clock * 40) * 4], [6, 13]]);
      ctx.fill();
    }
    tracePolygon(SHIP_SHAPE);
    const flash = struck && state === "hit" && Math.floor(hitAge * 8) % 2 === 0;
    ctx.fillStyle = struck ? (flash ? "#ffffff" : "#ff3b4e") : "#4fd8ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#eafaff";
    ctx.stroke();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y } = impact;
    const grow = Math.min(1, hitAge / 0.35);

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = "#fff3b0";
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
      ctx.lineTo(Math.cos(a) * (12 + 8 * grow), Math.sin(a) * (12 + 8 * grow));
      ctx.stroke();
    }
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // A ring around both the ship and the rock that hit it.
    const cx = (ship.x + impact.rock.x) / 2;
    const cy = (ship.y + impact.rock.y) / 2;
    const radius = Math.hypot(ship.x - impact.rock.x, ship.y - impact.rock.y) / 2 + impact.rock.r + 22;
    ctx.strokeStyle = "#ff3b4e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + (1 - grow) * 90, 0, Math.PI * 2);
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#4fd8ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 228, 22, "#d5dcf5");
      text("Move: \u2190 \u2192 or A D      Restart: R", W / 2, 278, 20, "#9aa5cc");
      text("Press ENTER or SPACE to start", W / 2, 356, 26, "#ffe08a");
      drawShip(false);
      return;
    }

    for (const rock of rocks) {
      if (!impact || rock !== impact.rock) drawRock(rock, false);
    }

    if (!impact) {
      drawShip(false);
    } else {
      // Dim everything that was not part of the collision.
      ctx.fillStyle = "rgba(3, 4, 12, 0.6)";
      ctx.fillRect(0, 0, W, H);
      drawRock(impact.rock, true);
      drawShip(true);
      drawImpact();
    }

    text(`POINTS ${points}`, 20, 28, 24, "#ffffff", "left");
    text(`BEST ${Math.max(best, points)}`, W - 20, 28, 20, "#9aa5cc", "right");

    if (state === "over") {
      // The panel sits high enough to leave the ship and rock uncovered.
      ctx.fillStyle = "rgba(20, 25, 56, 0.96)";
      ctx.fillRect(W / 2 - 230, 70, 460, 250);
      ctx.strokeStyle = "#4fd8ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 230, 70, 460, 250);
      text("GAME OVER", W / 2, 122, 48, "#ff6b79");
      text(`Points: ${points}`, W / 2, 190, 34, "#ffffff");
      text(`Best: ${best}`, W / 2, 232, 20, "#9aa5cc");
      text("Press R to play again", W / 2, 284, 22, "#ffe08a");
    }
  }

  function direction(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  // Each physical key is tracked separately so releasing A keeps a held Left arrow working.
  const pressed = new Map();

  function syncHeld() {
    held.clear();
    for (const dir of pressed.values()) held.add(dir);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = direction(event);
    const start = event.key === "Enter" || event.key === " " || event.code === "Space";
    if (dir || start) event.preventDefault();

    if (dir) {
      pressed.set(event.code || event.key.toLowerCase(), dir);
      syncHeld();
    } else if (event.repeat) {
      return;
    } else if (event.key.toLowerCase() === "r" || event.code === "KeyR") {
      startRound();
    } else if (start && state === "title") {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    pressed.delete(event.code || event.key.toLowerCase());
    syncHeld();
  });

  window.addEventListener("blur", () => {
    pressed.clear();
    syncHeld();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
