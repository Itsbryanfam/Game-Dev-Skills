(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  // How long the frozen crash is shown before the game-over panel appears.
  const HIT_HOLD = 1.6;

  // Relative to the ship centre; used for both drawing and collision.
  const HULL = [[0, -24], [9, -6], [22, 14], [8, 10], [-8, 10], [-22, 14], [-9, -6]];

  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
    v: 8 + Math.random() * 30,
  }));

  let state = "title";
  let ship = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;
  let hit = null;
  let hitAge = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship = { x: W / 2, y: SHIP_Y };
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    points = 0;
    hit = null;
    hitAge = 0;
    telemetry("start");
    telemetry("points", { v: 0 });
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.25);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    // Some rocks aim near the ship so that standing still is never safe.
    let x = Math.random() < 0.25
      ? ship.x + (Math.random() - 0.5) * 80
      : Math.random() * W;
    x = Math.max(r, Math.min(W - r, x));
    const base = Math.min(520, 170 + elapsed * 5);
    rocks.push({
      x,
      y: -r - 4,
      r,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      speed: base * (0.85 + Math.random() * 0.3),
    });
  }

  function rockPoints(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([px, py]) => [rock.x + px * c - py * s, rock.y + px * s + py * c]);
  }

  function shipPoints() {
    return HULL.map(([px, py]) => [ship.x + px, ship.y + py]);
  }

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function inside(p, poly) {
    let odd = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
        odd = !odd;
      }
    }
    return odd;
  }

  function contact(rock) {
    if (Math.abs(rock.x - ship.x) > rock.r * 1.1 + SHIP_HALF_W ||
        Math.abs(rock.y - ship.y) > rock.r * 1.1 + 24) return null;
    const a = shipPoints();
    const b = rockPoints(rock);
    const found = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = segmentCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) {
      const p = a.find((q) => inside(q, b)) || b.find((q) => inside(q, a));
      if (p) found.push(p);
    }
    if (!found.length) return null;
    return {
      x: found.reduce((sum, p) => sum + p[0], 0) / found.length,
      y: found.reduce((sum, p) => sum + p[1], 0) / found.length,
    };
  }

  function crash(rock, at) {
    state = "hit";
    hit = { rock, x: at.x, y: at.y };
    hitAge = 0;
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    if (state === "hit" || state === "over") {
      hitAge += dt;
      if (state === "hit" && hitAge >= HIT_HOLD) state = "over";
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.v * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;
    const left = held.has("left") ? 1 : 0;
    const right = held.has("right") ? 1 : 0;
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + (right - left) * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.75 / (1 + elapsed / 28));
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    const earned = Math.floor(elapsed * POINTS_PER_SECOND);
    if (earned !== points) {
      points = earned;
      telemetry("points", { v: points });
    }

    for (const rock of rocks) {
      const at = contact(rock);
      if (at) {
        crash(rock, at);
        return;
      }
    }
  }

  function path(pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, fill, stroke, width) {
    path(rockPoints(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawShip(crashed) {
    if (state === "playing") {
      ctx.fillStyle = "#ffb340";
      path([
        [ship.x - 6, ship.y + 10],
        [ship.x, ship.y + 20 + Math.random() * 8],
        [ship.x + 6, ship.y + 10],
      ]);
      ctx.fill();
    }
    path(shipPoints());
    ctx.fillStyle = crashed ? "#ff3b4e" : "#5ee7ff";
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = crashed ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.arc(ship.x, ship.y - 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawImpact() {
    const burst = Math.min(1, hitAge / 0.5);
    ctx.save();
    ctx.translate(hit.x, hit.y);

    ctx.strokeStyle = "#fff27a";
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const from = 14 + 28 * burst;
      const to = from + (i % 2 ? 10 : 20);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * from, Math.sin(a) * from);
      ctx.lineTo(Math.cos(a) * to, Math.sin(a) * to);
      ctx.stroke();
    }

    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const pulse = Math.max(68, 120 - 110 * hitAge);
    ctx.strokeStyle = "rgba(255, 242, 122, 0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, W, H);

    if (state === "hit" && hitAge < 0.3) {
      const k = (1 - hitAge / 0.3) * 7;
      ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
    }

    ctx.fillStyle = "#7f8bb5";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      drawShip(false);
      text("ROCK DODGE", W / 2, 170, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22, "#cdd5f5");
      text("\u2190 \u2192 or A D to move    R to restart", W / 2, 290, 20, "#8d99c4");
      text("Press ENTER or SPACE to start", W / 2, 360, 26, "#fff27a");
      return;
    }

    const crashed = state !== "playing";
    for (const rock of rocks) {
      if (hit && rock === hit.rock) continue;
      drawRock(rock, crashed ? "#353a4d" : "#8a7f78", crashed ? "#4b5168" : "#c9beb4", 2);
    }
    if (hit) drawRock(hit.rock, "#c9772f", "#fff27a", 4);
    drawShip(crashed);
    if (hit) drawImpact();

    text(`POINTS ${points}`, 18, 26, 24, "#fff", "left");

    if (state === "over") {
      // The panel stays in the upper part of the screen so the crash remains visible.
      ctx.fillStyle = "rgba(20, 26, 48, 0.94)";
      ctx.strokeStyle = "#5ee7ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 80, 440, 240, 14);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 128, 46, "#ff6b79");
      text(`Points: ${points}`, W / 2, 190, 34, "#fff");
      text(`Best: ${best}`, W / 2, 232, 20, "#8d99c4");
      text("Press R to play again", W / 2, 284, 24, "#fff27a");
    }
  }

  function keyName(event) {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "ArrowLeft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "ArrowRight" || key === "d" || event.code === "KeyD") return "right";
    if (key === "r" || event.code === "KeyR") return "restart";
    if (key === "Enter" || key === " " || event.code === "Space") return "go";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();
    held.add(name);
    if (event.repeat) return;
    if (name === "go" && state === "title") startRound();
    if (name === "restart" && state !== "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    if (name) held.delete(name);
  });

  window.addEventListener("blur", () => held.clear());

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
