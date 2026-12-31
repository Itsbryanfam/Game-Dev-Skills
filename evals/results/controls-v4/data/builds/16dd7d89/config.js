"use strict";

const CONFIG = Object.freeze({
  width: 960,
  height: 540,
  stepSeconds: 1 / 120,
  maxFrameSeconds: 0.1,
  pointsPerSecond: 10,

  ship: Object.freeze({
    y: 500,
    speed: 460,
    halfWidth: 20,
    noseHeight: 22,
    tailHeight: 16,
  }),

  rock: Object.freeze({
    minRadius: 14,
    maxRadius: 34,
    // Fall speed and spawn gap approach their limits without ever reaching
    // them, so the game keeps getting harder for as long as a round lasts.
    startSpeed: 180,
    limitSpeed: 700,
    speedRampSeconds: 60,
    speedJitter: 0.12,
    startInterval: 0.85,
    limitInterval: 0.18,
    intervalRampSeconds: 40,
  }),
});
