// Injected by the harness before any page script runs. Records frame timing,
// the game's per-frame cost, key events, player position and TELEMETRY lines.
// Two clocks: real time for recorded play, and virtual time
// (window.__HARNESS_VIRTUAL) for agent players, where the game advances only
// when the harness calls __harness.frame() or __harness.advance(ms).
//
// Virtual time starts with a takeover, not at load: the page loads on the real
// clock (its timers, frames, Date, performance and navigation timing are all
// real), and __harness.takeover() then moves every pending timer and frame
// callback onto the virtual clock. Installing a fake clock before navigation
// broke a game whose loader reads its navigation timing entry.
(() => {
  if (window.__harness) return;
  const H = (window.__harness = { origin: null, frames: [], cost: [], pos: [], keys: [], tel: [], errors: [], api: [] });
  const realNow = performance.now.bind(performance);
  const virtualMode = !!window.__HARNESS_VIRTUAL;
  let virt = false; // true once the virtual clock has taken over
  let vt = 0;       // virtual ms since the takeover
  let vOrigin = 0;  // performance.now() at the takeover, chosen by the harness
  let nowCalls = 0; // within the current frame: a page that busy-waits on the clock sees it creep
  const CREEP_AFTER = 50000, CREEP_MS = 0.02;
  const now = () => {
    if (!virt) return realNow();
    if (++nowCalls > CREEP_AFTER) vt += CREEP_MS;
    return vOrigin + vt;
  };

  function seedRandom(seed) {
    let s = seed >>> 0;
    Math.random = function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Same seed for every arm of a replicate, so Math.random-driven games replay alike.
  if (typeof window.__HARNESS_SEED === "number") seedRandom(window.__HARNESS_SEED);

  function samplePos(ts) {
    try {
      const g = window.getPlayer;
      if (typeof g !== "function") return;
      const p = g();
      if (p && Number.isFinite(+p.x) && Number.isFinite(+p.y)) H.pos.push([ts, +p.x, +p.y]);
    } catch (e) {}
  }

  const origRaf = window.requestAnimationFrame.bind(window);

  if (virtualMode) {
    const origCaf = window.cancelAnimationFrame.bind(window);
    const origSetTimeout = window.setTimeout.bind(window);
    const origClearTimeout = window.clearTimeout.bind(window);
    const origSetInterval = window.setInterval.bind(window);
    const origClearInterval = window.clearInterval.bind(window);
    const origRic = window.requestIdleCallback ? window.requestIdleCallback.bind(window) : null;
    const origCic = window.cancelIdleCallback ? window.cancelIdleCallback.bind(window) : null;
    const RealDate = Date;
    // A fixed calendar origin keeps dates alike between a session and its replay;
    // until the takeover the milliseconds after it are real.
    const epoch = typeof window.__HARNESS_EPOCH === "number" ? window.__HARNESS_EPOCH : RealDate.UTC(2026, 0, 1);
    const dateNow = () => epoch + now();

    performance.now = () => now();
    const FakeDate = function (...a) {
      if (!new.target) return new RealDate(dateNow()).toString();
      return a.length === 0 ? new RealDate(dateNow()) : new RealDate(...a);
    };
    FakeDate.prototype = RealDate.prototype;
    FakeDate.now = () => Math.floor(dateNow());
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    window.Date = FakeDate;

    // Callbacks scheduled before the takeover run on the real clock, and are
    // tracked so the takeover can move the ones still pending.
    let nextId = 0;
    const realRaf = new Map();     // id -> {rid, cb}
    const realTimers = new Map();  // id -> {rid, fn, args, due, every, idle}
    let rafQ = [];                 // [id, cb]
    let timers = [];               // {id, due, fn, args, every}

    const call = (fn, args, at) => {
      try {
        if (typeof fn === "function") fn(...args);
      } catch (e) {
        H.errors.push([at, String(e)]);
      }
    };
    const toFn = (fn) => (typeof fn === "string" ? () => (0, eval)(fn) : fn);

    window.requestAnimationFrame = (cb) => {
      const id = ++nextId;
      if (virt) {
        rafQ.push([id, cb]);
        return id;
      }
      const rid = origRaf((ts) => {
        realRaf.delete(id);
        cb(ts);
      });
      realRaf.set(id, { rid, cb });
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      const r = realRaf.get(id);
      if (r) {
        origCaf(r.rid);
        realRaf.delete(id);
      }
      rafQ = rafQ.filter(([i]) => i !== id);
    };

    let nesting = 0; // HTML timer nesting: deep chains of short timers are clamped to 4 ms, as browsers do
    const schedule = (fn, ms, args, every) => {
      const id = ++nextId;
      let wait = Math.max(0, +ms || 0);
      if (virt) {
        if ((nesting >= 5 || every) && wait < 4) wait = 4;
        timers.push({ id, due: vt + wait, fn, args, every: every ? wait : 0, nest: nesting });
        return id;
      }
      const rec = { fn, args, every: every ? Math.max(1, wait) : 0, due: realNow() + wait };
      if (every) {
        rec.rid = origSetInterval(() => {
          rec.due = realNow() + rec.every;
          fn(...args);
        }, wait);
      } else {
        rec.rid = origSetTimeout(() => {
          realTimers.delete(id);
          fn(...args);
        }, wait);
      }
      realTimers.set(id, rec);
      return id;
    };
    window.setTimeout = (fn, ms, ...args) => schedule(toFn(fn), ms, args, false);
    window.setInterval = (fn, ms, ...args) => schedule(toFn(fn), ms, args, true);
    window.clearTimeout = window.clearInterval = (id) => {
      const r = realTimers.get(id);
      if (r) {
        if (r.idle) origCic && origCic(r.rid);
        else if (r.every) origClearInterval(r.rid);
        else origClearTimeout(r.rid);
        realTimers.delete(id);
      }
      timers = timers.filter((t) => t.id !== id);
    };
    const idleDeadline = { didTimeout: false, timeRemaining: () => 8 };
    if (origRic) {
      window.requestIdleCallback = (cb, opts) => {
        if (virt) return schedule(() => cb(idleDeadline), 0, [], false);
        const id = ++nextId;
        const rec = { fn: () => cb(idleDeadline), args: [], every: 0, due: realNow(), idle: true };
        rec.rid = origRic((d) => {
          realTimers.delete(id);
          cb(d);
        }, opts);
        realTimers.set(id, rec);
        return id;
      };
      window.cancelIdleCallback = (id) => window.clearTimeout(id);
    }

    // After the takeover an event's timeStamp is the virtual time it was first
    // read at; the harness dispatches input between frames, so that is the
    // virtual time of the input.
    const tsDesc = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
    if (tsDesc && tsDesc.get && tsDesc.configurable) {
      const seen = new WeakMap();
      Object.defineProperty(Event.prototype, "timeStamp", {
        configurable: true,
        enumerable: tsDesc.enumerable,
        get() {
          if (!virt) return tsDesc.get.call(this);
          let t = seen.get(this);
          if (t === undefined) {
            t = now();
            seen.set(this, t);
          }
          return t;
        },
      });
    }

    // Engines that can render from a worker fall back to the page when they
    // can't move the canvas there; a worker's clock can't be paused.
    try {
      delete HTMLCanvasElement.prototype.transferControlToOffscreen;
    } catch (e) {}

    // At most MAX_TIMER_RUNS callbacks per frame; the rest wait for the next one.
    const MAX_TIMER_RUNS = 5000;
    H.held = { timerRuns: 0, creep: 0 };
    const runTimers = (upTo) => {
      for (let runs = 0; runs < MAX_TIMER_RUNS; runs++) {
        let best = null;
        for (const t of timers) if (t.due <= upTo && (!best || t.due < best.due)) best = t;
        if (!best) return;
        vt = Math.max(vt, best.due);
        if (best.every) best.due += best.every;
        else timers = timers.filter((t) => t !== best);
        nesting = (best.nest || 0) + 1;
        call(best.fn, best.args, vOrigin + vt);
        nesting = 0;
      }
      H.held.timerRuns += 1;
    };

    H.virtual = true;
    H.takenOver = () => virt;
    H.realNow = realNow;
    // origin: the value performance.now() takes at the takeover (the harness
    // picks a fixed one, so a replay sees the same times); seed reseeds
    // Math.random, whose state before the takeover depends on how many real
    // frames the load took. The clock never starts behind a time the page has
    // already seen: an engine that counts ticks unsigned took a step back as
    // an endless one.
    H.takeover = (origin, seed) => {
      if (virt) return vOrigin + vt;
      const r = realNow();
      vOrigin = typeof origin === "number" && origin > r + 1 ? origin : r + 50;
      vt = 0;
      for (const [id, rec] of realRaf) {
        origCaf(rec.rid);
        rafQ.push([id, rec.cb]);
      }
      realRaf.clear();
      for (const [id, rec] of realTimers) {
        if (rec.idle) origCic && origCic(rec.rid);
        else if (rec.every) origClearInterval(rec.rid);
        else origClearTimeout(rec.rid);
        const left = Math.max(0, rec.due - r);
        timers.push({ id, due: left, fn: rec.fn, args: rec.args, every: rec.every });
      }
      realTimers.clear();
      if (typeof seed === "number") seedRandom(seed);
      virt = true;
      return vOrigin;
    };
    H.frame = (frameMs, draw) => {
      if (!virt) return null;
      nowCalls = 0;
      drawing = draw !== false;
      const next = vt + (frameMs || 1000 / 60);
      runTimers(next);
      vt = Math.max(vt, next);
      const q = rafQ;
      rafQ = [];
      const ts = vOrigin + vt;
      const c0 = realNow();
      for (const [, cb] of q) call(cb, [ts], ts);
      drawing = true;
      if (nowCalls > CREEP_AFTER) H.held.creep += 1;
      H.cost.push([ts, realNow() - c0]);
      H.frames.push(ts);
      samplePos(ts);
      return vOrigin + vt;
    };
    H.advance = (ms, frameMs) => {
      if (!virt) H.takeover();
      const end = vt + ms;
      const step = frameMs || 1000 / 60;
      while (vt < end - 1e-6) H.frame(Math.min(step, end - vt));
      return vOrigin + vt;
    };
    H.now = () => now();

    // WebGL drawing happens only on frames the harness will show (a screenshot
    // follows): on software rendering a heavy game's draws cost about a second
    // a frame, while its game logic costs milliseconds. Logic runs every frame
    // either way; a replay draws the same frames as the session it repeats.
    let drawing = true;
    H.draws = { passed: 0, skipped: 0 };
    const DRAWS = ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements",
                   "clear", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "clearBufferfi", "blitFramebuffer",
                   "drawArraysInstancedANGLE", "drawElementsInstancedANGLE", "multiDrawArraysWEBGL", "multiDrawElementsWEBGL",
                   "multiDrawArraysInstancedWEBGL", "multiDrawElementsInstancedWEBGL"];
    const gate = (P) => {
      if (!P || P.__harnessGated) return;
      P.__harnessGated = true;
      for (const m of DRAWS) {
        const o = P[m];
        if (typeof o !== "function") continue;
        P[m] = function (...a) {
          if (!drawing) {
            H.draws.skipped += 1;
            return undefined;
          }
          H.draws.passed += 1;
          return o.apply(this, a);
        };
      }
    };
    for (const name of ["WebGLRenderingContext", "WebGL2RenderingContext"]) {
      const C = window[name];
      if (!C) continue;
      gate(C.prototype);
      const ge = C.prototype.getExtension;
      C.prototype.getExtension = function (n) {
        const ext = ge.call(this, n);
        if (ext && /instanced_arrays|multi_draw/i.test(String(n))) gate(Object.getPrototypeOf(ext));
        return ext;
      };
    }

    // APIs a game asked for that this machine may not have (WebGPU) or whose
    // clock the harness can't pause (workers): the load check reads these.
    const note = (name, detail) => {
      if (H.api.length < 200) H.api.push([now(), name, detail === undefined ? null : String(detail)]);
    };
    try {
      const gc = HTMLCanvasElement.prototype.getContext;
      const asked = new Set();
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        const ctx = gc.call(this, type, ...rest);
        const key = `${type}:${ctx ? "ok" : "null"}`;
        if (!asked.has(key)) {
          asked.add(key);
          note("canvas.getContext", key);
        }
        return ctx;
      };
    } catch (e) {}
    try {
      if (navigator.gpu && navigator.gpu.requestAdapter) {
        const ra = navigator.gpu.requestAdapter.bind(navigator.gpu);
        navigator.gpu.requestAdapter = (...a) =>
          ra(...a).then((ad) => {
            note("webgpu.requestAdapter", ad ? "adapter" : "null");
            return ad;
          });
      }
    } catch (e) {}
    try {
      const W = window.Worker;
      if (W) {
        window.Worker = function (...a) {
          note("worker", a[0]);
          return new W(...a);
        };
        window.Worker.prototype = W.prototype;
      }
    } catch (e) {}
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
      setTimeout(() => samplePos(ts), 0);
      origRaf(tick);
    };
    origRaf(tick);
  }

  // Virtual mode stamps keys with the game's clock; real mode with the event's own time.
  const keyTime = (e) => (virtualMode ? now() : e.timeStamp);
  window.addEventListener("keydown", (e) => { if (!e.repeat) H.keys.push([keyTime(e), e.code, 1]); }, true);
  window.addEventListener("keyup", (e) => H.keys.push([keyTime(e), e.code, 0]), true);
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
