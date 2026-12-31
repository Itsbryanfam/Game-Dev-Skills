(() => {
  "use strict";

  const W = 960;
  const H = 540;
  const STEP = 1 / 120;
  const POINTS_PER_SECOND = 10;
  const SHIP_SPEED = 430;
  const SHIP_Y = H - 44;
  const SHIP_HALF_W = 20;
  // Outline relative to the ship's position; used for both drawing and collision.
  const SHIP_SHAPE = [[0, -24], [SHIP_HALF_W, 18], [0, 9], [-SHIP_HALF_W, 18]];
  // Seconds of survival after which rock speed and spawn rate stop rising.
  const RAMP_SECONDS = 90;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const player = { x: W / 2, y: SHIP_Y };
  const held = { left: new Set(), right: new Set() };
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 12 + Math.random() * 40,
  }));

  let state = "title";
  let rocks = [];
  let elapsed = 0;
  let points = 0;
  let spawnIn = 0;

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function log(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function setPoints(total) {
    if (total === points) return;
    points = total;
    log("points", { v: points });
  }

  function startRound() {
    state = "playing";
    rocks = [];
    elapsed = 0;
    spawnIn = 0.6;
    player.x = W / 2;
    log("start");
    setPoints(0);
  }

  function endRound() {
    state = "over";
    log("hit");
    log("game_over", { points });
  }

  function spawnRock() {
    const ramp = Math.min(elapsed / RAMP_SECONDS, 1);
    const r = 14 + Math.random() * 20;
    // Some rocks are aimed at the ship so that standing still is never safe.
    const x = Math.random() < 0.25 ? player.x : Math.random() * W;
    const corners = 9;
    rocks.push({
      x: Math.max(r, Math.min(W - r, x)),
      y: -r,
      r,
      vy: (180 + 360 * ramp) * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
      shape: Array.from({ length: corners }, (_, i) => {
        const a = (i / corners) * Math.PI * 2;
        const d = r * (0.85 + Math.random() * 0.2);
        return [Math.cos(a) * d, Math.sin(a) * d];
      }),
    });
    spawnIn = 0.75 - 0.53 * ramp;
  }

  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function touchesShip(rock) {
    const px = rock.x - player.x;
    const py = rock.y - player.y;
    // Slightly smaller than drawn so that a visual near miss is not a hit.
    const r = rock.r * 0.9;
    let inside = false;
    for (let i = 0, j = SHIP_SHAPE.length - 1; i < SHIP_SHAPE.length; j = i++) {
      const [ax, ay] = SHIP_SHAPE[i];
      const [bx, by] = SHIP_SHAPE[j];
      if (distanceToSegment(px, py, ax, ay, bx, by) <= r) return true;
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    return inside;
  }

  function update(dt) {
    for (const star of stars) {
      star.y = (star.y + star.speed * dt) % H;
    }
    if (state !== "playing") return;

    const direction = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    player.x = Math.max(SHIP_HALF_W, Math.min(W - SHIP_HALF_W, player.x + direction * SHIP_SPEED * dt));

    elapsed += dt;
    setPoints(Math.floor(elapsed * POINTS_PER_SECOND));

    spawnIn -= dt;
    if (spawnIn <= 0) spawnRock();

    for (const rock of rocks) {
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
    }
    rocks = rocks.filter((rock) => rock.y - rock.r < H);

    if (rocks.some(touchesShip)) endRound();
  }

  function tracePath(shape) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function text(value, y, size, color, x = W / 2, align = "center") {
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function drawShip() {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (state === "playing") {
      ctx.fillStyle = "#ffb347";
      tracePath([[-7, 13], [0, 24 + Math.random() * 6], [7, 13]]);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5d5d" : "#5ee7ff";
    tracePath(SHIP_SHAPE);
    ctx.fill();
    ctx.restore();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    tracePath(rock.shape);
    ctx.fillStyle = "#8d7b6c";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#c4b3a2";
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#5a6690";
    for (const star of stars) ctx.fillRect(star.x, star.y, 2, 2);

    rocks.forEach(drawRock);
    drawShip();

    if (state === "title") {
      text("ROCK DODGE", 170, 72, "#ffffff");
      text("Steer with \u2190 \u2192 or A / D", 270, 24, "#aab4d6");
      text("Press R at any time to restart", 306, 24, "#aab4d6");
      text("Press Enter or Space to start", 380, 30, "#5ee7ff");
      return;
    }

    text(`Points: ${points}`, 30, 26, "#ffffff", 20, "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 7, 15, 0.7)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", 180, 64, "#ff5d5d");
      text(`Points: ${points}`, 270, 40, "#ffffff");
      text("Press R to play again", 360, 28, "#5ee7ff");
    }
  }

  function directionFor(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a" || event.code === "KeyA") return "left";
    if (key === "arrowright" || key === "d" || event.code === "KeyD") return "right";
    return null;
  }

  const keyId = (event) => event.code || event.key.toLowerCase();

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const direction = directionFor(event);
    const confirm = event.key === "Enter" || event.key === " " || event.code === "Space";
    const restart = event.key.toLowerCase() === "r" || event.code === "KeyR";
    if (!direction && !confirm && !restart) return;
    event.preventDefault();

    if (direction) held[direction].add(keyId(event));
    else if (!event.repeat && (restart || state === "title")) startRound();
  });

  window.addEventListener("keyup", (event) => {
    held.left.delete(keyId(event));
    held.right.delete(keyId(event));
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  let last = performance.now();
  let pending = 0;

  function frame(now) {
    // Capped so that returning to a background tab does not fast-forward the round.
    pending += Math.min((now - last) / 1000, 0.1);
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
