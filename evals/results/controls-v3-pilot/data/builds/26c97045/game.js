(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 430;
  const SHIP_MARGIN = 24;
  const POINTS_PER_SECOND = 10;
  // The game-over panel waits this long so the player can see what hit them.
  const HIT_HOLD = 1.8;
  // Circles approximating the drawn ship, relative to its centre.
  const HULL = [
    { x: 0, y: -13, r: 6 },
    { x: 0, y: 1, r: 10 },
    { x: -13, y: 10, r: 7 },
    { x: 13, y: 10, r: 7 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const held = new Set();

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.8 + 0.4,
  }));

  let state = "title"; // title | playing | hit | over
  let shipX = W / 2;
  let rocks = [];
  let debris = [];
  let time = 0;
  let spawnIn = 0;
  let points = 0;
  let hitAge = 0;
  let killer = null;
  let impact = null;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function start() {
    state = "playing";
    shipX = W / 2;
    rocks = [];
    debris = [];
    time = 0;
    spawnIn = 0.6;
    points = 0;
    hitAge = 0;
    killer = null;
    impact = null;
    log("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    // Some rocks aim at the ship so that standing still is never safe.
    const x = Math.random() < 0.25 ? shipX : r + Math.random() * (W - 2 * r);
    const speed = Math.min(170 + time * 5, 520) * (0.85 + Math.random() * 0.3);
    const shape = Array.from({ length: 11 }, () => 0.86 + Math.random() * 0.22);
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

  function collision(rock) {
    for (const c of HULL) {
      const cx = shipX + c.x;
      const cy = SHIP_Y + c.y;
      const dx = cx - rock.x;
      const dy = cy - rock.y;
      const d = Math.hypot(dx, dy);
      if (d < c.r + rock.r * 0.94) {
        const k = d ? Math.min(1, (rock.r * 0.94) / d) : 0;
        return { x: rock.x + dx * k, y: rock.y + dy * k };
      }
    }
    return null;
  }

  function hit(rock, point) {
    state = "hit";
    killer = rock;
    impact = point;
    hitAge = 0;
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      debris.push({
        x: point.x,
        y: point.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: 0.5 + Math.random() * 0.8,
        color: Math.random() < 0.5 ? "#ffd166" : "#ff5d5d",
      });
    }
    log("hit");
    log("game_over", { points });
  }

  function update(dt) {
    if (state === "hit" || state === "over") {
      hitAge += dt;
      if (state === "hit" && hitAge >= HIT_HOLD) state = "over";
      for (const p of debris) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
      }
      debris = debris.filter((p) => p.life > 0);
      return;
    }

    const drift = state === "title" ? 12 : 30;
    for (const s of stars) {
      s.y = (s.y + s.s * drift * dt) % H;
    }
    if (state !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (right - left) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_MARGIN, Math.min(W - SHIP_MARGIN, shipX));

    time += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn = Math.max(0.2, 0.8 - time * 0.01);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    const total = Math.floor(time * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      log("points", { v: points });
    }

    for (const rock of rocks) {
      const point = collision(rock);
      if (point) {
        hit(rock, point);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
  }

  function drawRock(rock, deadly) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = deadly ? "#c2452f" : "#8b7d72";
    ctx.fill();
    ctx.lineWidth = deadly ? 4 : 2;
    ctx.strokeStyle = deadly ? "#ffe08a" : "#c4b5a5";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.3, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(damaged) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(6, 14);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(9, -2);
    ctx.lineTo(22, 16);
    ctx.lineTo(7, 12);
    ctx.lineTo(0, 16);
    ctx.lineTo(-7, 12);
    ctx.lineTo(-22, 16);
    ctx.lineTo(-9, -2);
    ctx.closePath();
    // Blinks between two bright colours so the ship never disappears.
    const blink = damaged && hitAge < HIT_HOLD && Math.floor(hitAge * 8) % 2 === 0;
    ctx.fillStyle = damaged ? (blink ? "#ffffff" : "#ff5d5d") : "#5ee7ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#10304a";
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(str, x, y, size, color, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawImpact() {
    const pulse = (Math.sin(hitAge * 9) + 1) / 2;
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(impact.x, impact.y, 14 + pulse * 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(impact.x + Math.cos(a) * 30, impact.y + Math.sin(a) * 30);
      ctx.lineTo(impact.x + Math.cos(a) * 42, impact.y + Math.sin(a) * 42);
      ctx.stroke();
    }
    for (const p of debris) {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    const labelX = Math.max(60, Math.min(W - 60, impact.x));
    const labelY = Math.min(killer.y - killer.r, SHIP_Y - 22) - 34;
    text("HIT!", labelX, labelY, 34, "#ffe08a");
  }

  function draw() {
    const dead = state === "hit" || state === "over";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0a0d1f";
    ctx.fillRect(0, 0, W, H);

    if (state === "hit" && hitAge < 0.35) {
      const shake = (0.35 - hitAge) * 24;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    ctx.fillStyle = "#6c759e";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);

    for (const rock of rocks) {
      if (rock === killer) continue;
      ctx.globalAlpha = dead ? 0.3 : 1;
      drawRock(rock, false);
    }
    ctx.globalAlpha = 1;

    if (state !== "title") {
      drawShip(dead);
      if (dead) {
        drawRock(killer, true);
        drawImpact();
        // Redrawn on top so neither the rock nor the hit marker hides the ship.
        ctx.globalAlpha = 0.7;
        drawShip(true);
        ctx.globalAlpha = 1;
      }
      text(`Points: ${points}`, 20, 28, 24, "#ffffff", "left");
    }

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#5ee7ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 24, "#d5d9ee");
      text("Move: Left / Right or A / D     Restart: R", W / 2, 292, 20, "#9aa1c4");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffe08a");
      drawShip(false);
    }

    if (state === "over") {
      // Kept to the upper screen, clear of the ship and the rock that hit it.
      ctx.fillStyle = "rgba(5,6,15,0.88)";
      ctx.fillRect(W / 2 - 220, 80, 440, 220);
      ctx.strokeStyle = "#5ee7ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 80, 440, 220);
      text("GAME OVER", W / 2, 130, 48, "#ff7b7b");
      text(`Points: ${points}`, W / 2, 195, 32, "#ffffff");
      text("Press R to play again", W / 2, 255, 24, "#ffe08a");
    }
  }

  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(e.code)) e.preventDefault();
    held.add(e.code);
    if (e.repeat) return;
    if (e.code === "KeyR") start();
    else if (state === "title" && ["Enter", "NumpadEnter", "Space"].includes(e.code)) start();
  });
  window.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so that returning to a hidden tab does not skip the game ahead.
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
