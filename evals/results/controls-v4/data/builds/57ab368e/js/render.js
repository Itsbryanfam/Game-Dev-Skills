"use strict";

const context = document.getElementById("screen").getContext("2d");

const STARS = Array.from({ length: 90 }, () => ({
  x: Math.random() * FIELD.width,
  y: Math.random() * FIELD.height,
  size: Math.random() < 0.85 ? 1 : 2,
}));

function drawBackground() {
  context.fillStyle = "#0b1020";
  context.fillRect(0, 0, FIELD.width, FIELD.height);
  context.fillStyle = "#56638f";
  for (const star of STARS) {
    context.fillRect(star.x, star.y, star.size, star.size);
  }
}

function tracePolygon(points) {
  context.beginPath();
  for (const point of points) {
    context.lineTo(point.x, point.y);
  }
  context.closePath();
}

function drawShip() {
  context.save();
  context.translate(state.shipX, SHIP.y);
  context.fillStyle = state.screen === "over" ? "#ff5d5d" : "#5ee6ff";
  tracePolygon([
    { x: 0, y: -22 },
    { x: SHIP.halfWidth, y: 18 },
    { x: 0, y: 10 },
    { x: -SHIP.halfWidth, y: 18 },
  ]);
  context.fill();
  context.fillStyle = "#0b1020";
  context.beginPath();
  context.arc(0, -3, 4, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function drawRock(rock) {
  context.save();
  context.translate(rock.x, rock.y);
  context.rotate(rock.angle);
  context.fillStyle = "#8d7b6c";
  context.strokeStyle = "#d3bfa8";
  context.lineWidth = 2;
  tracePolygon(rock.outline);
  context.fill();
  context.stroke();
  context.restore();
}

function drawText(text, x, y, size, color = "#fff", align = "center") {
  context.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function drawTitle() {
  drawText("ROCK DODGE", FIELD.width / 2, 170, 72, "#5ee6ff");
  drawText("Dodge the falling rocks. Survive to score.", FIELD.width / 2, 250, 22);
  drawText("Move: Left / Right or A / D     Restart: R", FIELD.width / 2, 295, 20, "#aab4d6");
  drawText("Press Enter or Space to start", FIELD.width / 2, 375, 28, "#ffd866");
}

function drawGameOver() {
  context.fillStyle = "rgba(5, 8, 18, 0.7)";
  context.fillRect(0, 0, FIELD.width, FIELD.height);
  drawText("GAME OVER", FIELD.width / 2, 180, 64, "#ff5d5d");
  drawText(`Points: ${state.points}`, FIELD.width / 2, 265, 36);
  drawText("Press R, Enter or Space to play again", FIELD.width / 2, 350, 24, "#ffd866");
}

function render() {
  drawBackground();
  if (state.screen === "title") {
    drawTitle();
    drawShip();
    return;
  }
  state.rocks.forEach(drawRock);
  drawShip();
  if (state.screen === "over") {
    drawGameOver();
  } else {
    drawText(`Points: ${state.points}`, 20, 30, 24, "#fff", "left");
  }
}
