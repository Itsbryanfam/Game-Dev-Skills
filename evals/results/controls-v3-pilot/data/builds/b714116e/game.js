(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_Y = H - 46;
  const SHIP_HALF_W = 22;
  const POINTS_PER_SECOND = 10;
  const HIT_PAUSE = 1.5;
  // Outline relative to the ship's centre; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [8, -6], [22, 14], [7, 10], [0, 16], [-7, 10], [-22, 14], [-8, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.15 ? 2 : 1,
    v: 8 + Math.random() * 28,
  }));

  const held = new Set();
  const player = { x: W / 2, y: SHIP_Y };
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let best = 0;
  let spawnIn = 0;
  let hit = null;
  let hitAge = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    hit = null;
    hitAge = 0;
    player.x = W / 2;
    log("start");
    if (points !== 0) {
      points = 0;
      log("points", { v: 0 });
    }
  }

  const fallSpeed = () => Math.min(620, 180 + elapsed * 5);
  const spawnInterval = () => Math.max(0.22, 0.85 / (1 + elapsed / 35));

  function spawnRock() {
    const r = 16 + Math.random() * 20;
    // Some rocks target the ship so that sitting still in a corner is not safe.
    let x = Math.random() < 0.25
      ? player.x + (Math.random() - 0.5) * 60
      : r + Math.random() * (W - 2 * r);
    x = Math.max(r, Math.min(W - r, x));
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.2);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    rocks.push({
      x,
      y: -r,
      r,
      shape,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      speed: fallSpeed() * (0.9 + Math.random() * 0.2),
    });
  }

  function worldShape(shape, x, y, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return shape.map(([px, py]) => [x + px * c - py * s, y + px * s + py * c]);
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

  function segmentCross(a, b, c, d) {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (den === 0) return null;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function contactPoint(rock) {
    if (Math.hypot(rock.x - player.x, rock.y - player.y) > rock.r + 27) return null;
    const ship = worldShape(SHIP_SHAPE, player.x, player.y, 0);
    const stone = worldShape(rock.shape, rock.x, rock.y, rock.angle);
    for (let i = 0; i < ship.length; i++) {
      for (let j = 0; j < stone.length; j++) {
        const p = segmentCross(ship[i], ship[(i + 1) % ship.length], stone[j], stone[(j + 1) % stone.length]);
        if (p) return p;
      }
    }
    return ship.find((p) => inside(p, stone)) || stone.find((p) => inside(p, ship)) || null;
  }

  function endRound(rock, point) {
    state = "hit";
    hit = { rock, x: point[0], y: point[1] };
    hitAge = 0;
    best = Math.max(best, points);
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    clock += dt;
    if (state === "hit") {
      hitAge += dt;
      if (hitAge >= HIT_PAUSE) state = "over";
      return;
    }
    if (state === "over") {
      hitAge += dt;
      return;
    }

    for (const star of stars) star.y = (star.y + star.v * dt) % H;
    if (state !== "playing") return;

    const dir = (isHeld("right") ? 1 : 0) - (isHeld("left") ? 1 : 0);
    player.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, player.x + dir * SHIP_SPEED * dt));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval() * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      const point = contactPoint(rock);
      if (point) {
        endRound(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function tracePolygon(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    tracePolygon(worldShape(rock.shape, rock.x, rock.y, rock.angle));
    ctx.fillStyle = struck ? "#ff8a3d" : "#8b7d73";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#fff3a0" : "#c9bbae";
    ctx.stroke();
  }

  function drawShip() {
    const struck = hit !== null;
    if (state === "playing") {
      const flame = 10 + Math.sin(clock * 40) * 4;
      tracePolygon([[player.x - 5, player.y + 13], [player.x, player.y + 14 + flame], [player.x + 5, player.y + 13]]);
      ctx.fillStyle = "#ffb13d";
      ctx.fill();
    }
    tracePolygon(worldShape(SHIP_SHAPE, player.x, player.y, 0));
    ctx.fillStyle = struck ? (hitAge < HIT_PAUSE && Math.floor(hitAge * 8) % 2 === 0 ? "#ffffff" : "#ff3355") : "#4fe3ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }

  function drawImpact() {
    const grow = Math.min(1, hitAge / 0.35);
    const { x, y } = hit;

    ctx.strokeStyle = "#ffe14d";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 20 + grow * 46, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const inner = 20 + grow * 14;
      const outer = 28 + grow * (i % 2 ? 26 : 38);
      ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    }
    ctx.stroke();
  }

  function drawContact() {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#05060f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0c1c";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6c76a8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    ctx.save();
    if (state === "hit" && hitAge < 0.3) {
      const amount = 9 * (1 - hitAge / 0.3);
      ctx.translate((Math.random() - 0.5) * amount * 2, (Math.random() - 0.5) * amount * 2);
    }
    ctx.globalAlpha = hit ? 0.35 : 1;
    for (const rock of rocks) if (!hit || rock !== hit.rock) drawRock(rock, false);
    ctx.globalAlpha = 1;
    if (hit) {
      // The burst sits behind the rock and ship so it never hides the collision.
      drawImpact();
      drawRock(hit.rock, true);
    }
    drawShip();
    if (hit) drawContact();
    ctx.restore();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#4fe3ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 232, 22, "#d8def5");
      text("Move: ← → or A / D      Restart: R", W / 2, 272, 20, "#9aa3cc");
      text("Press Enter or Space to start", W / 2, 350, 28, "#ffe14d");
      return;
    }

    text(`Points: ${points}`, 20, 30, 24, "#ffffff", "left");

    if (state === "over") {
      // The panel stays well above the ship so the crash remains visible.
      ctx.fillStyle = "rgba(5, 6, 15, 0.88)";
      ctx.fillRect(W / 2 - 230, 70, 460, 260);
      ctx.strokeStyle = "#ff3355";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 230, 70, 460, 260);
      text("GAME OVER", W / 2, 122, 52, "#ff5570");
      text(`Points: ${points}`, W / 2, 189, 36, "#ffffff");
      text(`Best this visit: ${best}`, W / 2, 232, 20, "#9aa3cc");
      text("Press R, Enter or Space to play again", W / 2, 292, 21, "#ffe14d");
    }
  }

  function action(e) {
    const key = (e.key || "").toLowerCase();
    if (e.code === "ArrowLeft" || e.code === "KeyA" || key === "arrowleft" || key === "a") return "left";
    if (e.code === "ArrowRight" || e.code === "KeyD" || key === "arrowright" || key === "d") return "right";
    if (e.code === "KeyR" || key === "r") return "restart";
    if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space" || key === "enter" || key === " ") return "confirm";
    return null;
  }

  // Held keys are tracked per physical key so releasing A does not cancel a held Left arrow.
  const keyId = (e) => e.code || (e.key || "").toLowerCase();
  const heldActions = new Map();
  function isHeld(name) {
    for (const id of held) if (heldActions.get(id) === name) return true;
    return false;
  }

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const name = action(e);
    if (!name) return;
    e.preventDefault();
    if (name === "left" || name === "right") {
      heldActions.set(keyId(e), name);
      held.add(keyId(e));
    } else if (!e.repeat) {
      if (name === "restart" || state === "title" || state === "over") startRound();
    }
  });

  window.addEventListener("keyup", (e) => held.delete(keyId(e)));
  window.addEventListener("blur", () => held.clear());

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H) || 1;
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    draw();
  }
  window.addEventListener("resize", resize);

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
