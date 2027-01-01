(() => {
  const W = 960, H = 540;
  const SHIP_SPEED = 420;
  const ACCEL_TIME = 0.33;
  const STEP = 1 / 60;
  const ROUND_TIME = 30;
  const LIVES = 3;
  const SAFE_TIME = 1.5;
  const TUNE = [220, 262, 330, 262, 196, 247, 294, 247];
  const ctx = document.getElementById("c").getContext("2d");
  const muteButton = document.getElementById("mute");

  const held = new Set();
  let state = "title", ship, rocks, t, roundTime, round, lives, safe, spawnIn;
  let best = Number(localStorage.getItem("rockDodgeBest")) || 0;

  let audio = null, master = null, muted = false, nextNote = 0, note = 0;

  function startAudio() {
    if (audio) return;
    audio = new AudioContext();
    master = audio.createGain();
    master.gain.value = muted ? 0 : 0.2;
    master.connect(audio.destination);
  }

  function tone(freq, length, type, volume) {
    if (!audio) return;
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + length);
    osc.connect(gain);
    gain.connect(master);
    osc.start();
    osc.stop(audio.currentTime + length);
  }

  function playMusic() {
    if (!audio || audio.currentTime < nextNote) return;
    tone(TUNE[note++ % TUNE.length], 0.25, "triangle", 0.5);
    nextNote = audio.currentTime + 0.3;
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.2;
    muteButton.textContent = muted ? "Unmute" : "Mute";
  }

  muteButton.addEventListener("click", () => {
    startAudio();
    toggleMute();
  });

  function onKeyDown(e) {
    // A focused button handles Space and Enter itself.
    if ((e.code === "Space" || e.code === "Enter") && e.target instanceof HTMLButtonElement) return;
    if (e.repeat) return;
    held.add(e.code);
    startAudio();
    if (e.code === "Space" && state !== "playing") restart();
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
    roundTime = 0;
    round = 1;
    lives = LIVES;
    safe = 0;
    spawnIn = 0.6;
    state = "playing";
  }

  function hitsShip(rock) {
    return Math.hypot(rock.x - ship.x, rock.y - ship.y) < rock.r + 14;
  }

  function gameOver() {
    state = "over";
    if (t > best) {
      best = t;
      localStorage.setItem("rockDodgeBest", String(best));
    }
  }

  function update(dt) {
    if (state !== "playing") return;
    t += dt;
    roundTime += dt;
    safe = Math.max(0, safe - dt);
    if (roundTime >= ROUND_TIME) {
      round += 1;
      roundTime = 0;
    }
    const dir = (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) - (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
    const target = dir * SHIP_SPEED;
    ship.v += Math.sign(target - ship.v) * Math.min(Math.abs(target - ship.v), (SHIP_SPEED / ACCEL_TIME) * dt);
    ship.x = Math.max(20, Math.min(W - 20, ship.x + ship.v * dt));
    spawnIn -= dt;
    if (spawnIn <= 0) {
      const r = 14 + Math.random() * 18;
      rocks.push({ x: r + Math.random() * (W - 2 * r), y: -r, r, vy: 140 + round * 40 + Math.random() * 80 });
      spawnIn = Math.max(0.2, 0.75 - round * 0.1);
    }
    for (const rock of rocks) rock.y += rock.vy * dt;
    rocks = rocks.filter((rock) => rock.y < H + 40);
    const hit = safe === 0 && rocks.find(hitsShip);
    if (hit) {
      rocks = rocks.filter((rock) => rock !== hit);
      lives -= 1;
      safe = SAFE_TIME;
      tone(110, 0.4, "sawtooth", 1);
      if (lives === 0) gameOver();
    }
    playMusic();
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
      ctx.fillText("Arrow keys to move. Space to start.", W / 2, H / 2 + 20);
      return;
    }
    ctx.fillStyle = "#9a7b5f";
    for (const rock of rocks) {
      ctx.beginPath();
      ctx.arc(rock.x, rock.y, rock.r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (Math.floor(safe * 10) % 2 === 0) {
      ctx.fillStyle = "#4fd1c5";
      ctx.beginPath();
      ctx.moveTo(ship.x, ship.y - 16);
      ctx.lineTo(ship.x - 16, ship.y + 14);
      ctx.lineTo(ship.x + 16, ship.y + 14);
      ctx.fill();
    }
    ctx.fillStyle = "#e8e8ee";
    ctx.textAlign = "left";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(`Lives ${lives}   Round ${round}   Time ${t.toFixed(1)}`, 20, 40);
    if (state === "over") {
      ctx.textAlign = "center";
      ctx.font = "bold 48px sans-serif";
      ctx.fillText("GAME OVER", W / 2, H / 2 - 30);
      ctx.font = "22px sans-serif";
      ctx.fillText(`You lasted ${t.toFixed(1)} s. Best time: ${best.toFixed(1)} s.`, W / 2, H / 2 + 10);
      ctx.fillText("Press Space to play again.", W / 2, H / 2 + 44);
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
