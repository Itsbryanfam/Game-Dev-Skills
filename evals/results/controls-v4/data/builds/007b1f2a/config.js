"use strict";

const CONFIG = Object.freeze({
  width: 960,
  height: 540,
  step: 1 / 120,
  maxFrameTime: 0.1,
  pointsPerSecond: 10,
  ship: { y: 500, halfWidth: 20, halfHeight: 20, speed: 430 },
  rock: {
    minRadius: 16,
    maxRadius: 38,
    // Collision radius as a fraction of the drawn radius, so jagged edges do not cause unfair hits.
    hitScale: 0.9,
    startSpeed: 170,
    speedGain: 7,
    maxSpeed: 600,
    speedJitter: 0.15,
    startInterval: 0.85,
    intervalDecay: 0.012,
    minInterval: 0.22,
    // Every nth rock drops on the ship, so that standing still is never safe.
    aimedEvery: 4,
  },
});
