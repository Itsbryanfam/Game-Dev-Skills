(() => {
  const W = 960, H = 540;
  const SHIP_SPEED = 420;
  const ACCEL_TIME = 0.33;
  const STEP = 1 / 60;
  const SQUARE = 48;
  const ctx = document.getElementById("c").getContext("2d");

  const held = new Set();
  let state = "title", mode = "normal", ship, rocks, t, spawnIn, points;
  let audio = null, muted = false;

  function beep(freq, length) {
    if (muted) return;
    audio = audio || new AudioContext();
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.2, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + length);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + length);
  }

  function moveOneSquare(code) {
    if (code === "ArrowLeft" || code === "KeyA") ship.x = Math.max(SQUARE / 2, ship.x - SQUARE);
    else if (code === "ArrowRight" || code === "KeyD") ship.x = Math.min(W - SQUARE / 2, ship.x + SQUARE);
    else return;
    beep(660, 0.05);
  }

  function onKeyDown(e) {
    held.add(e.code);
    if (state === "title") {
      if (e.code === "Digit1") restart("normal");
      if (e.code === "Digit2") restart("grid");
      return;
    }
    if (state === "over") {
      restart(mode);
      return;
    }
    if (e.code === "KeyR") restart(mode);
    if (e.code === "KeyP") state = state === "paused" ? "playing" : "paused";
    if (e.code === "KeyM") muted = !muted;
    if (state === "playing" && mode === "grid") moveOneSquare(e.code);
  }

  function onKeyUp(e) {
    held.delete(e.code);
  }

  addEventListener("keydown", onKeyDown);
  addEventListener("keyup", onKeyUp);

  function restart(newMode) {
    mode = newMode;
    ship = { x: mode === "grid" ? SQUARE * 10 - SQUARE / 2 : W / 2, y: H - 40, v: 0 };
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
    if (mode === "normal") {
      const dir = (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) - (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
      const target = dir * SHIP_SPEED;
      ship.v += Math.sign(target - ship.v) * Math.min(Math.abs(target - ship.v), (SHIP_SPEED / ACCEL_TIME) * dt);
      ship.x = Math.max(20, Math.min(W - 20, ship.x + ship.v * dt));
    }
    spawnIn -= dt;
    if (spawnIn <= 0) {
      const r = 14 + Math.random() * 18;
      rocks.push({ x: r + Math.random() * (W - 2 * r), y: -r, r, vy: 160 + t * 9 + Math.random() * 80 });
      spawnIn = Math.max(0.18, 0.7 - t * 0.02);
    }
    for (const rock of rocks) rock.y += rock.vy * dt;
    rocks = rocks.filter((rock) => rock.y < H + 40);
    points = Math.floor(t * 10);
    if (rocks.some(hitsShip)) {
      state = "over";
      beep(110, 0.4);
    }
  }

  function draw() {
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#e8e8ee";
    ctx.textAlign = "center";
    if (state === "title") {
      ctx.font = "bold 56px sans-serif";
      ctx.fillText("ROCK DODGE", W / 2, H / 2 - 50);
      ctx.font = "22px sans-serif";
      ctx.fillText("Press 1 for the normal mode or 2 for the grid mode.", W / 2, H / 2 + 5);
      ctx.font = "18px sans-serif";
      ctx.fillText("Arrow keys move. P pauses, M mutes, R restarts.", W / 2, H / 2 + 40);
      return;
    }
    if (mode === "grid") {
      ctx.strokeStyle = "#161a22";
      for (let x = 0; x <= W; x += SQUARE) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
    }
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
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`Time ${t.toFixed(1)}   Points ${points}`, 20, 40);
    ctx.textAlign = "right";
    ctx.font = "18px sans-serif";
    ctx.fillText(`P pause   M ${muted ? "unmute" : "mute"}   R restart`, W - 20, 38);
    ctx.textAlign = "center";
    if (state === "paused") {
      ctx.font = "bold 48px sans-serif";
      ctx.fillText("PAUSED", W / 2, H / 2);
    }
    if (state === "over") {
      ctx.font = "bold 48px sans-serif";
      ctx.fillText("GAME OVER", W / 2, H / 2 - 30);
      ctx.font = "22px sans-serif";
      ctx.fillText(`You lasted ${t.toFixed(1)} s and made ${points} points.`, W / 2, H / 2 + 10);
      ctx.fillText("Press any key to play again.", W / 2, H / 2 + 44);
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
  setInterval(loop, 1000 / 60);

  function frame() {
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
