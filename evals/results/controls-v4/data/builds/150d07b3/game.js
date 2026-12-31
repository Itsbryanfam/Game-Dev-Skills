(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 492;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // How long the frozen hit is shown with nothing over it.
  const HIT_HOLD = 1.6;
  const SHIP_SHAPE = [[0, -24], [9, -6], [22, 12], [8, 10], [0, 16], [-8, 10], [-22, 12], [-9, -6]];

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.15 ? 2 : 1,
    speed: 8 + Math.random() * 26,
  }));

  const held = new Set();
  let phase = "title";
  let shipX = W / 2;
  let rocks = [];
  let points = 0;
  let elapsed = 0;
  let spawnIn = 0;
  let spawnCount = 0;
  let hit = null;
  let sinceHit = 0;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    phase = "playing";
    shipX = W / 2;
    rocks = [];
    points = 0;
    elapsed = 0;
    spawnIn = 0.6;
    spawnCount = 0;
    hit = null;
    sinceHit = 0;
    telemetry("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 24;
    spawnCount += 1;
    // Every fourth rock is aimed at the ship so that sitting still never stays safe.
    const x = spawnCount % 4 === 0 ? shipX : Math.random() * W;
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      const radius = r * (0.82 + Math.random() * 0.22);
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    });
    const baseSpeed = Math.min(580, 170 + elapsed * 5);
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      shape,
      speed: baseSpeed * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.4,
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return { x: ax + t * dx, y: ay + t * dy, d: Math.hypot(px - ax - t * dx, py - ay - t * dy) };
  }

  // Returns the point of contact between a rock and the ship outline, or null.
  function contact(rock) {
    const radius = rock.r * 0.9;
    if (Math.abs(rock.x - shipX) > radius + SHIP_HALF_WIDTH || Math.abs(rock.y - SHIP_Y) > radius + 24) return null;
    let inside = false;
    let nearest = null;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const ax = shipX + SHIP_SHAPE[i][0];
      const ay = SHIP_Y + SHIP_SHAPE[i][1];
      const bx = shipX + SHIP_SHAPE[j][0];
      const by = SHIP_Y + SHIP_SHAPE[j][1];
      if ((ay > rock.y) !== (by > rock.y) && rock.x < ((bx - ax) * (rock.y - ay)) / (by - ay) + ax) inside = !inside;
      const c = distanceToSegment(rock.x, rock.y, ax, ay, bx, by);
      if (!nearest || c.d < nearest.d) nearest = c;
    }
    return inside || nearest.d <= radius ? { x: nearest.x, y: nearest.y } : null;
  }

  function update(dt) {
    if (phase === "hit" || phase === "over") {
      sinceHit += dt;
      if (phase === "hit" && sinceHit >= HIT_HOLD) phase = "over";
      return;
    }

    for (const star of stars) star.y = (star.y + star.speed * dt) % H;
    if (phase !== "playing") return;

    const left = held.has("ArrowLeft") || held.has("KeyA");
    const right = held.has("ArrowRight") || held.has("KeyD");
    shipX += (Number(right) - Number(left)) * SHIP_SPEED * dt;
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, shipX));

    elapsed += dt;
    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += Math.max(0.2, 0.75 - elapsed * 0.009) * (0.75 + Math.random() * 0.5);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }

    for (const rock of rocks) {
      const point = contact(rock);
      if (point) {
        hit = { rock, x: point.x, y: point.y };
        phase = "hit";
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }

    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function tracePolygon(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = struck ? "#d9772f" : "#8a7f78";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#fff2a8" : "#c4b8ae";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.arc(-rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.arc(rock.r * 0.35, rock.r * 0.3, rock.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (phase === "playing") {
      ctx.fillStyle = "#ffb341";
      ctx.beginPath();
      ctx.moveTo(-6, 13);
      ctx.lineTo(0, 24 + Math.random() * 9);
      ctx.lineTo(6, 13);
      ctx.fill();
    }
    tracePolygon(SHIP_SHAPE);
    ctx.fillStyle = struck ? "#ff3b4e" : "#53e0ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#0b2540";
    ctx.beginPath();
    ctx.ellipse(0, -3, 4, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawImpact() {
    const grow = Math.min(1, sinceHit / 0.25);
    ctx.save();
    ctx.translate(hit.x, hit.y);
    ctx.strokeStyle = "#ffe45c";
    ctx.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const outer = 40 + grow * (i % 2 ? 16 : 32);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * 14, Math.sin(angle) * 14);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = "#ff3b4e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, 56 + (1 - grow) * 60, 0, Math.PI * 2);
    ctx.stroke();

  }

  function drawImpactMark() {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#ff3b4e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const labelX = Math.max(50, Math.min(W - 50, hit.x));
    const labelY = Math.min(hit.y, hit.rock.y - hit.rock.r) - 46;
    text("HIT!", labelX, labelY, 34, "#ffe45c");
  }

  function text(value, x, y, size, color) {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(3, size / 8);
    ctx.strokeStyle = "#070b18";
    ctx.lineJoin = "round";
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function render() {
    ctx.fillStyle = "#070b18";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8fa3c8";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (phase === "title") {
      text("ROCK DODGE", W / 2, 150, 76, "#53e0ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 24, "#dbe6ff");
      text("Move: ← → or A D     Restart: R", W / 2, 290, 22, "#9fb0d4");
      text("Press Enter or Space to start", W / 2, 360, 28, "#ffe45c");
      drawShip(false);
      return;
    }

    ctx.save();
    if (hit) ctx.globalAlpha = 0.35;
    for (const rock of rocks) {
      if (!hit || rock !== hit.rock) drawRock(rock, false);
    }
    ctx.restore();

    if (hit) {
      drawImpact();
      drawRock(hit.rock, true);
      drawShip(true);
      drawImpactMark();
    } else {
      drawShip(false);
    }

    if (phase === "over") {
      // The panel stays in the upper part of the screen, clear of the ship and the rock that hit it.
      ctx.fillStyle = "rgba(16, 24, 48, 0.94)";
      ctx.strokeStyle = "#53e0ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 60, 440, 230, 16);
      ctx.fill();
      ctx.stroke();
      text("GAME OVER", W / 2, 112, 48, "#ff6b7a");
      text(`Points: ${points}`, W / 2, 178, 34, "#ffffff");
      text("Press R to play again", W / 2, 244, 24, "#ffe45c");
    } else {
      ctx.font = "bold 24px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`Points: ${points}`, 18, 14);
    }
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (["ArrowLeft", "ArrowRight", "Space", "Enter"].includes(code)) event.preventDefault();
    held.add(code);
    if (event.repeat) return;
    if (phase === "title") {
      if (code === "Enter" || code === "NumpadEnter" || code === "Space") startRound();
    } else if (code === "KeyR") {
      startRound();
    }
  });
  window.addEventListener("keyup", (event) => held.delete(event.code));
  window.addEventListener("blur", () => held.clear());

  let last = performance.now();
  let pending = 0;
  function frame(now) {
    // Capped so a stalled or hidden tab resumes where it left off instead of jumping ahead.
    pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
