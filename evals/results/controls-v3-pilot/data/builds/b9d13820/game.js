(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 470;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  // Time the frozen crash is shown before the game-over panel fades in.
  const MOMENT = 1.6;
  const PANEL_FADE = 0.35;

  // Used for both drawing and collision, so a hit is always a visible touch.
  const SHIP_SHAPE = [[0, -24], [7, -8], [22, 12], [22, 18], [7, 13], [-7, 13], [-22, 18], [-22, 12], [-7, -8]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 110 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() * 1.6 + 0.4,
    speed: Math.random() * 30 + 8,
  }));

  const held = new Set();
  const ship = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let time = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;
  let crash = null;
  let best = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    const hadPoints = points !== 0;
    state = "playing";
    rocks = [];
    time = 0;
    points = 0;
    spawnIn = 0.6;
    spawned = 0;
    crash = null;
    ship.x = W / 2;
    telemetry("start");
    if (hadPoints) telemetry("points", { v: 0 });
  }

  function spawnRock() {
    spawned += 1;
    const r = 16 + Math.random() * 22;
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const aimed = spawned % 4 === 0;
    const x = aimed ? ship.x : r + Math.random() * (W - 2 * r);
    const fall = 170 + 380 * (1 - Math.exp(-time / 45)) + time * 0.8;
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r - 4,
      r,
      vy: fall * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.84 + Math.random() * 0.22);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function shipPolygon() {
    return SHIP_SHAPE.map(([x, y]) => [ship.x + x, ship.y + y]);
  }

  function inside([px, py], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[j];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) result = !result;
    }
    return result;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function contactPoint(p, q) {
    const found = [];
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        const at = crossing(p[i], p[(i + 1) % p.length], q[j], q[(j + 1) % q.length]);
        if (at) found.push(at);
      }
    }
    found.push(...p.filter((v) => inside(v, q)), ...q.filter((v) => inside(v, p)));
    if (!found.length) return null;
    return [
      found.reduce((sum, v) => sum + v[0], 0) / found.length,
      found.reduce((sum, v) => sum + v[1], 0) / found.length,
    ];
  }

  function hit(rock, at) {
    state = "crashed";
    best = Math.max(best, points);
    crash = { rock, x: at[0], y: at[1], age: 0 };
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    if (state === "crashed") {
      crash.age += dt;
      return;
    }

    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    time += dt;
    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    ship.x = Math.min(W - SHIP_HALF_W - 2, Math.max(SHIP_HALF_W + 2, ship.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += 0.17 + 0.6 * Math.exp(-time / 40);
    }

    const hull = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    for (const rock of rocks) {
      if (Math.abs(rock.x - ship.x) > rock.r * 1.1 + SHIP_HALF_W) continue;
      if (Math.abs(rock.y - ship.y) > rock.r * 1.1 + 26) continue;
      const at = contactPoint(hull, rockPolygon(rock));
      if (at) {
        hit(rock, at);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    const total = Math.floor(time * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function path(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    path(rockPolygon(rock));
    ctx.fillStyle = struck ? "#c4643c" : "#8b7d74";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffd23f" : "#c9bbae";
    ctx.stroke();
    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    for (const [fx, fy, fr] of [[0.3, -0.2, 0.2], [-0.35, 0.25, 0.15]]) {
      const c = Math.cos(rock.angle);
      const s = Math.sin(rock.angle);
      ctx.beginPath();
      ctx.arc(rock.x + (fx * c - fy * s) * rock.r, rock.y + (fx * s + fy * c) * rock.r, fr * rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawShip(struck) {
    if (!struck) {
      const flame = 9 + Math.random() * 7;
      ctx.fillStyle = "#ff9f1c";
      path([[ship.x - 6, ship.y + 13], [ship.x, ship.y + 13 + flame], [ship.x + 6, ship.y + 13]]);
      ctx.fill();
    }
    path(shipPolygon());
    ctx.fillStyle = struck ? "#ff3b47" : "#4de1ff";
    ctx.fill();
    ctx.lineWidth = struck ? 3 : 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#0b2a45";
    ctx.beginPath();
    ctx.ellipse(ship.x, ship.y - 3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawImpact() {
    const { x, y, age } = crash;
    const grow = Math.min(1, age / 0.25);

    ctx.strokeStyle = "#ffd23f";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const inner = 8 + 8 * grow;
      const outer = inner + (i % 2 ? 10 : 20) * grow;
      ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    }
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();

    // Rings close in on the crash to lead the eye to it.
    const pulse = age < 0.9 ? (age % 0.45) / 0.45 : 1;
    ctx.strokeStyle = `rgba(255, 255, 255, ${age < 0.9 ? 0.4 + 0.6 * pulse : 0.8})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 66 + 70 * (1 - pulse), 0, Math.PI * 2);
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawTitle() {
    text("ROCK DODGE", W / 2, 150, 76, "#ffffff");
    text("Dodge the falling rocks. Survive to score.", W / 2, 225, 22, "#a9b4d0");
    text("Move:  \u2190 \u2192  or  A D", W / 2, 285, 22, "#4de1ff");
    text("Restart:  R", W / 2, 320, 22, "#4de1ff");
    text("Press Enter or Space to start", W / 2, 385, 28, "#ffd23f");
    drawShip(false);
  }

  // The panel ends well above the ship so the crash stays uncovered.
  function drawGameOver(alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(12, 16, 36, 0.94)";
    ctx.strokeStyle = "#4a5580";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 220, 70, 440, 250, 14);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 118, 46, "#ff6b73");
    text(`Points: ${points}`, W / 2, 182, 36, "#ffffff");
    text(`Best: ${best}`, W / 2, 226, 20, "#a9b4d0");
    text("Press R to play again", W / 2, 282, 24, "#ffd23f");
    ctx.globalAlpha = 1;
  }

  function draw() {
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (state === "crashed" && crash.age < 0.3) {
      const power = 7 * (1 - crash.age / 0.3);
      ctx.translate((Math.random() - 0.5) * power, (Math.random() - 0.5) * power);
    }

    ctx.fillStyle = "#7c88b0";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      drawTitle();
    } else {
      for (const rock of rocks) {
        if (!crash || rock !== crash.rock) drawRock(rock, false);
      }
      if (crash) {
        // Everything else dims; the ship and the rock that hit it stay bright.
        ctx.fillStyle = `rgba(3, 4, 12, ${0.6 * Math.min(1, crash.age / 0.25)})`;
        ctx.fillRect(-10, -10, W + 20, H + 20);
        drawRock(crash.rock, true);
        drawShip(true);
        drawImpact();
      } else {
        drawShip(false);
      }
    }
    ctx.restore();

    if (state !== "title") text(`Points: ${points}`, 18, 26, 24, "#ffffff", "left");
    if (crash && crash.age >= MOMENT) drawGameOver(Math.min(1, (crash.age - MOMENT) / PANEL_FADE));
  }

  const GAME_KEYS = new Set(["arrowleft", "arrowright", "a", "d", "r", "enter", " "]);

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (!GAME_KEYS.has(key)) return;
    event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (state === "title" && (key === "enter" || key === " ")) startRound();
    else if (state !== "title" && key === "r") startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  function fit() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener("resize", fit);
  fit();

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
