(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  // Outline relative to the ship centre; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [SHIP_HALF_W, 18], [0, 10], [-SHIP_HALF_W, 18]];
  const POINTS_PER_SECOND = 10;
  // Seconds the frozen crash stays uncovered before the game-over panel appears.
  const CRASH_HOLD = 1.6;

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  let state = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let best = 0;
  let crash = null;
  let sinceCrash = 0;
  const held = new Set();

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    points = 0;
    spawnIn = 0.6;
    crash = null;
    sinceCrash = 0;
    log("start");
    log("points", { v: 0 });
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    const fallSpeed = Math.min(190 + elapsed * 6, 540);
    const sides = 10;
    rocks.push({
      x: r + Math.random() * (W - 2 * r),
      y: -r,
      r,
      vy: fallSpeed * (0.9 + Math.random() * 0.2),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.9 + Math.random() * 0.14);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    const x = ax + t * dx;
    const y = ay + t * dy;
    return { x, y, d: Math.hypot(px - x, py - y) };
  }

  /* Returns the contact point if the rock touches the ship, otherwise null. */
  function contact(rock) {
    const px = rock.x - shipX;
    const py = rock.y - SHIP_Y;
    let inside = false;
    let nearest = { d: Infinity };
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      const c = segmentDistance(px, py, ax, ay, bx, by);
      if (c.d < nearest.d) nearest = c;
    }
    if (!inside && nearest.d > rock.r * 0.93) return null;
    return { x: shipX + nearest.x, y: SHIP_Y + nearest.y };
  }

  function update(dt) {
    if (state === "over") {
      sinceCrash += dt;
      return;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.17, 0.7 / (1 + elapsed / 25));
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    for (const rock of rocks) {
      const at = contact(rock);
      if (at) {
        state = "over";
        crash = { rock, at };
        best = Math.max(best, points);
        log("hit");
        log("game_over", { points });
        return;
      }
    }

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }
  }

  function path(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, hit) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    path(rock.shape);
    ctx.fillStyle = hit ? "#ff7a2f" : "#8d8492";
    ctx.strokeStyle = hit ? "#fff3b0" : "#c9c0cf";
    ctx.lineWidth = hit ? 4 : 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hit ? "#c2481a" : "#6b6372";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(hit) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (!hit && state === "playing") {
      ctx.fillStyle = "#ffb340";
      path([[-8, 14], [0, 28 + Math.random() * 8], [8, 14]]);
      ctx.fill();
    }
    path(SHIP_SHAPE);
    const flash = hit && sinceCrash < CRASH_HOLD && Math.floor(sinceCrash * 8) % 2 === 0;
    ctx.fillStyle = hit ? (flash ? "#ffffff" : "#ff2d55") : "#48e0ff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = hit ? 3 : 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Drawn underneath the ship and rock so the rays never hide what collided.
  function drawBurst({ x, y }) {
    const grow = Math.min(1, sinceCrash / 0.25);
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = "#ffe45c";
    ctx.lineWidth = 4;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const outer = (i % 2 ? 44 : 64) * grow;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20);
      ctx.lineTo(Math.cos(a) * (20 + outer), Math.sin(a) * (20 + outer));
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawContact({ x, y }) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function text(str, x, y, size, color = "#ffffff", align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0c1d";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#56618f";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#48e0ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 225, 24, "#c9c0cf");
      text("\u2190 \u2192 or A D to move      R to restart", W / 2, 285, 22, "#c9c0cf");
      text("Press Enter or Space to start", W / 2, 370, 30, "#ffe45c");
      drawShip(false);
      return;
    }

    if (state === "playing") {
      for (const rock of rocks) drawRock(rock, false);
      drawShip(false);
    } else {
      ctx.globalAlpha = 0.35;
      for (const rock of rocks) if (rock !== crash.rock) drawRock(rock, false);
      ctx.globalAlpha = 1;
      drawBurst(crash.at);
      drawRock(crash.rock, true);
      drawShip(true);
      drawContact(crash.at);
    }

    text(`Points: ${points}`, 20, 30, 26, "#ffffff", "left");

    // The panel sits high enough that the ship and the rock that hit it stay visible.
    if (state === "over" && sinceCrash >= CRASH_HOLD) {
      ctx.fillStyle = "rgba(20, 22, 48, 0.94)";
      ctx.strokeStyle = "#48e0ff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 230, 80, 460, 260, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 135, 48, "#ff5c7a");
      text(`Points: ${points}`, W / 2, 200, 36);
      text(`Best: ${best}`, W / 2, 242, 20, "#c9c0cf");
      text("Press R to play again", W / 2, 300, 26, "#ffe45c");
    }
  }

  function keyName(event) {
    const byCode = { ArrowLeft: "arrowleft", ArrowRight: "arrowright", KeyA: "a", KeyD: "d", KeyR: "r", Enter: "enter", NumpadEnter: "enter", Space: " " };
    return byCode[event.code] || String(event.key).toLowerCase();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = keyName(event);
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;

    const confirm = key === "enter" || key === " ";
    if (key === "r") startRound();
    else if (confirm && state === "title") startRound();
    else if (confirm && state === "over" && sinceCrash >= CRASH_HOLD) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.max(0, Math.min(0.1, (now - last) / 1000));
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
