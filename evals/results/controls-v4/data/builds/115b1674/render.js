"use strict";

const STARS = Array.from({ length: 80 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  size: Math.random() < 0.15 ? 2 : 1,
}));

const context = document.getElementById("screen").getContext("2d");

function tracePolygon(points) {
  context.beginPath();
  for (const point of points) {
    context.lineTo(point.x, point.y);
  }
  context.closePath();
}

function drawBackground() {
  context.fillStyle = "#0b1020";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#5b6b99";
  for (const star of STARS) {
    context.fillRect(star.x, star.y, star.size, star.size);
  }
}

function drawShip(ship) {
  context.save();
  context.translate(ship.x, ship.y);
  tracePolygon(SHIP_SHAPE);
  context.fillStyle = "#4ee1ff";
  context.fill();
  context.fillStyle = "#0b1020";
  context.fillRect(-3, -4, 6, 10);
  context.restore();
}

function drawRock(rock) {
  context.save();
  context.translate(rock.x, rock.y);
  context.rotate(rock.angle);
  tracePolygon(rock.outline);
  context.fillStyle = "#9a8070";
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = "#d9c3ae";
  context.stroke();
  context.restore();
}

function drawText(text, y, size, color = "#ffffff") {
  context.font = `bold ${size}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, WIDTH / 2, y);
}

function drawScene(state) {
  drawBackground();

  if (state.screen === "title") {
    drawText("ROCK DODGE", 170, 72, "#4ee1ff");
    drawText("Dodge the falling rocks for as long as you can", 260, 24);
    drawText("Move: Left / Right or A / D        Restart: R", 305, 20, "#aab4d4");
    drawText("Press Enter or Space to start", 390, 28, "#ffd166");
    drawShip(state.ship);
    return;
  }

  for (const rock of state.rocks) {
    drawRock(rock);
  }
  drawShip(state.ship);

  context.font = "bold 24px system-ui, sans-serif";
  context.textAlign = "left";
  context.textBaseline = "top";
  context.fillStyle = "#ffffff";
  context.fillText(`Points: ${state.points}`, 16, 14);

  if (state.screen === "over") {
    context.fillStyle = "rgba(5, 8, 18, 0.72)";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawText("GAME OVER", 190, 64, "#ff6b6b");
    drawText(`Points: ${state.points}`, 275, 36);
    drawText("Press R to play again", 360, 28, "#ffd166");
  }
}
