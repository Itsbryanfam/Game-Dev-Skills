"use strict";

const context = document.getElementById("screen").getContext("2d");

const STARS = Array.from({ length: 90 }, () => ({
  x: Math.random() * WIDTH,
  y: Math.random() * HEIGHT,
  size: Math.random() < 0.15 ? 2 : 1,
  speed: 10 + Math.random() * 40,
}));

function drawBackground(elapsed) {
  context.fillStyle = "#0b1020";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "#5c6a99";
  for (const star of STARS) {
    context.fillRect(star.x, (star.y + star.speed * elapsed) % HEIGHT, star.size, star.size);
  }
}

function drawShip() {
  context.save();
  context.translate(game.shipX, SHIP_Y);
  context.fillStyle = "#4fe3c1";
  context.beginPath();
  context.moveTo(0, -SHIP_HALF_HEIGHT);
  context.lineTo(SHIP_HALF_WIDTH, SHIP_HALF_HEIGHT);
  context.lineTo(-SHIP_HALF_WIDTH, SHIP_HALF_HEIGHT);
  context.closePath();
  context.fill();
  context.fillStyle = "#0b1020";
  context.fillRect(-3, -2, 6, 10);
  context.restore();
}

function drawRock(rock) {
  context.save();
  context.translate(rock.x, rock.y);
  context.rotate(rock.angle);
  context.beginPath();
  rock.shape.forEach((scale, i) => {
    const angle = (i / rock.shape.length) * Math.PI * 2;
    context.lineTo(Math.cos(angle) * rock.radius * scale, Math.sin(angle) * rock.radius * scale);
  });
  context.closePath();
  context.fillStyle = "#8d7b6c";
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = "#c9b8a6";
  context.stroke();
  context.restore();
}

function drawText(text, x, y, size, color = "#fff", align = "center") {
  context.font = `bold ${size}px monospace`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function drawTitle() {
  drawText("ROCK DODGE", WIDTH / 2, 170, 80, "#ffd166");
  drawText("Survive the falling rocks", WIDTH / 2, 250, 24);
  drawText("Move: Left / Right or A / D     Restart: R", WIDTH / 2, 295, 20, "#aab4d8");
  drawText("Press Enter or Space to start", WIDTH / 2, 370, 28, "#4fe3c1");
}

function drawGameOver() {
  context.fillStyle = "rgba(5, 8, 18, 0.7)";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  drawText("GAME OVER", WIDTH / 2, 190, 72, "#ff6b6b");
  drawText(`Points: ${game.points}`, WIDTH / 2, 280, 40);
  drawText("Press R to play again", WIDTH / 2, 360, 28, "#4fe3c1");
}

function render(elapsed) {
  drawBackground(elapsed);
  if (game.screen === "title") {
    drawShip();
    drawTitle();
    return;
  }
  game.rocks.forEach(drawRock);
  drawShip();
  if (game.screen === "playing") {
    drawText(`Points: ${game.points}`, 16, 24, 24, "#fff", "left");
  } else {
    drawGameOver();
  }
}
