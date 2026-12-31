"use strict";

const input = (() => {
  const LEFT_KEYS = ["ArrowLeft", "KeyA"];
  const RIGHT_KEYS = ["ArrowRight", "KeyD"];
  const START_KEYS = ["Enter", "NumpadEnter", "Space"];
  const RESTART_KEYS = ["KeyR"];
  const GAME_KEYS = [...LEFT_KEYS, ...RIGHT_KEYS, ...START_KEYS, ...RESTART_KEYS];

  const held = new Set();
  const handlers = { start: () => {}, restart: () => {} };

  window.addEventListener("keydown", (event) => {
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!GAME_KEYS.includes(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (event.repeat) return;
    if (START_KEYS.includes(event.code)) handlers.start();
    if (RESTART_KEYS.includes(event.code)) handlers.restart();
  });

  window.addEventListener("keyup", (event) => held.delete(event.code));
  // A key released while the window is unfocused never sends keyup.
  window.addEventListener("blur", () => held.clear());

  return {
    handlers,
    direction() {
      const left = LEFT_KEYS.some((code) => held.has(code));
      const right = RIGHT_KEYS.some((code) => held.has(code));
      return Number(right) - Number(left);
    },
  };
})();
