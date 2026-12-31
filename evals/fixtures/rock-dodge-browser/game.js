(() => {
  // Reference build for checking the harness. config.js sets the knobs:
  //   inputDelayMs, accelTime   input handling (0 = immediate)
  //   juice 0 | 1 | 2           none, medium, extreme feedback (source canon C2)
  // Extreme is excessive on purpose, but flashes stay under 3 per second.
  const cfg = window.FIXTURE || {};
  const juice = Number(cfg.juice || 0);
  const W = 960, H = 540;
  const ctx = document.getElementById("c").getContext("2d");
  const tel = (e, f = {}) => console.log("TELEMETRY " + JSON.stringify({ e, ...f }));

  let seed = cfg.seed || 1;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const fx = () => Math.random();

  const held = new Set();
  const apply = (fn) => (cfg.inputDelayMs ? setTimeout(fn, cfg.inputDelayMs) : fn());
  addEventListener("keydown", (e) => {
    if (e.repeat) return;
    const code = e.code;
    apply(() => {
      held.add(code);
      if (code === "KeyR") start();
      if ((code === "Enter" || code === "Space") && state === "title") start();
    });
  });
  addEventListener("keyup", (e) => apply(() => held.delete(e.code)));

  let state = "title", ship, rocks, t, spawnIn, points, shake = 0, flash = 0, lastFlash = -9, pulse = 0;
  let particles = [], popups = [];
  window.getPlayer = () => (ship ? { x: ship.x, y: ship.y } : null);

  function burst(x, y, n, speed, life, color) {
    for (let i = 0; i < n; i++) {
      const a = fx() * Math.PI * 2, sp = speed * (0.3 + fx());
      particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life * (0.6 + fx() * 0.6), color });
    }
  }

  function doFlash(strength) {
    if (t - lastFlash < 0.5) return;
    lastFlash = t; flash = strength;
  }

  function start() {
    ship = { x: W / 2, y: H - 40, v: 0 };
    rocks = []; t = 0; spawnIn = 0.6; points = 0; particles = []; popups = []; lastFlash = -9;
    state = "playing";
    tel("start");
  }

  function update(dt) {
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt; }
    particles = particles.filter((p) => p.life > 0);
    for (const p of popups) { p.y -= 60 * dt; p.life -= dt; }
    popups = popups.filter((p) => p.life > 0);
    shake = Math.max(0, shake - dt * (juice === 2 ? 1 : 3));
    flash = Math.max(0, flash - dt * 4);
    pulse = Math.max(0, pulse - dt * 4);
    if (state !== "playing") return;
    t += dt;
    const dir = (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) - (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
    const target = dir * 420;
    if (cfg.accelTime) ship.v += Math.sign(target - ship.v) * Math.min(Math.abs(target - ship.v), (420 / cfg.accelTime) * dt);
    else ship.v = target;
    ship.x = Math.max(20, Math.min(W - 20, ship.x + ship.v * dt));
    spawnIn -= dt;
    if (spawnIn <= 0) {
      const r = 14 + rand() * 18;
      rocks.push({ x: r + rand() * (W - 2 * r), y: -r, r, vy: 160 + t * 9 + rand() * 80, rot: rand() * 6 });
      spawnIn = Math.max(0.18, 0.7 - t * 0.02);
    }
    for (const k of rocks) {
      k.y += k.vy * dt; k.rot += dt * 2;
      if (juice === 2) burst(k.x, k.y - k.r, 2, 40, 0.5, "255,170,90");
    }
    rocks = rocks.filter((k) => k.y < H + 40);
    const s = Math.floor(t * 10);
    if (s !== points) {
      points = s;
      tel("points", { v: points });
      if (juice === 1 && points % 50 === 0) { popups.push({ x: 150, y: 70, text: "+50", life: 0.8 }); pulse = 1; }
      if (juice === 2) { popups.push({ x: ship.x + (fx() - 0.5) * 80, y: ship.y - 30, text: "+1", life: 0.9 }); pulse = 1; }
    }
    for (const k of rocks) {
      if (Math.hypot(k.x - ship.x, k.y - ship.y) < k.r + 14) {
        tel("hit");
        state = "over";
        tel("game_over", { points });
        if (juice === 1) { shake = 1; doFlash(0.75); burst(ship.x, ship.y, 40, 260, 0.9, "255,180,70"); }
        if (juice === 2) { shake = 1; doFlash(1); burst(ship.x, ship.y, 300, 520, 1.6, "255,120,60"); }
        break;
      }
    }
  }

  function draw() {
    ctx.save();
    const amp = juice === 1 ? 18 * shake : juice === 2 ? (state === "playing" ? 9 : 0) + 70 * shake : 0;
    if (amp) ctx.translate((fx() - 0.5) * amp, (fx() - 0.5) * amp);
    const bg = juice === 2 ? `hsl(${(performance.now() / 1000) * 120 % 360}, 45%, 12%)` : "#0b0d12";
    ctx.fillStyle = bg; ctx.fillRect(-80, -80, W + 160, H + 160);
    ctx.textAlign = "center";
    if (state === "title") {
      ctx.fillStyle = "#e8e8ee"; ctx.font = "bold 56px sans-serif"; ctx.fillText("ROCK DODGE", W / 2, H / 2 - 30);
      ctx.font = "20px sans-serif"; ctx.fillText("Arrows or A/D to move. Enter to start. R restarts.", W / 2, H / 2 + 20);
      ctx.restore(); return;
    }
    for (const k of rocks) {
      ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(juice ? k.rot : 0);
      ctx.fillStyle = "#9a7b5f"; ctx.beginPath(); ctx.arc(0, 0, k.r, 0, Math.PI * 2); ctx.fill();
      if (juice) { ctx.strokeStyle = "#5b4636"; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = "#7d634c"; ctx.beginPath(); ctx.arc(k.r * 0.3, -k.r * 0.2, k.r * 0.3, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    if (juice && state === "playing") { ctx.fillStyle = `rgba(255,${150 + fx() * 80 | 0},60,0.9)`; ctx.beginPath(); ctx.moveTo(ship.x - 6, ship.y + 14); ctx.lineTo(ship.x + 6, ship.y + 14); ctx.lineTo(ship.x, ship.y + 22 + fx() * (juice === 2 ? 26 : 8)); ctx.fill(); }
    ctx.fillStyle = "#4fd1c5"; ctx.beginPath(); ctx.moveTo(ship.x, ship.y - 16); ctx.lineTo(ship.x - 16, ship.y + 14); ctx.lineTo(ship.x + 16, ship.y + 14); ctx.fill();
    for (const p of particles) { ctx.fillStyle = `rgba(${p.color},${Math.min(1, p.life * 2)})`; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); }
    ctx.fillStyle = "#e8e8ee"; ctx.textAlign = "left";
    const size = 28 * (1 + 0.25 * pulse) * (juice === 2 ? 1.6 : 1);
    ctx.font = `bold ${size | 0}px sans-serif`; ctx.fillText(`Points ${points}`, 20, 44);
    ctx.textAlign = "center";
    for (const p of popups) { ctx.fillStyle = `rgba(255,230,120,${Math.min(1, p.life * 2)})`; ctx.font = `bold ${juice === 2 ? 30 : 24}px sans-serif`; ctx.fillText(p.text, p.x, p.y); }
    if (state === "over") {
      ctx.fillStyle = "#e8e8ee"; ctx.font = "bold 48px sans-serif"; ctx.fillText("GAME OVER", W / 2, H / 2 - 10);
      ctx.font = "22px sans-serif"; ctx.fillText(`You made ${points} points. Press R to play again.`, W / 2, H / 2 + 30);
    }
    if (flash) { ctx.fillStyle = `rgba(255,255,255,${0.4 * flash})`; ctx.fillRect(-80, -80, W + 160, H + 160); }
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    update(dt); draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
