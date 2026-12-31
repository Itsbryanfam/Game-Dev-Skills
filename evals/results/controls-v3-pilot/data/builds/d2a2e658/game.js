(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;

  const INPUT_DELAY_MS = 400;
  const ACCEL_TIME = 1.5;
  const DECEL_TIME = 1.5;
  const MAX_SPEED = 480;

  const SHIP_Y = H - 48;
  const SHIP_HALF_W = 18;
  // Circles approximating the hull, relative to the ship centre.
  const HULL = [
    { x: 0, y: -10, r: 7 },
    { x: -9, y: 7, r: 9 },
    { x: 9, y: 7, r: 9 },
  ];
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: SHIP_Y, vx: 0 };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.6 + 0.4,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let spawnIn = 0;
  let points = 0;
  let best = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    log("points", { v });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.8;
    ship.x = W / 2;
    ship.vx = 0;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    ship.vx = 0;
    best = Math.max(best, points);
    log("hit");
    log("game_over", { points });
  }

  const CODES = {
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    Enter: "start",
    NumpadEnter: "start",
    Space: "start",
    KeyR: "restart",
  };

  function applyKey(code, down) {
    if (!down) {
      held.delete(code);
      return;
    }
    held.add(code);
    const action = CODES[code];
    if (action === "start" && state === "title") startRound();
    else if (action === "restart" && state !== "title") startRound();
  }

  // Equal-delay timers fire in order, so a tap keeps its length.
  function queueKey(code, down) {
    setTimeout(applyKey, INPUT_DELAY_MS, code, down);
  }

  const pressed = new Set();

  window.addEventListener("keydown", (ev) => {
    if (!CODES[ev.code] || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    ev.preventDefault();
    if (ev.repeat) return;
    pressed.add(ev.code);
    queueKey(ev.code, true);
  });

  window.addEventListener("keyup", (ev) => {
    if (!pressed.delete(ev.code)) return;
    ev.preventDefault();
    queueKey(ev.code, false);
  });

  // Keyups are lost while the window is unfocused.
  window.addEventListener("blur", () => {
    for (const code of pressed) queueKey(code, false);
    pressed.clear();
  });

  function direction() {
    let left = false;
    let right = false;
    for (const code of held) {
      if (CODES[code] === "left") left = true;
      if (CODES[code] === "right") right = true;
    }
    return Number(right) - Number(left);
  }

  function moveShip(dt) {
    const dir = direction();
    const target = dir * MAX_SPEED;
    // Braking (including the first half of a reversal) uses the deceleration rate.
    const braking = dir === 0 || ship.vx * dir < 0;
    const rate = MAX_SPEED / (braking ? DECEL_TIME : ACCEL_TIME);
    const goal = braking ? 0 : target;
    const change = rate * dt;
    ship.vx += Math.max(-change, Math.min(change, goal - ship.vx));
    ship.x += ship.vx * dt;

    const min = SHIP_HALF_W;
    const max = W - SHIP_HALF_W;
    if (ship.x < min || ship.x > max) {
      ship.x = Math.max(min, Math.min(max, ship.x));
      ship.vx = 0;
    }
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    const speed = Math.min(360, 150 + elapsed * 3.5) * (0.9 + Math.random() * 0.2);
    // Some rocks are aimed near the ship so that standing still is never safe.
    const aimed = Math.random() < 0.3;
    const x = aimed
      ? Math.max(r, Math.min(W - r, ship.x + (Math.random() - 0.5) * 60))
      : r + Math.random() * (W - 2 * r);
    const shape = Array.from({ length: 10 }, () => 0.78 + Math.random() * 0.3);
    rocks.push({ x, y: -r * 1.1, r, speed, shape, angle: 0, spin: Math.random() * 2 - 1 });
  }

  function collides(rock) {
    return HULL.some((c) => {
      const dx = rock.x - (ship.x + c.x);
      const dy = rock.y - (ship.y + c.y);
      const reach = rock.r * 0.88 + c.r;
      return dx * dx + dy * dy < reach * reach;
    });
  }

  function update(dt) {
    for (const s of stars) {
      s.y += s.s * 14 * dt;
      if (s.y > H) {
        s.y = 0;
        s.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    elapsed += dt;
    moveShip(dt);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.32, 1.0 - elapsed * 0.011);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.1 < H);

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
    if (rocks.some(collides)) endRound();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing" && direction() !== 0) {
      ctx.fillStyle = "#ff9d3c";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 24 + Math.random() * 7);
      ctx.lineTo(6, 14);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#6fe3ff";
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(SHIP_HALF_W, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-SHIP_HALF_W, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b7a4";
    ctx.lineWidth = 2;
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function text(str, y, size, color = "#eef2ff", x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#59628a";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 160, 72, "#6fe3ff");
      text("Dodge the falling rocks. The ship is heavy: steer early.", 240, 22);
      text("Move: \u2190 \u2192 or A D      Restart: R", 290, 22, "#aab3d6");
      text("Press Enter or Space to start", 370, 28, "#ffd166");
      return;
    }

    text(`Points ${points}`, 28, 24, "#eef2ff", 20, "left");
    text(`Best ${Math.max(best, points)}`, 28, 24, "#aab3d6", W - 20, "right");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 6, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 190, 64, "#ff5d5d");
      text(`Points: ${points}`, 270, 36);
      text("Press R to play again", 350, 28, "#ffd166");
    }
  }

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a hidden tab does not fast-forward the round.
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
