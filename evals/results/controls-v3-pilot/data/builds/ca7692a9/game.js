"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // How long the frozen collision stays uncovered before the game-over panel.
  const MOMENT_SECONDS = 1.8;

  // Outline relative to the ship's centre; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [7, -8], [22, 12], [8, 9], [0, 14], [-8, 9], [-22, 12], [-7, -8]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    depth: 0.2 + Math.random() * 0.8,
  }));

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let hitAge = 0;
  let impact = null;
  let killer = null;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.5;
    hitAge = 0;
    impact = null;
    killer = null;
    ship.x = W / 2;
    telemetry("start");
  }

  const random = (min, max) => min + Math.random() * (max - min);

  function spawnRock() {
    const r = random(14, 34);
    // Some rocks aim at the ship so that sitting still is never safe.
    const x = Math.random() < 0.3 ? ship.x + random(-20, 20) : random(0, W);
    const sides = 11;
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * random(0.78, 1.1);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    const ramp = Math.min(elapsed / 75, 1);
    rocks.push({
      x: Math.max(r * 0.5, Math.min(W - r * 0.5, x)),
      y: -r * 1.2,
      r,
      shape,
      angle: random(0, Math.PI * 2),
      spin: random(-1.6, 1.6),
      speed: (180 + 300 * ramp + elapsed * 0.6) * random(0.9, 1.15),
    });
  }

  function rockPolygon(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
  }

  const shipPolygon = () => SHIP_SHAPE.map(([x, y]) => [ship.x + x, ship.y + y]);

  function inside([px, py], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) result = !result;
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

  // Returns the point of contact between two outlines, or null.
  function contact(p, q) {
    const found = [];
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        const point = crossing(p[i], p[(i + 1) % p.length], q[j], q[(j + 1) % q.length]);
        if (point) found.push(point);
      }
    }
    found.push(...p.filter((v) => inside(v, q)), ...q.filter((v) => inside(v, p)));
    if (!found.length) return null;
    return {
      x: found.reduce((sum, v) => sum + v[0], 0) / found.length,
      y: found.reduce((sum, v) => sum + v[1], 0) / found.length,
    };
  }

  function update(dt) {
    if (state === "hit") {
      hitAge += dt;
      if (hitAge >= MOMENT_SECONDS) state = "over";
      return;
    }

    for (const star of stars) {
      star.y += star.depth * 40 * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    elapsed += dt;
    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, ship.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 * Math.exp(-elapsed / 45)) * random(0.75, 1.25);
    }

    const hull = shipPolygon();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - ship.x) > rock.r * 1.1 + SHIP_HALF_WIDTH) continue;
      if (Math.abs(rock.y - ship.y) > rock.r * 1.1 + 26) continue;
      const point = contact(hull, rockPolygon(rock));
      if (point) {
        state = "hit";
        impact = point;
        killer = rock;
        best = Math.max(best, points);
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function trace(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawRock(rock) {
    const deadly = rock === killer;
    const poly = rockPolygon(rock);
    ctx.save();
    if (killer && !deadly) ctx.globalAlpha = 0.3;
    trace(poly);
    ctx.fillStyle = deadly ? "#b4553a" : "#6f6a78";
    ctx.fill();
    ctx.lineWidth = deadly ? 4 : 2;
    ctx.strokeStyle = deadly ? "#ffdf5d" : "#b9b2c4";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rock.x + Math.cos(rock.angle) * rock.r * 0.35, rock.y + Math.sin(rock.angle) * rock.r * 0.35,
      rock.r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fill();
    ctx.restore();
  }

  function drawShip() {
    const wasHit = impact !== null;
    if (!wasHit && state === "playing") {
      const flame = 10 + Math.random() * 8;
      trace([[ship.x - 6, ship.y + 11], [ship.x, ship.y + 13 + flame], [ship.x + 6, ship.y + 11]]);
      ctx.fillStyle = "#ffa23a";
      ctx.fill();
    }
    trace(shipPolygon());
    // Blink between red and white while the hit is being shown.
    const flash = wasHit && hitAge < 1 && Math.floor(hitAge * 8) % 2 === 0;
    ctx.fillStyle = wasHit ? (flash ? "#ffffff" : "#ff4d5e") : "#5fe0ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#eafcff";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ship.x, ship.y - 4, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#10233d";
    ctx.fill();
  }

  function drawImpact() {
    const { x, y } = impact;
    ctx.save();
    ctx.translate(x, y);
    const grow = Math.min(hitAge / 0.35, 1);

    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const d = (i % 2 ? 4 : 13) * (0.4 + 0.6 * grow);
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffdf5d";
    ctx.fill();

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 44 + (1 - grow) * 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function panel(y, height) {
    ctx.fillStyle = "rgba(12, 18, 38, 0.92)";
    ctx.strokeStyle = "#5fe0ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 230, y, 460, height, 16);
    ctx.fill();
    ctx.stroke();
  }

  function draw() {
    ctx.fillStyle = "#070b18";
    ctx.fillRect(0, 0, W, H);
    for (const star of stars) {
      ctx.fillStyle = `rgba(200, 220, 255, ${star.depth * 0.7})`;
      ctx.fillRect(star.x, star.y, star.depth * 2.2, star.depth * 2.2);
    }

    for (const rock of rocks) if (rock !== killer) drawRock(rock);
    drawShip();
    if (killer) {
      drawRock(killer);
      drawImpact();
    }

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#5fe0ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 225, 22, "#c9d6f2");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 270, 20, "#8fa0c6");
      text("Press Enter or Space to start", W / 2, 345, 28, "#ffdf5d");
    } else {
      text(`Points: ${points}`, 18, 26, 24, "#ffffff", "left");
      if (best) text(`Best: ${best}`, W - 18, 26, 20, "#8fa0c6", "right");
    }

    if (state === "over") {
      // Sits well above the ship so the collision stays visible.
      panel(80, 250);
      text("GAME OVER", W / 2, 132, 48, "#ff6b7a");
      text(`Points: ${points}`, W / 2, 196, 36, "#ffffff");
      text(`Best: ${best}`, W / 2, 238, 20, "#8fa0c6");
      text("Press Enter, Space or R to play again", W / 2, 292, 21, "#ffdf5d");
    }
  }

  const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "KeyA", "KeyD", "KeyR", "Enter", "NumpadEnter", "Space"]);

  // Some synthetic key events carry only `key`, so derive the code from it when needed.
  function keyCode(event) {
    if (event.code) return event.code;
    if (event.key === " ") return "Space";
    if (event.key.length === 1) return "Key" + event.key.toUpperCase();
    return event.key;
  }

  window.addEventListener("keydown", (event) => {
    const code = keyCode(event);
    if (!GAME_KEYS.has(code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    const confirm = code === "Enter" || code === "NumpadEnter" || code === "Space";
    if (confirm && (state === "title" || state === "over")) startRound();
    else if (code === "KeyR" && state !== "title") startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyCode(event)));
  window.addEventListener("blur", () => held.clear());

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min(Math.max(now - previous, 0) / 1000, 0.1);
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
