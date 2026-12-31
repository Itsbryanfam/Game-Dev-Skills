"use strict";

const context = document.getElementById("screen").getContext("2d");

const stars = Array.from({ length: 90 }, () => ({
  x: Math.random() * CONFIG.width,
  y: Math.random() * CONFIG.height,
  size: Math.random() < 0.85 ? 1 : 2,
  speed: 8 + Math.random() * 30,
}));

function drawBackground(time) {
  context.fillStyle = "#0b0e1a";
  context.fillRect(0, 0, CONFIG.width, CONFIG.height);
  context.fillStyle = "#8c96b8";
  for (const star of stars) {
    context.fillRect(star.x, (star.y + star.speed * time) % CONFIG.height, star.size, star.size);
  }
}

function tracePolygon(points) {
  context.beginPath();
  for (const point of points) context.lineTo(point.x, point.y);
  context.closePath();
}

function drawShip(time) {
  const { y, halfHeight } = CONFIG.ship;
  const x = game.shipX;
  const flame = 9 + Math.sin(time * 30) * 3;

  context.fillStyle = "#ffb347";
  tracePolygon([
    { x: x - 7, y: y + halfHeight },
    { x: x + 7, y: y + halfHeight },
    { x, y: y + halfHeight + flame },
  ]);
  context.fill();

  context.fillStyle = "#5ee7ff";
  tracePolygon(shipVertices());
  context.fill();

  context.fillStyle = "#0b0e1a";
  context.beginPath();
  context.arc(x, y + 4, 5, 0, Math.PI * 2);
  context.fill();
}

function drawRock(rock) {
  const corners = rock.outline.map((scale, i) => {
    const angle = rock.angle + (i / rock.outline.length) * Math.PI * 2;
    return {
      x: rock.x + Math.cos(angle) * rock.radius * scale,
      y: rock.y + Math.sin(angle) * rock.radius * scale,
    };
  });
  context.fillStyle = "#8a7563";
  context.strokeStyle = "#d1b89f";
  context.lineWidth = 2;
  tracePolygon(corners);
  context.fill();
  context.stroke();
}

function drawText(text, x, y, size, color = "#f2f4ff", align = "center") {
  context.font = `bold ${size}px monospace`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function drawPanel() {
  context.fillStyle = "rgba(5, 7, 15, 0.72)";
  context.fillRect(0, 0, CONFIG.width, CONFIG.height);
}

function drawTitleScreen() {
  const center = CONFIG.width / 2;
  drawText("ROCK DODGE", center, 180, 72, "#5ee7ff");
  drawText("Dodge the falling rocks. Survive to score.", center, 265, 22);
  drawText("Move: Left / Right or A / D", center, 310, 20, "#aab3d1");
  drawText("Restart: R", center, 340, 20, "#aab3d1");
  drawText("Press Enter or Space to start", center, 410, 26, "#ffd166");
}

function drawGameOverScreen() {
  const center = CONFIG.width / 2;
  drawPanel();
  drawText("GAME OVER", center, 190, 64, "#ff6b6b");
  drawText(`Points: ${game.points}`, center, 280, 36);
  drawText("Press R to play again", center, 370, 26, "#ffd166");
}

function render(time) {
  drawBackground(time);

  if (game.screen === "title") {
    drawShip(time);
    drawTitleScreen();
    return;
  }

  game.rocks.forEach(drawRock);
  drawShip(time);

  if (game.screen === "playing") {
    drawText(`Points: ${game.points}`, 20, 28, 24, "#f2f4ff", "left");
  } else {
    drawGameOverScreen();
  }
}
