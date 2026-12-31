"use strict";

function logTelemetry(eventName, fields = {}) {
  console.log("TELEMETRY " + JSON.stringify({ e: eventName, ...fields }));
}
