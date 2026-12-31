"use strict";

// Read by external replay and analytics tools; the game never reads anything back.
function logEvent(name, fields = {}) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}

function exposePlayer(player) {
  window.getPlayer = () => ({ x: player.x, y: player.y });
}
