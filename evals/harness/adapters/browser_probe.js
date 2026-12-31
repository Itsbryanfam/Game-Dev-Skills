// Injected by the harness before any page script runs. Records frame timing,
// the game's per-frame cost, key events, player position and TELEMETRY lines.
(() => {
  if (window.__harness) return;
  const H = (window.__harness = { origin: null, frames: [], cost: [], pos: [], keys: [], tel: [], errors: [] });
  const now = () => performance.now();

  // Same seed for every arm of a replicate, so Math.random-driven games replay alike.
  if (typeof window.__HARNESS_SEED === "number") {
    let s = window.__HARNESS_SEED >>> 0;
    Math.random = function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const origRaf = window.requestAnimationFrame.bind(window);

  // The game's rAF callbacks: measure how long each frame's game work takes.
  window.requestAnimationFrame = function (cb) {
    return origRaf(function (ts) {
      const t0 = now();
      try {
        cb(ts);
      } finally {
        const c = H.cost;
        const dt = now() - t0;
        if (c.length && c[c.length - 1][0] === ts) c[c.length - 1][1] += dt;
        else c.push([ts, dt]);
      }
    });
  };

  // Our own loop: frame timestamps, and a position sample taken after the
  // frame's callbacks have run (works for rAF and timer-driven games alike).
  function samplePos(ts) {
    try {
      const g = window.getPlayer;
      if (typeof g !== "function") return;
      const p = g();
      if (p && Number.isFinite(+p.x) && Number.isFinite(+p.y)) H.pos.push([ts, +p.x, +p.y]);
    } catch (e) {}
  }
  function tick(ts) {
    H.frames.push(ts);
    setTimeout(() => samplePos(ts), 0);
    origRaf(tick);
  }
  origRaf(tick);

  window.addEventListener("keydown", (e) => { if (!e.repeat) H.keys.push([e.timeStamp, e.code, 1]); }, true);
  window.addEventListener("keyup", (e) => H.keys.push([e.timeStamp, e.code, 0]), true);
  window.addEventListener("error", (e) => H.errors.push([now(), String(e.message || e.error || "error")]));
  window.addEventListener("unhandledrejection", (e) => H.errors.push([now(), "unhandledrejection: " + String(e.reason)]));

  const origLog = console.log.bind(console);
  console.log = function (...args) {
    try {
      let line = null;
      if (typeof args[0] === "string" && args[0].startsWith("TELEMETRY ")) line = args[0].slice(10);
      else if (args[0] === "TELEMETRY" && args.length > 1)
        line = typeof args[1] === "string" ? args[1] : JSON.stringify(args[1]);
      if (line !== null) H.tel.push([now(), line]);
    } catch (e) {}
    return origLog(...args);
  };
})();
