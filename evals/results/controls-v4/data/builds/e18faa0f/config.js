"use strict";

const CONFIG = Object.freeze({
  width: 960,
  height: 540,
  stepSeconds: 1 / 120,
  maxFrameSeconds: 0.25,
  pointsPerSecond: 10,

  ship: { y: 490, halfWidth: 20, halfHeight: 24, speed: 430 },

  rock: { minRadius: 16, maxRadius: 34, speedJitter: 0.12 },

  // Each value eases from `start` toward `limit`, so it keeps getting harder
  // for the whole round without ever becoming unplayable.
  fallSpeed: { start: 180, limit: 620, easeSeconds: 50 },
  spawnInterval: { start: 0.85, limit: 0.22, easeSeconds: 45 },
});
