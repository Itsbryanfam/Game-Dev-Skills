"use strict";

(() => {
  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_Y = 490;
  const SHIP_SPEED = 430;
  const SHIP_HALF_WIDTH = 22;
  const POINTS_PER_SECOND = 10;
  // Time the collision stays uncovered before the game-over panel appears.
  const HIT_HOLD = 1.6;
  const SHIP_SHAPE = [[0, -24], [8, -6], [22, 14], [7, 10], [0, 16], [-7, 10], [-22, 14], [-8, -6]];

  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() * 1.8 + 0.4,
    speed: Math.random() * 30 + 10,
  }));

  const held = { left: new Set(), right: new Set() };
  const keyDirections = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
  };

  let mode = "title";
  let shipX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;
  let sinceHit = 0;
  let impact = null;

  window.getPlayer = () => ({ x: shipX, y: SHIP_Y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    mode = "playing";
    shipX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.6;
    points = 0;
    sinceHit = 0;
    impact = null;
    telemetry("start");
  }

  function spawnRock() {
    const r = 16 + Math.random() * 22;
    const speed = Math.min(560, 170 + elapsed * 6) * (0.85 + Math.random() * 0.3);
    // Some rocks aim near the ship so that standing still is never safe.
    const aimed = Math.random() < 0.3;
    const target = aimed ? shipX + (Math.random() - 0.5) * 60 : Math.random() * W;
    const sides = 9 + Math.floor(Math.random() * 4);
    rocks.push({
      x: Math.max(r, Math.min(W - r, target)),
      y: -r,
      r,
      speed,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 2.5,
      shape: Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const d = r * (0.86 + Math.random() * 0.18);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
  }

  function closestOnSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return { x: ax + dx * t, y: ay + dy * t };
  }

  // Returns the contact point between a rock and the ship outline, or null.
  function contactPoint(rock) {
    const cx = rock.x - shipX;
    const cy = rock.y - SHIP_Y;
    let inside = false;
    let nearest = null;
    let nearestDistance = Infinity;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if ((ay > cy) !== (by > cy) && cx < ((bx - ax) * (cy - ay)) / (by - ay) + ax) inside = !inside;
      const p = closestOnSegment(cx, cy, ax, ay, bx, by);
      const distance = Math.hypot(cx - p.x, cy - p.y);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = p;
      }
    }
    if (!inside && nearestDistance > rock.r * 0.92) return null;
    return { x: shipX + nearest.x, y: SHIP_Y + nearest.y };
  }

  function update(dt) {
    if (mode === "hit") {
      sinceHit += dt;
      if (sinceHit >= HIT_HOLD) mode = "over";
      return;
    }
    if (mode === "over") {
      sinceHit += dt;
      return;
    }

    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (mode !== "playing") return;

    elapsed += dt;
    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    shipX = Math.max(SHIP_HALF_WIDTH, Math.min(W - SHIP_HALF_WIDTH, shipX + direction * SHIP_SPEED * dt));

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += Math.max(0.16, 0.7 - elapsed * 0.009);
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    const total = Math.floor(elapsed * POINTS_PER_SECOND);
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }

    for (const rock of rocks) {
      const contact = contactPoint(rock);
      if (contact) {
        mode = "hit";
        sinceHit = 0;
        impact = { ...contact, rock };
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
  }

  function tracePolygon(vertices) {
    ctx.beginPath();
    vertices.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawRock(rock, struck) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePolygon(rock.shape);
    ctx.fillStyle = struck ? "#c4553b" : "#7d756e";
    ctx.fill();
    ctx.lineWidth = struck ? 4 : 2;
    ctx.strokeStyle = struck ? "#ffe08a" : "#b9afa4";
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    for (const [dx, dy, s] of [[-0.3, -0.2, 0.2], [0.3, 0.25, 0.15]]) {
      ctx.beginPath();
      ctx.arc(dx * rock.r, dy * rock.r, s * rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawShip(struck) {
    ctx.save();
    ctx.translate(shipX, SHIP_Y);
    if (!struck && mode === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePolygon([[-6, 14], [0, 24 + Math.random() * 10], [6, 14]]);
      ctx.fill();
    }
    tracePolygon(SHIP_SHAPE);
    const blink = struck && mode === "hit" && Math.floor(sinceHit * 8) % 2 === 0;
    ctx.fillStyle = struck ? (blink ? "#ffffff" : "#ff4d5e") : "#59e1ff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.restore();
  }

  function drawImpact() {
    const { x, y } = impact;
    const pulse = Math.min(1, sinceHit / 0.35);

    ctx.save();
    ctx.strokeStyle = "#ffe08a";
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const inner = 12 + pulse * 30;
      const outer = inner + (i % 2 ? 10 : 20);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 90 - pulse * 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function text(value, x, y, size, color = "#ffffff", align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    ctx.fillStyle = "#0a0f22";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8fa3d9";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    if (mode === "title") {
      drawShip(false);
      text("ROCK DODGE", W / 2, 170, 72, "#59e1ff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 24);
      text("Move: \u2190 \u2192 or A D      Restart: R", W / 2, 292, 20, "#aab6dd");
      text("Press Enter or Space to start", W / 2, 370, 28, "#ffe08a");
      return;
    }

    ctx.save();
    if (mode === "hit" && sinceHit < 0.3) {
      const strength = 10 * (1 - sinceHit / 0.3);
      ctx.translate((Math.random() - 0.5) * strength, (Math.random() - 0.5) * strength);
    }
    ctx.globalAlpha = impact ? 0.4 : 1;
    for (const rock of rocks) {
      if (rock !== impact?.rock) drawRock(rock, false);
    }
    ctx.globalAlpha = 1;
    if (impact) {
      drawRock(impact.rock, true);
      drawShip(true);
      drawImpact();
    } else {
      drawShip(false);
    }
    ctx.restore();

    text(`Points: ${points}`, 18, 26, 24, "#ffffff", "left");

    if (mode === "over") {
      // The panel stays in the upper part of the screen so the collision remains visible.
      ctx.fillStyle = "rgba(5, 7, 15, 0.9)";
      ctx.fillRect(W / 2 - 220, 80, 440, 240);
      ctx.strokeStyle = "#59e1ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 220, 80, 440, 240);
      text("GAME OVER", W / 2, 135, 48, "#ff6b7a");
      text(`Points: ${points}`, W / 2, 205, 34);
      text("Press R to play again", W / 2, 275, 24, "#ffe08a");
    }
  }

  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = keyDirections[event.code];
    if (direction) {
      held[direction].add(event.code);
      event.preventDefault();
    } else if (event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Space") {
      event.preventDefault();
      if (mode === "title" && !event.repeat) startRound();
    } else if (event.code === "KeyR") {
      if (mode !== "title" && !event.repeat) startRound();
    }
  }

  function onKeyUp(event) {
    const direction = keyDirections[event.code];
    if (direction) held[direction].delete(event.code);
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  let previous = performance.now();
  let pending = 0;
  function frame(now) {
    pending += Math.min(0.1, Math.max(0, (now - previous) / 1000));
    previous = now;
    while (pending >= STEP) {
      update(STEP);
      pending -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
