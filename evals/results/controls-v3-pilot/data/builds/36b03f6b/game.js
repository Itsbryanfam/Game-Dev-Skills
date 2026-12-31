(function () {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 20;
  const SHIP_HALF_H = 22;
  const SHIP_Y = H - 44;
  const POINTS_PER_SECOND = 10;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H) || 1;
    const ratio = window.devicePixelRatio || 1;
    canvas.style.width = W * scale + "px";
    canvas.style.height = H * scale + "px";
    canvas.width = Math.round(W * scale * ratio);
    canvas.height = Math.round(H * scale * ratio);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  function telemetry(name, fields) {
    console.log("TELEMETRY " + JSON.stringify(Object.assign({ e: name }, fields)));
  }

  let state = "title";
  let playerX = W / 2;
  let rocks = [];
  let elapsed = 0;
  let spawnTimer = 0;
  let points = 0;

  window.getPlayer = () => ({ x: playerX, y: SHIP_Y });

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
    speed: 12 + Math.random() * 36,
  }));

  function setPoints(value) {
    if (value === points) return;
    points = value;
    telemetry("points", { v: points });
  }

  function startRound() {
    state = "playing";
    playerX = W / 2;
    rocks = [];
    elapsed = 0;
    spawnTimer = 0.5;
    telemetry("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    telemetry("hit");
    telemetry("game_over", { points: points });
  }

  function spawnInterval() {
    return Math.max(0.16, 0.85 * Math.exp(-elapsed / 55));
  }

  function fallSpeed() {
    return Math.min(720, 180 + elapsed * 5);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 22;
    // Some rocks aim at the ship so that sitting still is never safe.
    const x = Math.random() < 0.25 ? playerX : r + Math.random() * (W - 2 * r);
    const sides = 9 + Math.floor(Math.random() * 4);
    const shape = Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      const length = r * (0.82 + Math.random() * 0.22);
      return [Math.cos(angle) * length, Math.sin(angle) * length];
    });
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r,
      r: r,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: 0,
      spin: (Math.random() - 0.5) * 3,
      shape: shape,
    });
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - playerX;
    const py = rock.y - SHIP_Y;
    const reach = rock.r * 0.9;
    const corners = [
      [0, -SHIP_HALF_H],
      [SHIP_HALF_W, SHIP_HALF_H],
      [-SHIP_HALF_W, SHIP_HALF_H],
    ];
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 3];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= reach) return true;
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) inside = false;
    }
    return inside;
  }

  const held = { left: new Set(), right: new Set() };

  function keyName(event) {
    const key = (event.key || "").toLowerCase();
    const code = event.code || "";
    if (key === "arrowleft" || code === "ArrowLeft") return "ArrowLeft";
    if (key === "arrowright" || code === "ArrowRight") return "ArrowRight";
    if (key === "enter" || code === "Enter" || code === "NumpadEnter") return "Enter";
    if (key === " " || code === "Space") return "Space";
    // Fall back to the physical key only when the layout does not type Latin letters.
    for (const letter of ["a", "d", "r"]) {
      if (key === letter || (!/^[a-z]$/.test(key) && code === "Key" + letter.toUpperCase())) return letter;
    }
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();
    if (name === "ArrowLeft" || name === "a") held.left.add(name);
    else if (name === "ArrowRight" || name === "d") held.right.add(name);
    else if (event.repeat) return;
    else if (name === "r" || state === "title") startRound();
  });

  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    held.left.delete(name);
    held.right.delete(name);
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  function update(dt) {
    for (const star of stars) {
      star.y += star.speed * dt;
      if (star.y > H) {
        star.y -= H;
        star.x = Math.random() * W;
      }
    }
    if (state !== "playing") return;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    playerX = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, playerX + direction * SHIP_SPEED * dt));

    elapsed += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnRock();
      spawnTimer += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) {
      endRound();
      return;
    }
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));
  }

  function text(content, x, y, size, color, align) {
    ctx.font = "bold " + size + "px system-ui, sans-serif";
    ctx.fillStyle = color;
    ctx.textAlign = align || "center";
    ctx.textBaseline = "middle";
    ctx.fillText(content, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(playerX, SHIP_Y);
    if (state === "playing") {
      ctx.fillStyle = "#ffab40";
      ctx.beginPath();
      ctx.moveTo(-8, SHIP_HALF_H - 4);
      ctx.lineTo(0, SHIP_HALF_H + 10 + Math.random() * 6);
      ctx.lineTo(8, SHIP_HALF_H - 4);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5252" : "#4dd0e1";
    ctx.beginPath();
    ctx.moveTo(0, -SHIP_HALF_H);
    ctx.lineTo(SHIP_HALF_W, SHIP_HALF_H);
    ctx.lineTo(0, SHIP_HALF_H - 8);
    ctx.lineTo(-SHIP_HALF_W, SHIP_HALF_H);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#e0f7fa";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#c9b8a6";
    ctx.stroke();
    ctx.fillStyle = "#6d5d50";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.2, 0, Math.PI * 2);
    ctx.arc(-rock.r * 0.3, rock.r * 0.3, rock.r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b0e1f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8c94c4";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.size, star.size);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", W / 2, 150, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 230, 24, "#b0bec5");
      text("Move: \u2190 \u2192 or A / D     Restart: R", W / 2, 275, 22, "#b0bec5");
      text("Press Enter or Space to start", W / 2, 360, 30, "#ffd54f");
    } else if (state === "playing") {
      text("Points: " + points, 20, 28, 24, "#ffffff", "left");
    } else {
      ctx.fillStyle = "rgba(5, 6, 15, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 180, 64, "#ff5252");
      text("Points: " + points, W / 2, 270, 40, "#ffffff");
      text("Press R to play again", W / 2, 360, 28, "#ffd54f");
    }
  }

  let last = null;
  let pending = 0;

  function frame(now) {
    // The cap stops a backgrounded tab from fast-forwarding the round on return.
    if (last !== null) pending += Math.min(0.1, Math.max(0, (now - last) / 1000));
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
