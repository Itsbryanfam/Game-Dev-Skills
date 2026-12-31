(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 460;
  const POINTS_PER_SECOND = 10;
  // How long the impact is shown on its own before the game-over panel appears.
  const IMPACT_HOLD = 1.6;
  // Used both to draw the ship and to test collisions, so a hit is always a visible touch.
  const SHIP_HULL = [[0, -24], [8, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-8, -6]];
  const SHIP_HALF_WIDTH = 22;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 12 + Math.random() * 40,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let newBest = false;
  let spawnIn = 0;
  let impact = null;
  let impactAge = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    newBest = false;
    spawnIn = 0.5;
    impact = null;
    impactAge = 0;
    player.x = W / 2;
    telemetry("start");
  }

  function difficulty() {
    const ramp = Math.min(elapsed / 90, 1);
    return {
      speed: 180 + 380 * ramp,
      interval: 0.7 - 0.54 * Math.sqrt(ramp),
    };
  }

  function spawnRock() {
    const { speed } = difficulty();
    const r = 16 + Math.random() * 20;
    // Some rocks aim at the ship so that sitting still is never safe.
    const aimed = Math.random() < 0.25;
    const x = aimed ? player.x + (Math.random() - 0.5) * 40 : Math.random() * W;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.78 + Math.random() * 0.22);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      speed: speed * (0.85 + Math.random() * 0.3),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  function shipPolygon() {
    return SHIP_HULL.map(([x, y]) => [player.x + x, player.y + y]);
  }

  function inside([px, py], poly) {
    let odd = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  }

  function crossing(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function contactPoint(ship, rock) {
    const found = [];
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < rock.length; j++) {
        const p = crossing(ship[i], ship[(i + 1) % ship.length], rock[j], rock[(j + 1) % rock.length]);
        if (p) found.push(p);
      }
    }
    if (!found.length) {
      found.push(...ship.filter((p) => inside(p, rock)), ...rock.filter((p) => inside(p, ship)));
    }
    if (!found.length) return null;
    return {
      x: found.reduce((sum, p) => sum + p[0], 0) / found.length,
      y: found.reduce((sum, p) => sum + p[1], 0) / found.length,
    };
  }

  function crash(rock, at) {
    state = "impact";
    impact = { rock, x: at.x, y: at.y };
    impactAge = 0;
    newBest = points > best;
    best = Math.max(best, points);
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;

    if (state === "impact" || state === "over") {
      impactAge += dt;
      if (state === "impact" && impactAge >= IMPACT_HOLD) state = "over";
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    player.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    player.x = Math.min(W - SHIP_HALF_WIDTH, Math.max(SHIP_HALF_WIDTH, player.x));

    elapsed += dt;
    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += difficulty().interval * (0.7 + Math.random() * 0.6);
    }

    const ship = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    for (const rock of rocks) {
      if (Math.abs(rock.x - player.x) > rock.r + SHIP_HALF_WIDTH) continue;
      if (Math.abs(rock.y - player.y) > rock.r + 24) continue;
      const at = contactPoint(ship, rockPolygon(rock));
      if (at) {
        crash(rock, at);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function tracePolygon(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, fill, stroke) {
    tracePolygon(rockPolygon(rock));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  function drawShip(fill, stroke) {
    if (state === "playing") {
      const flame = 10 + Math.sin(clock * 40) * 4;
      tracePolygon([[player.x - 5, player.y + 13], [player.x, player.y + 14 + flame], [player.x + 5, player.y + 13]]);
      ctx.fillStyle = "#ffb347";
      ctx.fill();
    }
    tracePolygon(shipPolygon());
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = "#12304a";
    ctx.beginPath();
    ctx.arc(player.x, player.y - 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawImpact() {
    ctx.fillStyle = "rgba(3, 4, 12, 0.65)";
    ctx.fillRect(0, 0, W, H);

    const flash = impactAge < 0.6 && Math.floor(impactAge * 12) % 2 === 0;
    drawRock(impact.rock, flash ? "#fff1c9" : "#d9642f", "#ffd166");
    drawShip(flash ? "#ffffff" : "#ff4d5e", "#ffffff");

    const { x, y } = impact;
    const grow = Math.min(impactAge / 0.25, 1);

    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ffe066";
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const outer = (i % 2 ? 18 : 28) * grow;
      ctx.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    }
    ctx.stroke();

    const ring = 66 + Math.max(0, 1 - impactAge / 0.5) * 70;
    ctx.strokeStyle = "#ff4d5e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, ring, 0, Math.PI * 2);
    ctx.stroke();
  }

  // The panel sits in the upper half so the ship and the rock stay uncovered.
  function drawGameOver() {
    ctx.fillStyle = "rgba(14, 18, 40, 0.94)";
    ctx.strokeStyle = "#4b5a92";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 220, 70, 440, 260, 14);
    ctx.fill();
    ctx.stroke();
    text("GAME OVER", W / 2, 118, 44, "#ff6b78");
    text(`Points: ${points}`, W / 2, 182, 36, "#ffffff");
    text(newBest ? "New best!" : `Best: ${best}`, W / 2, 228, 20, newBest ? "#ffe066" : "#9aa6d1");
    text("Press R, Enter or Space to play again", W / 2, 290, 19, "#7fe7ff");
  }

  function draw() {
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8d96bd";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 220, 22, "#9aa6d1");
      text("Move with \u2190 \u2192 or A / D", W / 2, 290, 22, "#ffffff");
      text("Press R during a game to restart", W / 2, 324, 18, "#9aa6d1");
      text("Press Enter or Space to start", W / 2, 390, 26, "#7fe7ff");
      drawShip("#7fe7ff", "#ffffff");
      return;
    }

    for (const rock of rocks) {
      if (!impact || rock !== impact.rock) drawRock(rock, "#6f6660", "#b3a79c");
    }

    if (impact) {
      drawImpact();
      if (state === "over") drawGameOver();
    } else {
      drawShip("#7fe7ff", "#ffffff");
    }
    text(`Points: ${points}`, 18, 26, 22, "#ffffff", "left");
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    const confirm = key === "enter" || key === " ";
    if (key === "r" && state !== "title") startRound();
    else if (confirm && (state === "title" || state === "over")) startRound();
  });

  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so returning to a background tab does not jump the game forward.
    pending += Math.min((now - last) / 1000, 0.1);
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
