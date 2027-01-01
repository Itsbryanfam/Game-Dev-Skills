(() => {
  const W = 960, H = 540;
  const SHIP_STEP = 40;
  const STEP = 1 / 60;
  const ctx = document.getElementById("c").getContext("2d");

  let state, ship, rocks, t, spawnIn, points;

  function onKeyDown(e) {
    if (e.repeat) return;
    if (e.code === "KeyR") restart();
    if (state !== "playing") return;
    if (e.code === "ArrowLeft" || e.code === "KeyA") ship.x = Math.max(20, ship.x - SHIP_STEP);
    if (e.code === "ArrowRight" || e.code === "KeyD") ship.x = Math.min(W - 20, ship.x + SHIP_STEP);
  }

  addEventListener("keydown", onKeyDown);

  function restart() {
    ship = { x: W / 2, y: H - 40 };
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

  function draw() {
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#9a7b5f";
    for (const rock of rocks) {
      ctx.beginPath();
      ctx.arc(rock.x, rock.y, rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#4fd1c5";
    ctx.beginPath();
    ctx.moveTo(ship.x, ship.y - 16);
    ctx.lineTo(ship.x - 16, ship.y + 14);
    ctx.lineTo(ship.x + 16, ship.y + 14);
    ctx.fill();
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

  restart();
  setInterval(loop, 1000 / 60);

  function frame() {
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
