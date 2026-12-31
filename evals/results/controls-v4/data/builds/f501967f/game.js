(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_MARGIN = 22;
  const POINTS_PER_SECOND = 10;
  // How long the collision stays on screen with nothing drawn over it.
  const IMPACT_SECONDS = 1.6;

  // Circles that trace the drawn ship, relative to its centre.
  const HULL = [
    { x: 0, y: -13, r: 6 },
    { x: 0, y: -2, r: 10 },
    { x: -12, y: 9, r: 8 },
    { x: 12, y: 9, r: 8 },
    { x: 0, y: 7, r: 10 },
  ];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const ship = { x: W / 2, y: SHIP_Y };
  const held = new Set();
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() * 1.8 + 0.4,
  }));

  let state = "title";
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let spawned = 0;
  let impact = null;
  let impactAge = 0;

  window.getPlayer = () => ({ x: ship.x, y: ship.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(v) {
    if (v === points) return;
    points = v;
    telemetry("points", { v });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.5;
    spawned = 0;
    impact = null;
    impactAge = 0;
    ship.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    spawned += 1;
    // Every fourth rock is aimed at the ship, so sitting still is never safe.
    const x = spawned % 4 === 0 ? ship.x : r + Math.random() * (W - 2 * r);
    const speed = Math.min(560, 170 + elapsed * 6) * (0.9 + Math.random() * 0.2);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.86 + Math.random() * 0.18),
    });
  }

  function findHit(rock) {
    for (const c of HULL) {
      const cx = ship.x + c.x;
      const cy = ship.y + c.y;
      const dx = rock.x - cx;
      const dy = rock.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < c.r + rock.r * 0.92) {
        const k = d ? c.r / d : 0;
        return { rock, x: cx + dx * k, y: cy + dy * k };
      }
    }
    return null;
  }

  function endRound(hit) {
    state = "impact";
    impact = hit;
    impactAge = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    if (state === "impact") {
      impactAge += dt;
      if (impactAge >= IMPACT_SECONDS) state = "over";
      return;
    }
    if (state === "over") {
      impactAge += dt;
      return;
    }

    for (const star of stars) {
      star.y += star.s * 22 * dt;
      if (star.y > H) star.y -= H;
    }
    if (state !== "playing") return;

    const left = held.has("arrowleft") || held.has("a");
    const right = held.has("arrowright") || held.has("d");
    ship.x += (right - left) * SHIP_SPEED * dt;
    ship.x = Math.max(SHIP_MARGIN, Math.min(W - SHIP_MARGIN, ship.x));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.85 - elapsed * 0.011);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    for (const rock of rocks) {
      const hit = findHit(rock);
      if (hit) {
        endRound(hit);
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function rockPath(rock) {
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = rock.angle + (i / rock.shape.length) * Math.PI * 2;
      const x = rock.x + Math.cos(a) * rock.r * k;
      const y = rock.y + Math.sin(a) * rock.r * k;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }

  function drawRock(rock, isKiller) {
    rockPath(rock);
    ctx.fillStyle = isKiller ? "#ff5a3c" : "#8d8478";
    ctx.fill();
    ctx.lineWidth = isKiller ? 4 : 2;
    ctx.strokeStyle = isKiller ? "#fff" : "#c9bfae";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.beginPath();
    ctx.arc(
      rock.x + Math.cos(rock.angle) * rock.r * 0.35,
      rock.y + Math.sin(rock.angle) * rock.r * 0.35,
      rock.r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawShip(isHit) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb13b";
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(0, 24 + Math.random() * 8);
      ctx.lineTo(6, 14);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(20, 16);
    ctx.lineTo(0, 10);
    ctx.lineTo(-20, 16);
    ctx.closePath();
    const flashOn = isHit && impactAge < IMPACT_SECONDS && Math.floor(impactAge * 8) % 2 === 0;
    ctx.fillStyle = isHit ? (flashOn ? "#fff" : "#ffd23f") : "#4fd8ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isHit ? "#ff2d55" : "#e8fbff";
    ctx.stroke();
    ctx.restore();
  }

  // Drawn behind the ship and the killer rock so that both stay readable.
  function drawImpact() {
    const { x, y, rock } = impact;
    const burst = Math.min(1, impactAge / 0.35);

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = "#ffd23f";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26;
      const inner = 16 + burst * 18;
      const outer = inner + 16 + (i % 2) * 12;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = "#ff2d55";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc((ship.x + rock.x) / 2, (ship.y + rock.y) / 2, 76 + (1 - burst) * 90, 0, Math.PI * 2);
    ctx.stroke();
  }

  function text(value, y, size, color = "#fff", weight = "bold") {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, W / 2, y);
  }

  function draw() {
    ctx.fillStyle = "#0b0e22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#6b7199";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      drawShip(false);
      text("ROCK DODGE", 160, 72, "#ffd23f");
      text("Dodge the falling rocks. Survive to score.", 235, 22, "#c9d1ff", "normal");
      text("Move: \u2190 \u2192 or A / D      Restart: R", 290, 20, "#c9d1ff", "normal");
      text("Press Enter or Space to start", 360, 28);
      return;
    }

    const killer = impact && impact.rock;
    ctx.globalAlpha = killer ? 0.35 : 1;
    for (const rock of rocks) if (rock !== killer) drawRock(rock, false);
    ctx.globalAlpha = 1;
    if (impact) {
      drawImpact();
      drawRock(killer, true);
    }
    drawShip(Boolean(impact));
    if (impact) {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(impact.x, impact.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (state !== "over") {
      ctx.fillStyle = "#fff";
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`Points ${points}`, 18, 14);
      return;
    }

    // The panel stays high enough to leave the ship and the rock uncovered.
    ctx.fillStyle = "rgba(5,6,15,0.9)";
    ctx.fillRect(270, 90, 420, 230);
    ctx.strokeStyle = "#ff2d55";
    ctx.lineWidth = 2;
    ctx.strokeRect(270, 90, 420, 230);
    text("GAME OVER", 140, 46, "#ff5a7a");
    text(`Points: ${points}`, 210, 36, "#ffd23f");
    text("Press R to play again", 275, 24);
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", " ", "enter"].includes(key)) event.preventDefault();
    held.add(key);
    if (event.repeat) return;
    if (key === "r") startRound();
    else if (state === "title" && (key === "enter" || key === " ")) startRound();
  });
  window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or hidden tab does not fast-forward rocks into the ship.
    pending += Math.min(0.1, (now - last) / 1000);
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
