(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 496;
  const SHIP_SPEED = 430;
  const SHIP_HALF = 22;
  const SHIP_SHAPE = [[0, -24], [9, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-9, -6]];
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen collision stays uncovered before the game-over panel.
  const HIT_HOLD = 1.6;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let hitAge = 0;
  let killer = null;
  let contact = null;
  let clock = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
    speed: 8 + Math.random() * 30,
  }));

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    hitAge = 0;
    killer = null;
    contact = null;
    ship.x = W / 2;
    log("start");
    if (points !== 0) {
      points = 0;
      log("points", { v: 0 });
    }
  }

  function spawnRock() {
    const r = 16 + Math.random() * 20;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? ship.x : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const d = r * (0.8 + Math.random() * 0.25);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
    const speed = Math.min(170 + elapsed * 5, 520) * (0.85 + Math.random() * 0.3);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r,
      shape,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function worldShip() {
    return SHIP_SHAPE.map(([x, y]) => [ship.x + x, ship.y + y]);
  }

  function worldRock(rock) {
    const c = Math.cos(rock.angle);
    const s = Math.sin(rock.angle);
    return rock.shape.map(([x, y]) => [rock.x + x * c - y * s, rock.y + x * s + y * c]);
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

  // Returns the point of contact between the drawn outlines, or null.
  function collide(a, b) {
    const points = [];
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        const p = crossing(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
        if (p) points.push(p);
      }
    }
    if (!points.length) return inside(a[0], b) ? a[0] : null;
    return [
      points.reduce((sum, p) => sum + p[0], 0) / points.length,
      points.reduce((sum, p) => sum + p[1], 0) / points.length,
    ];
  }

  function update(dt) {
    clock += dt;
    if (state === "hit") {
      hitAge += dt;
      if (hitAge >= HIT_HOLD) state = "over";
      return;
    }
    if (state === "over") {
      hitAge += dt;
      return;
    }
    for (const star of stars) star.y = (star.y + star.speed * dt) % H;
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.min(W - SHIP_HALF, Math.max(SHIP_HALF, ship.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 / (1 + elapsed / 30)) * (0.75 + Math.random() * 0.5);
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    const hull = worldShip();
    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (Math.abs(rock.x - ship.x) > rock.r * 1.1 + SHIP_HALF) continue;
      const at = collide(hull, worldRock(rock));
      if (at) {
        state = "hit";
        killer = rock;
        contact = at;
        hitAge = 0;
        log("hit");
        log("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);
  }

  function path(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawShip(hit) {
    if (state === "playing") {
      const flame = 10 + Math.sin(clock * 40) * 4;
      path([[ship.x - 6, ship.y + 12], [ship.x, ship.y + 16 + flame], [ship.x + 6, ship.y + 12]]);
      ctx.fillStyle = "#ffb02e";
      ctx.fill();
    }
    path(worldShip());
    ctx.fillStyle = hit ? "#ffffff" : "#4fe3ff";
    ctx.fill();
    ctx.lineWidth = hit ? 3 : 2;
    ctx.strokeStyle = hit ? "#ff3355" : "#d5f8ff";
    ctx.stroke();
    ctx.fillStyle = "#0b3a55";
    ctx.beginPath();
    ctx.ellipse(ship.x, ship.y - 3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock, hit) {
    path(worldRock(rock));
    ctx.fillStyle = hit ? "#e8552f" : "#8a7f78";
    ctx.fill();
    ctx.lineWidth = hit ? 4 : 2;
    ctx.strokeStyle = hit ? "#ffe066" : "#c9beb4";
    ctx.stroke();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawImpact() {
    const [x, y] = contact;
    const grow = Math.min(1, hitAge / 0.35);

    ctx.fillStyle = "rgba(3, 4, 10, 0.55)";
    ctx.fillRect(0, 0, W, H);
    drawShip(true);
    drawRock(killer, true);

    ctx.strokeStyle = "#ff3355";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 30 + grow * 44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.moveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8);
      ctx.lineTo(x + Math.cos(a) * (14 + grow * 12), y + Math.sin(a) * (14 + grow * 12));
    }
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();

    if (hitAge < 0.12) {
      ctx.fillStyle = `rgba(255, 80, 80, ${0.35 * (1 - hitAge / 0.12)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function render() {
    ctx.fillStyle = "#080b18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#59658a";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#4fe3ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 225, 22, "#c3cbe6");
      text("Move: \u2190 \u2192  or  A D        Restart: R", W / 2, 275, 20, "#8f99bd");
      text("Press Enter or Space to start", W / 2, 355, 28, "#ffe066");
      drawShip(false);
      return;
    }

    for (const rock of rocks) drawRock(rock, false);

    if (state === "playing") {
      drawShip(false);
      text(`Points ${points}`, 20, 30, 26, "#ffffff", "left");
      return;
    }

    drawImpact();
    text(`Points ${points}`, 20, 30, 26, "#ffffff", "left");

    if (state === "over") {
      // Kept high on the screen so the collision below stays visible.
      ctx.fillStyle = "rgba(14, 19, 40, 0.94)";
      ctx.strokeStyle = "#4fe3ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 210, 90, 420, 250, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 138, 48, "#ff5c75");
      text("Points", W / 2, 188, 20, "#8f99bd");
      text(String(points), W / 2, 236, 60, "#ffffff");
      text("Press R to play again", W / 2, 304, 24, "#ffe066");
    }
  }

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = `${W * scale}px`;
    canvas.style.height = `${H * scale}px`;
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(code)) {
      held.add(code);
    } else if (code === "KeyR") {
      if (!event.repeat) startRound();
    } else if (code === "Enter" || code === "NumpadEnter" || code === "Space") {
      if (state === "title" && !event.repeat) startRound();
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());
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
    render();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
