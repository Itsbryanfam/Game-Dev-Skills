(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 462;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 24;
  const POINTS_PER_SECOND = 10;
  // How long the frozen crash stays uncovered before the game-over panel appears.
  const CRASH_HOLD = 1.6;

  // Outline relative to the ship's position; used for both drawing and collision.
  const HULL = [[0, -26], [9, -6], [24, 16], [8, 12], [0, 18], [-8, 12], [-24, 16], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: Math.random() * 1.4 + 0.4,
    v: Math.random() * 30 + 10,
  }));

  const held = { left: new Set(), right: new Set() };
  const ship = { x: W / 2, y: SHIP_Y };

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let crash = null;
  let crashAge = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    ship.x = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    crash = null;
    crashAge = 0;
    log("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? ship.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = 0.86 + Math.random() * 0.2;
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      speed,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function rockOutline(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([px, py]) => [
      rock.x + (px * c - py * s) * rock.r,
      rock.y + (px * s + py * c) * rock.r,
    ]);
  }

  function inside(x, y, poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  // Returns the point of contact between the drawn shapes, or null if they do not touch.
  function contact(rock) {
    if (Math.abs(rock.x - ship.x) > rock.r * 1.1 + SHIP_HALF_W) return null;
    if (Math.abs(rock.y - ship.y) > rock.r * 1.1 + 28) return null;
    const hull = HULL.map(([x, y]) => [ship.x + x, ship.y + y]);
    const outline = rockOutline(rock);
    for (let i = 0; i < hull.length; i++) {
      for (let j = 0; j < outline.length; j++) {
        const p = segmentCross(hull[i], hull[(i + 1) % hull.length], outline[j], outline[(j + 1) % outline.length]);
        if (p) return { x: p[0], y: p[1] };
      }
    }
    const vertex = hull.find(([x, y]) => inside(x, y, outline)) || outline.find(([x, y]) => inside(x, y, hull));
    return vertex ? { x: vertex[0], y: vertex[1] } : null;
  }

  function endRound(rock, point) {
    state = "crashed";
    crash = { rock, x: point.x, y: point.y };
    crashAge = 0;
    best = Math.max(best, points);
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    if (state === "crashed") {
      crashAge += dt;
      return;
    }

    clock += dt;
    for (const star of stars) {
      star.y = (star.y + star.v * dt) % H;
    }
    if (state !== "playing") return;

    const dir = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    ship.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, ship.x + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 - elapsed * 0.01) * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    for (const rock of rocks) {
      const point = contact(rock);
      if (point) {
        endRound(rock, point);
        return;
      }
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function trace(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawRock(rock, fill, stroke, width) {
    trace(rockOutline(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawShip() {
    const flashing = state === "crashed" && Math.floor(crashAge * 8) % 2 === 0;
    if (state === "playing") {
      ctx.fillStyle = "#ffb13b";
      trace([[ship.x - 6, ship.y + 15], [ship.x, ship.y + 28 + Math.sin(clock * 40) * 4], [ship.x + 6, ship.y + 15]]);
      ctx.fill();
    }
    trace(HULL.map(([x, y]) => [ship.x + x, ship.y + y]));
    ctx.fillStyle = state !== "crashed" ? "#6fe3ff" : flashing ? "#ffffff" : "#ff3b3b";
    ctx.fill();
    ctx.strokeStyle = state === "crashed" ? "#ffe14d" : "#e8fbff";
    ctx.lineWidth = state === "crashed" ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = "#0b2a4a";
    ctx.beginPath();
    ctx.ellipse(ship.x, ship.y - 3, 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawImpact() {
    const { x, y } = crash;
    const burst = Array.from({ length: 20 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2;
      const d = i % 2 ? 6 : 16;
      return [x + Math.cos(a) * d, y + Math.sin(a) * d];
    });
    trace(burst);
    ctx.fillStyle = "#ffe14d";
    ctx.fill();
    ctx.strokeStyle = "#ff5a1f";
    ctx.lineWidth = 2;
    ctx.stroke();

    const wave = Math.min(1, crashAge / 0.5);
    ctx.strokeStyle = `rgba(255, 225, 77, ${1 - wave * 0.4})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 20 + wave * 45, 0, Math.PI * 2);
    ctx.stroke();

    const labelX = Math.max(50, Math.min(W - 50, x));
    const labelY = Math.min(crash.rock.y - crash.rock.r - 28, y - 88);
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#2a0000";
    ctx.font = 'bold 34px "Trebuchet MS", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeText("HIT!", labelX, labelY);
    text("HIT!", labelX, labelY, 34, "#ffe14d");
  }

  // Kept in the upper part of the screen so the crash below stays visible.
  function drawGameOver() {
    ctx.globalAlpha = Math.min(1, (crashAge - CRASH_HOLD) / 0.25);
    ctx.fillStyle = "rgba(8, 12, 30, 0.92)";
    ctx.strokeStyle = "#6fe3ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 210, 70, 420, 230, 16);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 118, 44, "#ff6b6b");
    text(`Points: ${points}`, W / 2, 178, 34, "#ffffff");
    text(`Best: ${best}`, W / 2, 218, 20, "#9fb3d9");
    text("Press R to play again", W / 2, 266, 22, "#ffe14d");
    ctx.globalAlpha = 1;
  }

  function drawTitle() {
    text("ROCK DODGE", W / 2, 150, 76, "#ffe14d");
    text("Dodge the falling rocks. Survive to score.", W / 2, 230, 22, "#cfe0ff");
    text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 272, 20, "#9fb3d9");
    text("Press Enter or Space to start", W / 2, 345, 28, "#ffffff");
  }

  function draw() {
    ctx.fillStyle = "#070a18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#5d6b94";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.r, star.r);

    ctx.save();
    if (state === "crashed" && crashAge < 0.35) {
      const shake = (0.35 - crashAge) * 24;
      ctx.translate(Math.sin(crashAge * 90) * shake, Math.cos(crashAge * 70) * shake * 0.5);
    }

    for (const rock of rocks) {
      if (crash && rock === crash.rock) continue;
      ctx.globalAlpha = crash ? 0.35 : 1;
      drawRock(rock, "#7d6b5d", "#c4ad97", 2);
    }
    ctx.globalAlpha = 1;
    if (crash) drawRock(crash.rock, "#a8785a", "#ff4d2e", 4);
    drawShip();
    if (crash) drawImpact();
    ctx.restore();

    if (state === "title") {
      drawTitle();
      return;
    }
    text(`Points: ${points}`, 18, 26, 24, "#ffffff", "left");
    if (state === "crashed" && crashAge >= CRASH_HOLD) drawGameOver();
  }

  function direction(event) {
    if (event.code === "ArrowLeft" || event.key === "ArrowLeft" || event.code === "KeyA" || event.key === "a" || event.key === "A") return "left";
    if (event.code === "ArrowRight" || event.key === "ArrowRight" || event.code === "KeyD" || event.key === "d" || event.key === "D") return "right";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dir = direction(event);
    const confirm = event.key === "Enter" || event.key === " " || event.code === "Space";
    if (dir || confirm) event.preventDefault();

    if (dir) held[dir].add(event.code || event.key.toLowerCase());
    if (event.repeat) return;
    if (event.code === "KeyR" || event.key === "r" || event.key === "R") startRound();
    else if (confirm && state === "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    const dir = direction(event);
    if (dir) held[dir].delete(event.code || event.key.toLowerCase());
  });

  // Keyup events are lost while the window is unfocused.
  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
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
