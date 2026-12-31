"use strict";

// Read by external replay and analytics tools: event names and fields are a contract.
function logTelemetry(name, fields = {}) {
  console.log("TELEMETRY " + JSON.stringify({ e: name, ...fields }));
}
