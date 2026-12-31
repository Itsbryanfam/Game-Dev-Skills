(function () {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const STEP = 1 / 120;
  const SHIP_SPEED = 430;
  const SHIP_HALF_W = 22;
  const SHIP_HALF_H = 20;
  const SHIP_Y = H - 44;
  const POINTS_PER_SECOND = 10;

  let state = "title";
  const player = { x: W / 2, y: SHIP_Y };
  let rocks = [];
  let elapsed = 0;
  let steps = 0;
  let points = 0;
  let spawnIn = 0;
  let spawned = 0;
  let accumulator = 0;
  let last = null;
  const held = { left: new Set(), right: new Set() };

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    s: Math.random() < 0.85 ? 1 : 2,
    v: 12 + Math.random() * 30,
  }));

  window.getPlayer = () => ({ x: player.x, y: player.y });

  function telemetry(e, fields) {
    console.log("TELEMETRY " + JSON.stringify({ e, ...fields }));
  }

  function startRound() {
    state = "playing";
    player.x = W / 2;
    rocks = [];
    elapsed = 0;
    steps = 0;
    points = 0;
    spawnIn = 0.6;
    spawned = 0;
    accumulator = 0;
    last = null;
    telemetry("start");
  }

  function fallSpeed() {
    return Math.min(190 + elapsed * 6, 620);
  }

  function spawnInterval() {
    return Math.max(0.85 - elapsed * 0.01, 0.22);
  }

  function spawnRock() {
    const r = 14 + Math.random() * 20;
    spawned += 1;
    // Every third rock is aimed at the ship so that sitting still is never safe.
    const x = spawned % 3 === 0 ? player.x : r + Math.random() * (W - 2 * r);
    const shape = [];
    for (let i = 0; i < 10; i++) shape.push(0.82 + Math.random() * 0.26);
    rocks.push({
      x: Math.min(W - r, Math.max(r, x)),
      y: -r * 1.2,
      r,
      shape,
      speed: fallSpeed() * (0.85 + Math.random() * 0.3),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 3,
    });
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  function hitsShip(rock) {
    const tri = [
      [player.x, player.y - SHIP_HALF_H],
      [player.x + SHIP_HALF_W, player.y + SHIP_HALF_H],
      [player.x - SHIP_HALF_W, player.y + SHIP_HALF_H],
    ];
    let inside = true;
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = tri[i];
      const [bx, by] = tri[(i + 1) % 3];
      if (distToSegment(rock.x, rock.y, ax, ay, bx, by) < rock.r * 0.9) return true;
      if ((bx - ax) * (rock.y - ay) - (by - ay) * (rock.x - ax) < 0) inside = false;
    }
    return inside;
  }

  function update(dt) {
    steps += 1;
    elapsed = steps * dt;

    const dir = (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
    player.x = Math.min(W - SHIP_HALF_W, Math.max(SHIP_HALF_W, player.x + dir * SHIP_SPEED * dt));

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnRock();
      spawnIn += spawnInterval();
    }

    for (const rock of rocks) {
      rock.y += rock.speed * dt;
      rock.angle += rock.spin * dt;
      if (hitsShip(rock)) {
        state = "over";
        telemetry("hit");
        telemetry("game_over", { points });
        return;
      }
    }
    rocks = rocks.filter((rock) => rock.y - rock.r * 1.2 < H);

    const total = Math.floor((steps * POINTS_PER_SECOND) / Math.round(1 / STEP));
    if (total !== points) {
      points = total;
      telemetry("points", { v: points });
    }
  }

  function text(str, x, y, size, color, align) {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px monospace";
    ctx.textAlign = align || "center";
    ctx.textBaseline = "middle";
    ctx.fillText(str, x, y);
  }

  function drawShip() {
    const { x, y } = player;
    if (state === "playing") {
      ctx.fillStyle = "#ff9f43";
      ctx.beginPath();
      ctx.moveTo(x - 8, y + SHIP_HALF_H - 4);
      ctx.lineTo(x, y + SHIP_HALF_H + 8 + Math.random() * 8);
      ctx.lineTo(x + 8, y + SHIP_HALF_H - 4);
      ctx.fill();
    }
    ctx.fillStyle = state === "over" ? "#ff5e57" : "#4cd9ff";
    ctx.beginPath();
    ctx.moveTo(x, y - SHIP_HALF_H);
    ctx.lineTo(x + SHIP_HALF_W, y + SHIP_HALF_H);
    ctx.lineTo(x, y + SHIP_HALF_H - 8);
    ctx.lineTo(x - SHIP_HALF_W, y + SHIP_HALF_H);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#e8fbff";
    ctx.beginPath();
    ctx.arc(x, y + 1, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRock(rock) {
    ctx.save();
    ctx.translate(rock.x, rock.y);
    ctx.rotate(rock.angle);
    ctx.beginPath();
    rock.shape.forEach((k, i) => {
      const a = (i / rock.shape.length) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * rock.r * k, Math.sin(a) * rock.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = "#8d7b6c";
    ctx.strokeStyle = "#c9b8a6";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6c5d52";
    ctx.beginPath();
    ctx.arc(rock.r * 0.25, -rock.r * 0.2, rock.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.fillStyle = "#0b1026";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#56618f";
    for (const star of stars) ctx.fillRect(star.x, star.y, star.s, star.s);

    if (state === "title") {
      text("ROCK DODGE", W / 2, 170, 72, "#ffffff");
      text("Dodge the falling rocks. Survive to score.", W / 2, 250, 22, "#aab4e0");
      text("Move: \u2190 \u2192 or A / D      Restart: R", W / 2, 295, 20, "#aab4e0");
      text("Press ENTER or SPACE to start", W / 2, 370, 28, "#4cd9ff");
      drawShip();
      return;
    }

    rocks.forEach(drawRock);
    drawShip();
    text("POINTS " + points, 20, 28, 24, "#ffffff", "left");

    if (state === "over") {
      ctx.fillStyle = "rgba(5, 8, 20, 0.72)";
      ctx.fillRect(0, 0, W, H);
      text("GAME OVER", W / 2, 185, 64, "#ff5e57");
      text("Points: " + points, W / 2, 270, 36, "#ffffff");
      text("Press R to play again", W / 2, 350, 26, "#4cd9ff");
    }
  }

  function frame(now) {
    const dt = last === null ? 0 : Math.min((now - last) / 1000, 0.1);
    last = now;
    for (const star of stars) {
      star.y += star.v * dt;
      if (star.y > H) star.y -= H;
    }
    if (state === "playing") {
      accumulator += dt;
      while (accumulator >= STEP && state === "playing") {
        accumulator -= STEP;
        update(STEP);
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  function keyName(event) {
    const k = event.key;
    const code = event.code;
    if (k === "ArrowLeft" || code === "KeyA" || k === "a" || k === "A") return "left";
    if (k === "ArrowRight" || code === "KeyD" || k === "d" || k === "D") return "right";
    if (k === "Enter" || k === " " || code === "Space") return "start";
    if (code === "KeyR" || k === "r" || k === "R") return "restart";
    return null;
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const name = keyName(event);
    if (!name) return;
    event.preventDefault();
    if (name === "left" || name === "right") {
      held[name].add(event.code || event.key.toLowerCase());
    } else if (!event.repeat) {
      if (name === "start" && state === "title") startRound();
      else if (name === "restart" && state !== "title") startRound();
    }
  });

  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    if (name === "left" || name === "right") held[name].delete(event.code || event.key.toLowerCase());
  });

  window.addEventListener("blur", () => {
    held.left.clear();
    held.right.clear();
  });

  requestAnimationFrame(frame);
})();
