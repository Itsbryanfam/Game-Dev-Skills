// Injected by the harness before any page script runs. Records frame timing,
// the game's per-frame cost, key events, player position and TELEMETRY lines.
// Two clocks: real time for recorded play, and virtual time
// (window.__HARNESS_VIRTUAL) for agent players, where the game advances only
// when the harness calls __harness.advance(ms).
(() => {
  if (window.__harness) return;
  const H = (window.__harness = { origin: null, frames: [], cost: [], pos: [], keys: [], tel: [], errors: [],
                                  state: [], focus: [], repeats: 0, contexts: {} });
  const now = () => performance.now();
  const virtual = !!window.__HARNESS_VIRTUAL;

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

  function samplePos(ts) {
    try {
      const g = window.getPlayer;
      if (typeof g !== "function") return;
      const p = g();
      if (p && Number.isFinite(+p.x) && Number.isFinite(+p.y)) H.pos.push([ts, +p.x, +p.y]);
    } catch (e) {}
  }

  // The game's own state hook (window.getState), recorded whenever it changes.
  let lastState = null;
  function sampleState(ts) {
    try {
      const g = window.getState;
      if (typeof g !== "function") return;
      const s = JSON.stringify(g());
      if (s !== lastState) {
        H.state.push([ts, s]);
        lastState = s;
      }
    } catch (e) {}
  }

  const origRaf = window.requestAnimationFrame.bind(window);

  if (virtual) {
    const realNow = performance.now.bind(performance);
    const t0 = realNow();
    const base = Date.now();
    let vt = 0;
    performance.now = () => t0 + vt;
    const RealDate = Date;
    window.Date = class extends RealDate {
      constructor(...a) {
        if (a.length === 0) super(base + vt);
        else super(...a);
      }
      static now() {
        return base + vt;
      }
    };
    let rafQ = [];
    let rafId = 0;
    window.requestAnimationFrame = (cb) => {
      rafId += 1;
      rafQ.push([rafId, cb]);
      return rafId;
    };
    window.cancelAnimationFrame = (id) => {
      rafQ = rafQ.filter(([i]) => i !== id);
    };
    let timers = [];
    let timerId = 0;
    window.setTimeout = (fn, ms, ...args) => {
      timerId += 1;
      timers.push({ id: timerId, due: vt + Math.max(0, +ms || 0), fn, args, every: 0 });
      return timerId;
    };
    window.setInterval = (fn, ms, ...args) => {
      timerId += 1;
      const p = Math.max(1, +ms || 0);
      timers.push({ id: timerId, due: vt + p, fn, args, every: p });
      return timerId;
    };
    window.clearTimeout = window.clearInterval = (id) => {
      timers = timers.filter((t) => t.id !== id);
    };
    const runTimers = (upTo) => {
      for (let guard = 0; guard < 100000; guard++) {
        let best = null;
        for (const t of timers) if (t.due <= upTo && (!best || t.due < best.due)) best = t;
        if (!best) return;
        vt = Math.max(vt, best.due);
        if (best.every) best.due += best.every;
        else timers = timers.filter((t) => t !== best);
        try {
          if (typeof best.fn === "function") best.fn(...best.args);
        } catch (e) {
          H.errors.push([t0 + vt, String(e)]);
        }
      }
    };
    H.virtual = true;
    H.advance = (ms, frameMs) => {
      const step = frameMs || 1000 / 60;
      const end = vt + ms;
      while (vt < end - 1e-6) {
        const next = Math.min(end, vt + step);
        runTimers(next);
        vt = next;
        const q = rafQ;
        rafQ = [];
        const ts = t0 + vt;
        const c0 = realNow();
        for (const [, cb] of q) {
          try {
            cb(ts);
          } catch (e) {
            H.errors.push([ts, String(e)]);
          }
        }
        H.cost.push([ts, realNow() - c0]);
        H.frames.push(ts);
        samplePos(ts);
      }
      return t0 + vt;
    };
  } else {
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
    const tick = (ts) => {
      H.frames.push(ts);
      setTimeout(() => {
        samplePos(ts);
        sampleState(ts);
      }, 0);
      origRaf(tick);
    };
    origRaf(tick);
  }

  // Virtual mode stamps keys with the game's clock; real mode with the event's own time.
  const keyTime = (e) => (virtual ? now() : e.timeStamp);
  window.addEventListener("keydown", (e) => { if (!e.repeat) H.keys.push([keyTime(e), e.code, 1]); else H.repeats += 1; }, true);
  window.addEventListener("keyup", (e) => H.keys.push([keyTime(e), e.code, 0]), true);
  window.addEventListener("blur", () => H.focus.push([now(), "out"]));
  window.addEventListener("focus", () => H.focus.push([now(), "in"]));
  document.addEventListener("visibilitychange", () => H.focus.push([now(), document.visibilityState]));

  // What the game draws with: this renderer has no WebGPU, so a game that only
  // asks for it draws nothing, while one that falls back to WebGL or 2D runs.
  for (const C of [window.HTMLCanvasElement, window.OffscreenCanvas]) {
    if (!C || !C.prototype.getContext) continue;
    const getContext = C.prototype.getContext;
    C.prototype.getContext = function (type, ...rest) {
      const ctx = getContext.call(this, type, ...rest);
      const k = String(type) + (ctx ? "" : ":null");
      H.contexts[k] = (H.contexts[k] || 0) + 1;
      return ctx;
    };
  }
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
