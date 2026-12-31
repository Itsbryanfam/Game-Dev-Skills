"use strict";

const CONFIG = Object.freeze({
  width: 960,
  height: 540,
  stepSeconds: 1 / 60,
  maxFrameSeconds: 0.1,
  pointsPerSecond: 10,

  shipSpeed: 430,
  shipY: 500,
  // Outline relative to the ship's position; used for both drawing and collision.
  shipShape: [
    { x: 0, y: -22 },
    { x: 18, y: 16 },
    { x: -18, y: 16 },
  ],
  shipHalfWidth: 18,

  rockMinRadius: 14,
  rockMaxRadius: 34,
  rockSpeedStart: 170,
  rockSpeedMax: 520,
  rockSpeedSpread: 0.15,
  spawnIntervalStart: 0.75,
  spawnIntervalMin: 0.2,
  // Seconds of survival until rocks reach top speed and spawn rate.
  rampSeconds: 90,
});
