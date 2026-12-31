"use strict";

const Input = (() => {
  const LEFT_KEYS = ["arrowleft", "a"];
  const RIGHT_KEYS = ["arrowright", "d"];
  const START_KEYS = ["enter", " "];
  const RESTART_KEYS = ["r"];

  const held = new Set();

  function listen({ onStart, onRestart }) {
    window.addEventListener("keydown", (event) => {
      // Leave browser shortcuts such as Ctrl+R alone.
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      const isMove = LEFT_KEYS.includes(key) || RIGHT_KEYS.includes(key);
      const isStart = START_KEYS.includes(key);
      if (!isMove && !isStart && !RESTART_KEYS.includes(key)) return;

      event.preventDefault();
      if (isMove) held.add(key);
      else if (event.repeat) return;
      else if (isStart) onStart();
      else onRestart();
    });

    window.addEventListener("keyup", (event) => held.delete(event.key.toLowerCase()));
    // A key released while the window is unfocused never sends keyup.
    window.addEventListener("blur", () => held.clear());
  }

  function direction() {
    const left = LEFT_KEYS.some((key) => held.has(key));
    const right = RIGHT_KEYS.some((key) => held.has(key));
    return Number(right) - Number(left);
  }

  return { listen, direction };
})();
