(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 488;
  const SHIP_SPEED = 430;
  const SHIP_MARGIN = 24;
  const POINTS_PER_SECOND = 10;
  // How long the collision stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;

  // Collision circles relative to the ship's position, following its drawn outline.
  const HULL = [
    { x: 0, y: -13, r: 6 },
    { x: 0, y: 1, r: 11 },
    { x: -14, y: 11, r: 7 },
    { x: 14, y: 11, r: 7 },
  ];

  const player = { x: W / 2, y: SHIP_Y };
  const held = new Set();

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;
  let impact = null;
  let sinceHit = 0;
  let clock = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 8 + Math.random() * 30,
    size: Math.random() < 0.15 ? 2 : 1,
  }));

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    impact = null;
    sinceHit = 0;
    player.x = W / 2;
    telemetry("start");
    setPoints(0);
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    // Some rocks are aimed at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? player.x : r + Math.random() * (W - 2 * r);
    const base = Math.min(170 + elapsed * 5, 520);
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      vy: base * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
      shape: Array.from({ length: sides }, () => 0.88 + Math.random() * 0.18),
    });
  }

  function findContact(rock) {
    for (const part of HULL) {
      const cx = player.x + part.x;
      const cy = player.y + part.y;
      const dx = rock.x - cx;
      const dy = rock.y - cy;
      const reach = part.r + rock.r * 0.94;
      const dist = Math.hypot(dx, dy);
      if (dist < reach) {
        const t = dist ? Math.min(part.r / dist, 1) : 0;
        return { x: cx + dx * t, y: cy + dy * t, rock };
      }
    }
    return null;
  }

  function endRound(contact) {
    state = "hit";
    impact = contact;
    sinceHit = 0;
    telemetry("hit");
    telemetry("game_over", { points });
  }

  function update(dt) {
    clock += dt;

    if (state === "hit") {
      sinceHit += dt;
      if (sinceHit >= HIT_HOLD) state = "over";
      return;
    }
    if (state === "over") {
      sinceHit += dt;
      return;
    }

    for (const s of stars) {
      s.y = (s.y + s.speed * dt) % H;
    }
    if (state !== "playing") return;

    elapsed += dt;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    player.x += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    player.x = Math.max(SHIP_MARGIN, Math.min(W - SHIP_MARGIN, player.x));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.8 / (1 + elapsed / 30));
    }

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    for (const rock of rocks) {
      const contact = findContact(rock);
      if (contact) {
        endRound(contact);
        return;
      }
    }

    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function text(str, x, y, size, color, weight = "bold") {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawBackground() {
    ctx.fillStyle = "#0b0f1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8c96bd";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = struck ? "#d9693f" : "#8a7867";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffe066" : "#c4b09a";
    ctx.stroke();
    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(player.x, player.y);

    if (state === "playing") {
      ctx.fillStyle = "#ffab3d";
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 24 + Math.sin(clock * 40) * 4);
      ctx.lineTo(6, 13);
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(10, 2);
    ctx.lineTo(22, 16);
    ctx.lineTo(7, 13);
    ctx.lineTo(-7, 13);
    ctx.lineTo(-22, 16);
    ctx.lineTo(-10, 2);
    ctx.closePath();
    ctx.fillStyle = struck ? (Math.floor(sinceHit * 8) % 2 ? "#ff3b3b" : "#ffffff") : "#5ee1ff";
    if (state === "over") ctx.fillStyle = "#ff5a5a";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    ctx.fillStyle = "#14324a";
    ctx.beginPath();
    ctx.arc(0, -1, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y } = impact;
    const burst = Math.min(sinceHit / 0.25, 1);

    ctx.save();
    ctx.translate(x, y);

    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 11 * burst, Math.sin(a) * 11 * burst);
      ctx.lineTo(Math.cos(a) * 21 * burst, Math.sin(a) * 21 * burst);
      ctx.stroke();
    }
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const pulse = (sinceHit % 0.7) / 0.7;
    ctx.strokeStyle = `rgba(255, 80, 80, ${1 - pulse})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 30 + pulse * 55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function render() {
    drawBackground();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 240, 22, "#b9c2e6", "normal");
      text("Move: \u2190 \u2192 or A / D     Restart: R", W / 2, 285, 20, "#b9c2e6", "normal");
      text("Press Enter or Space to start", W / 2, 360, 28, "#ffe066");
      drawShip(false);
      return;
    }

    const struckRock = impact && impact.rock;
    for (const rock of rocks) {
      if (rock !== struckRock) drawRock(rock, false);
    }

    // Everything but the collision is dimmed, so the hit stands out.
    if (impact) {
      ctx.fillStyle = `rgba(4, 6, 14, ${Math.min(sinceHit / 0.2, 1) * 0.6})`;
      ctx.fillRect(0, 0, W, H);
      drawRock(struckRock, true);
    }

    drawShip(Boolean(impact));
    if (impact) drawImpact();

    if (state === "playing") {
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`Points: ${points}`, 16, 14);
    }

    // The panel sits high enough to leave the ship and the rock that hit it in view.
    if (state === "over") {
      ctx.globalAlpha = Math.min((sinceHit - HIT_HOLD) / 0.3, 1);
      ctx.fillStyle = "rgba(20, 26, 52, 0.95)";
      ctx.strokeStyle = "#5a68a8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(270, 90, 420, 250, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 142, 48, "#ff6b6b");
      text("Points", W / 2, 196, 20, "#b9c2e6", "normal");
      text(String(points), W / 2, 242, 56, "#ffffff");
      text("Press R to play again", W / 2, 305, 22, "#ffe066");
      ctx.globalAlpha = 1;
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;

    if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(code)) {
      event.preventDefault();
      held.add(code);
    } else if (code === "Enter" || code === "NumpadEnter" || code === "Space") {
      event.preventDefault();
      if (state === "title" && !event.repeat) startRound();
    } else if (code === "KeyR" && state !== "title" && !event.repeat) {
      startRound();
    }
  });

  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = null;
  let pending = 0;
  function frame(now) {
    if (last !== null) pending += Math.min((now - last) / 1000, 0.1);
    last = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
