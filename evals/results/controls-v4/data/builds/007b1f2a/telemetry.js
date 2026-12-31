"use strict";

function logEvent(name, fields = {}) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}
