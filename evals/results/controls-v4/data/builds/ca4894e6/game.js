(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const STEPS_PER_POINT = 12;
  const SHIP_SPEED = 440;
  const SHIP_HALF_WIDTH = 20;
  const SHIP_Y = H - 46;
  // Circles [dx, dy, radius] that hug the drawn hull, so near misses stay misses.
  const SHIP_HITBOX = [[0, -12, 5], [0, 0, 9], [-11, 9, 7], [11, 9, 7]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    depth: 0.25 + Math.random() * 0.75,
  }));

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  let state = "title";
  let rocks = [];
  let steps = 0;
  let points = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let overFor = 0;
  let clock = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    rocks = [];
    steps = 0;
    points = 0;
    spawnIn = 0.5;
    spawnCount = 0;
    player.x = W / 2;
    telemetry("start");
  }

  function endRound() {
    state = "over";
    overFor = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  const fallSpeed = (t) => Math.min(190 + t * 6, 640);
  const spawnInterval = (t) => Math.max(0.75 / (1 + t * 0.035), 0.17);

  function spawnRock(t) {
    const r = 14 + Math.random() * 22;
    spawnCount += 1;
    // Every fourth rock is aimed at the ship so that sitting still is never safe.
    const aimed = spawnCount % 4 === 0;
    const x = aimed ? player.x : Math.random() * W;
    rocks.push({
      x: Math.min(Math.max(x, r), W - r),
      y: -r * 1.2,
      r,
      vy: fallSpeed(t) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: 10 }, () => 0.82 + Math.random() * 0.28),
    });
  }

  function touchesShip(rock) {
    return SHIP_HITBOX.some(([dx, dy, radius]) =>
      Math.hypot(rock.x - player.x - dx, rock.y - player.y - dy) < radius + rock.r * 0.9);
  }

  function update(dt) {
    clock += dt;
    if (state === "over") {
      overFor += dt;
      return;
    }
    for (const star of stars) {
      star.y = (star.y + star.depth * 40 * dt) % H;
    }
    if (state !== "playing") return;

    steps += 1;
    const t = steps * dt;
    const earned = Math.floor(steps / STEPS_PER_POINT);
    if (earned !== points) {
      points = earned;
      telemetry("points", { v: points });
    }

    const dir = (isHeld("right") ? 1 : 0) - (isHeld("left") ? 1 : 0);
    player.x = Math.min(Math.max(player.x + dir * SHIP_SPEED * dt, SHIP_HALF_WIDTH), W - SHIP_HALF_WIDTH);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock(t);
      spawnIn += spawnInterval(t) * (0.7 + Math.random() * 0.6);
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    if (rocks.some(touchesShip)) endRound();
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (state !== "over") {
      const flame = 10 + Math.sin(clock * 40) * 4;
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.moveTo(-6, 11);
      ctx.lineTo(0, 14 + flame);
      ctx.lineTo(6, 11);
      ctx.fill();
    }

    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee6ff";
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(20, 16);
    ctx.lineTo(0, 9);
    ctx.lineTo(-20, 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#05070f";
    ctx.beginPath();
    ctx.arc(0, -1, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((scale, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * scale, Math.sin(a) * rock.r * scale);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#d3bfa8";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6c5d51";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, W, H);
    for (const star of stars) {
      ctx.fillStyle = `rgba(190, 210, 255, ${star.depth * 0.7})`;
      ctx.fillRect(star.x, star.y, 2, 2);
    }

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 240, 20, "#aab6d6");
      text("Move: \u2190 \u2192 or A D      Restart: R", W / 2, 290, 20, "#aab6d6");
      text("Press Enter or Space to start", W / 2, 370, 26, "#5ee6ff");
    } else if (state === "playing") {
      text(`POINTS ${points}`, 20, 30, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 180, 64, "#ff5d5d");
      text(`Points: ${points}`, W / 2, 265, 36, "#ffffff");
      text("Press R, Enter or Space to play again", W / 2, 350, 22, "#5ee6ff");
    }
  }

  const KEYS = {
    ArrowLeft: "left", KeyA: "left", a: "left", A: "left",
    ArrowRight: "right", KeyD: "right", d: "right", D: "right",
    KeyR: "restart", r: "restart", R: "restart",
    Enter: "confirm", NumpadEnter: "confirm", Space: "confirm", " ": "confirm",
  };
  const keyName = (event) => event.code || event.key;
  const isHeld = (action) => [...held].some((name) => KEYS[name] === action);

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = KEYS[keyName(event)];
    if (!action) return;
    event.preventDefault();
    held.add(keyName(event));
    if (event.repeat) return;

    if (action === "restart") {
      startRound();
    } else if (action === "confirm") {
      // The pause stops a key mashed at the moment of impact from skipping the score.
      if (state === "title" || (state === "over" && overFor > 0.5)) startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(keyName(event)));
  window.addEventListener("blur", () => held.clear());

  let last = null;
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or hidden tab resumes where it was instead of jumping ahead.
    if (last !== null) pending += Math.min((now - last) / 1000, 0.1);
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
