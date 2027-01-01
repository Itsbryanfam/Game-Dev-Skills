(() => {
  const W = 960, H = 540;
  const SHIP_SPEED = 420;
  const ACCEL_TIME = 0.33;
  const STEP = 1 / 60;
  const ctx = document.getElementById("c").getContext("2d");

  const held = new Set();
  let state = "title", ship, rocks, t, spawnIn, points;

  function onKeyDown(e) {
    if (e.repeat) return;
    held.add(e.code);
    if (e.code === "KeyR") restart();
    if ((e.code === "Enter" || e.code === "Space") && state === "title") restart();
  }

  function onKeyUp(e) {
    held.delete(e.code);
  }

  addEventListener("keydown", onKeyDown);
  addEventListener("keyup", onKeyUp);

  function restart() {
    ship = { x: W / 2, y: H - 40, v: 0 };
    rocks = [];
    t = 0;
    spawnIn = 0.6;
    points = 0;
    state = "playing";
  }

  function hitsShip(rock) {
    return Math.hypot(rock.x - ship.x, rock.y - ship.y) < rock.r + 14;
  }

  function update(dt) {
    if (state !== "playing") return;
    t += dt;
    const dir = (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) - (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
    const target = dir * SHIP_SPEED;
    ship.v += Math.sign(target - ship.v) * Math.min(Math.abs(target - ship.v), (SHIP_SPEED / ACCEL_TIME) * dt);
    ship.x = Math.max(20, ship.x + ship.v * dt);
    spawnIn -= dt;
    if (spawnIn <= 0) {
      const r = 14 + Math.random() * 18;
      rocks.push({ x: r + Math.random() * (W - 2 * r), y: -r, r, vy: 160 + t * 9 + Math.random() * 80 });
      spawnIn = Math.max(0.18, 0.7 - t * 0.02);
    }
    for (const rock of rocks) rock.y += rock.vy * dt;
    rocks = rocks.filter((rock) => rock.y < H + 40);
    points = Math.floor(t * 10);
    if (rocks.some(hitsShip)) state = "over";
  }

  function drawShip() {
    ctx.fillStyle = "#4fd1c5";
    ctx.beginPath();
    ctx.moveTo(ship.x, ship.y - 16);
    ctx.lineTo(ship.x - 16, ship.y + 14);
    ctx.lineTo(ship.x + 16, ship.y + 14);
    ctx.fill();
  }

  function drawRocks() {
    ctx.fillStyle = "#9a7b5f";
    for (const rock of rocks) {
      ctx.beginPath();
      ctx.arc(rock.x, rock.y, rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function draw() {
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#e8e8ee";
    ctx.textAlign = "center";
    if (state === "title") {
      ctx.font = "bold 56px sans-serif";
      ctx.fillText("ROCK DODGE", W / 2, H / 2 - 30);
      ctx.font = "20px sans-serif";
      ctx.fillText("Arrow keys to move. Enter to start. R restarts.", W / 2, H / 2 + 20);
      return;
    }
    drawShip();
    drawRocks();
    ctx.fillStyle = "#e8e8ee";
    ctx.textAlign = "left";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText(`Points ${points}`, 20, 44);
    if (state === "over") {
      ctx.textAlign = "center";
      ctx.font = "bold 48px sans-serif";
      ctx.fillText("GAME OVER", W / 2, H / 2 - 10);
      ctx.font = "22px sans-serif";
      ctx.fillText(`You made ${points} points. Press R to play again.`, W / 2, H / 2 + 30);
    }
  }

  // The main loop: the game moves in fixed steps on a timer and is drawn on animation frames.
  let last = performance.now(), behind = 0;
  function loop() {
    const now = performance.now();
    behind = Math.min(behind + (now - last) / 1000, 2);
    last = now;
    while (behind >= STEP) {
      update(STEP);
      behind -= STEP;
    }
  }
  setInterval(loop, 1000 / 60);

  function frame() {
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
