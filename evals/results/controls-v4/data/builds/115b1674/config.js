"use strict";

const WIDTH = 960;
const HEIGHT = 540;

const SHIP_HALF_WIDTH = 18;
// Corners of the ship relative to its position; used for both drawing and collision.
const SHIP_SHAPE = [
  { x: 0, y: -22 },
  { x: SHIP_HALF_WIDTH, y: 16 },
  { x: -SHIP_HALF_WIDTH, y: 16 },
];
