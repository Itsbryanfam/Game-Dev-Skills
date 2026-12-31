(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_Y = H - 42;
  const SHIP_HALF_W = 22;
  const SHIP_SHAPE = [[0, -24], [9, -6], [22, 14], [8, 10], [-8, 10], [-22, 14], [-9, -6]];
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen collision stays uncovered before the game-over text appears.
  const HIT_HOLD = 1.6;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 28,
  }));

  let state = "title"; // title | playing | hit | over
  let shipX = W / 2;
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnTimer = 0;
  let hitTime = 0;
  let hitRock = null;
  let impact = null;
  const held = new Set();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    points = 0;
    elapsed = 0;
    spawnTimer = 0.6;
    hitTime = 0;
    hitRock = null;
    impact = null;
    telemetry("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 26;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.25);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    // Some rocks aim at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? shipX : Math.random() * W;
    const speed = Math.min(620, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r - 4,
      r,
      shape,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function worldPoints(shape, x, y, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return shape.map(([px, py]) => [x + px * c - py * s, y + px * s + py * c]);
  }

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function inside([x, y], poly) {
    let result = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
    }
    return result;
  }

  // Tests the drawn outlines, so a hit always shows the two shapes touching.
  function contact(ship, rock) {
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < rock.length; j++) {
        const p = segmentCross(ship[i], ship[(i + 1) % ship.length], rock[j], rock[(j + 1) % rock.length]);
        if (p) return p;
      }
    }
    return ship.find((p) => inside(p, rock)) || rock.find((p) => inside(p, ship)) || null;
  }

  function update(dt) {
    if (state === "hit" || state === "over") {
      hitTime += dt;
      if (state === "hit" && hitTime >= HIT_HOLD) state = "over";
      return;
    }

    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_W + 2, Math.min(W - SHIP_HALF_W - 2, shipX));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.2, 0.75 - elapsed * 0.009);
    }

    const ship = worldPoints(SHIP_SHAPE, shipX, SHIP_Y, 0);
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - shipX) > rock.r * 1.1 + SHIP_HALF_W) continue;
      const at = contact(ship, worldPoints(rock.shape, rock.x, rock.y, rock.angle));
      if (at) {
        state = "hit";
        hitRock = rock;
        impact = at;
        telemetry("hit");
        telemetry("game_over", { points });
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

  function tracePolygon(pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function fillPolygon(pts, fill, stroke, width) {
    tracePolygon(pts);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawRock(rock) {
    const pts = worldPoints(rock.shape, rock.x, rock.y, rock.angle);
    if (rock === hitRock) {
      ctx.save();
      ctx.shadowColor = "#ff3b30";
      ctx.shadowBlur = 24;
      fillPolygon(pts, "#c2503a", "#ffd0c2", 4);
      ctx.restore();
    } else {
      ctx.globalAlpha = hitRock ? 0.35 : 1;
      fillPolygon(pts, "#7d6b5d", "#c4b2a1", 2);
      ctx.globalAlpha = 1;
    }
  }

  function drawShip() {
    const struck = state === "hit" || state === "over";
    if (state === "playing") {
      const flame = 10 + Math.random() * 8;
      fillPolygon(
        [[shipX - 6, SHIP_Y + 10], [shipX, SHIP_Y + 10 + flame], [shipX + 6, SHIP_Y + 10]],
        "#ffb340", "#ff7a1a", 1,
      );
    }
    const flash = struck && hitTime < HIT_HOLD && Math.floor(hitTime * 8) % 2 === 0;
    fillPolygon(
      worldPoints(SHIP_SHAPE, shipX, SHIP_Y, 0),
      flash ? "#ffffff" : struck ? "#ff6b5e" : "#5ad1ff",
      struck ? "#ffffff" : "#d8f5ff",
      struck ? 3 : 2,
    );
  }

  function drawImpact() {
    const [x, y] = impact;
    ctx.save();
    // Rays and ring stay outside the contact point so both shapes remain readable.
    const burst = Math.min(1, hitTime / 0.25);
    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 4;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 62, y + Math.sin(a) * 62);
      ctx.lineTo(x + Math.cos(a) * (68 + 18 * burst), y + Math.sin(a) * (68 + 18 * burst));
      ctx.stroke();
    }
    ctx.strokeStyle = "#ff3b30";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 48 + (hitTime < HIT_HOLD ? 8 * Math.sin(hitTime * 10) : 0), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8793b8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    for (const rock of rocks) if (rock !== hitRock) drawRock(rock);
    if (hitRock) drawRock(hitRock);
    drawShip();
    if (impact) drawImpact();

    if (state === "title") {
      text("ROCK DODGE", 160, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", 235, 24, "#b9c4e6");
      text("Move with ← → or A D    Restart with R", 285, 20, "#b9c4e6");
      text("Press Enter or Space to start", 370, 28, "#ffe066");
      return;
    }

    text(`Points: ${points}`, 28, 24, "#ffffff", 20, "left");

    // Sits in the upper half, clear of the ship and the rock that struck it.
    if (state === "over") {
      ctx.fillStyle = "rgba(5, 8, 18, 0.88)";
      ctx.fillRect(230, 90, 500, 230);
      ctx.strokeStyle = "#ff6b5e";
      ctx.lineWidth = 2;
      ctx.strokeRect(230, 90, 500, 230);
      text("GAME OVER", 145, 52, "#ff6b5e");
      text(`Points: ${points}`, 215, 36, "#ffffff");
      text("Press R to play again", 278, 24, "#ffe066");
    }
  }

  function keyName(event) {
    const byCode = { KeyA: "a", KeyD: "d", KeyR: "r", Space: " " };
    return byCode[event.code] || String(event.key).toLowerCase();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r" || (state === "title" && (key === "enter" || key === " "))) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let accumulator = 0;
  function frame(now) {
    accumulator += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
