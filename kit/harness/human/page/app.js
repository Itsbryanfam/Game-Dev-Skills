(() => {
  const $ = (id) => document.getElementById(id);
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  };
  let session = null, idx = 0, active = 0, rater = "";
  let playMs = [0, 0], tabOpenedAt = 0, choiceShownAt = 0, timerHandle = null;

  const key = (k) => `pick-page:${session.session}:${k}`;

  async function load() {
    const r = await fetch("api/session");
    session = await r.json();
    const done = store.get(key("done"), []);
    idx = done.length;
    if (idx > 0 && idx < session.pairs.length) $("resume").textContent = `You have ${idx} of ${session.pairs.length} picks saved. Start continues where you left off.`;
    rater = store.get(key("rater"), "");
    $("rater").value = rater;
  }

  function show(id) { for (const s of ["intro", "pair", "done"]) $(s).classList.toggle("hidden", s !== id); }

  function bankTime() {
    if (tabOpenedAt) playMs[active - 1] += performance.now() - tabOpenedAt;
    tabOpenedAt = performance.now();
  }

  function openGame(n) {
    if (active) bankTime();
    active = n;
    tabOpenedAt = performance.now();
    const p = session.pairs[idx];
    $("game").src = n === 1 ? p.game1 : p.game2;
    $("tab1").classList.toggle("active", n === 1);
    $("tab2").classList.toggle("active", n === 2);
    $("focus").classList.remove("hidden");
    $("tab2").disabled = playMs[0] < session.min_play_s * 1000 && n === 1 && $("tab2").disabled;
  }

  function tick() {
    if (!active) return;
    const total = playMs[active - 1] + (performance.now() - tabOpenedAt);
    $("timer").textContent = `Game ${active}: ${Math.floor(total / 1000)} s`;
    const enough = total >= session.min_play_s * 1000;
    if (active === 1 && enough) { $("next").disabled = false; $("tab2").disabled = false; }
    if (active === 2 && enough && $("choose").classList.contains("hidden")) {
      $("choose").classList.remove("hidden");
      choiceShownAt = performance.now();
    }
  }

  function startPair() {
    const p = session.pairs[idx];
    playMs = [0, 0]; active = 0; tabOpenedAt = 0;
    $("progress").textContent = `Pair ${idx + 1} of ${session.pairs.length}`;
    $("title").textContent = p.title;
    $("brief").textContent = p.brief;
    $("controls").innerHTML = "";
    for (const c of p.controls) { const li = document.createElement("li"); li.textContent = c; $("controls").appendChild(li); }
    $("choose").classList.add("hidden");
    $("close").checked = false; $("note").value = "";
    $("next").disabled = true; $("next").classList.remove("hidden");
    $("tab2").disabled = true;
    show("pair");
    openGame(1);
  }

  async function flush() {
    const pending = store.get(key("pending"), []);
    const left = [];
    for (const rec of pending) {
      try {
        const r = await fetch("api/pick", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rec) });
        if (!r.ok) throw new Error(String(r.status));
      } catch { left.push(rec); }
    }
    store.set(key("pending"), left);
    $("saved").textContent = left.length ? `${left.length} pick(s) waiting to save; they are kept in this browser` : "All picks saved";
  }

  async function pick(choice) {
    bankTime();
    const p = session.pairs[idx];
    const rec = {
      session: session.session, pair: p.pair, rater, choice,
      close: $("close").checked, note: $("note").value.trim(),
      play1_s: Math.round(playMs[0] / 100) / 10, play2_s: Math.round(playMs[1] / 100) / 10,
      decide_s: Math.round((performance.now() - choiceShownAt) / 100) / 10,
      at: new Date().toISOString(), ua: navigator.userAgent,
    };
    store.set(key("done"), store.get(key("done"), []).concat([rec]));
    store.set(key("pending"), store.get(key("pending"), []).concat([rec]));
    $("game").src = "about:blank";
    await flush();
    idx += 1;
    if (idx >= session.pairs.length) finish(); else startPair();
  }

  function finish() {
    active = 0;
    show("done");
    $("donemsg").textContent = `You made ${store.get(key("done"), []).length} picks.`;
  }

  $("begin").onclick = () => {
    rater = $("rater").value.trim() || "anon";
    store.set(key("rater"), rater);
    if (idx >= session.pairs.length) finish(); else startPair();
  };
  $("tab1").onclick = () => openGame(1);
  $("tab2").onclick = () => openGame(2);
  $("next").onclick = () => { $("next").classList.add("hidden"); openGame(2); };
  $("focus").onclick = () => { $("focus").classList.add("hidden"); $("game").focus(); try { $("game").contentWindow.focus(); } catch {} };
  $("game").addEventListener("load", () => { if (active) $("focus").classList.remove("hidden"); });
  $("pick1").onclick = () => pick(1);
  $("pick2").onclick = () => pick(2);
  $("download").onclick = () => {
    const blob = new Blob([JSON.stringify(store.get(key("done"), []), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `picks-${session.session}.json`; a.click();
  };
  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key) && e.target.tagName !== "INPUT") e.preventDefault();
  });
  timerHandle = setInterval(tick, 250);
  load().then(flush);
})();
