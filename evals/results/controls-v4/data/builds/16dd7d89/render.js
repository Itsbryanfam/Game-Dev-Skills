"use strict";

const Renderer = (() => {
  const { width, height, ship } = CONFIG;
  const canvas = document.getElementById("screen");
  const context = canvas.getContext("2d");
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  context.scale(pixelRatio, pixelRatio);

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    size: Math.random() < 0.85 ? 1.5 : 2.5,
  }));

  function fillPolygon(points, fill, stroke) {
    context.beginPath();
    points.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    if (stroke) {
      context.strokeStyle = stroke;
      context.lineWidth = 2;
      context.stroke();
    }
  }

  function text(content, x, y, size, color = "#e8eefc", align = "center") {
    context.font = `bold ${size}px "Trebuchet MS", system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(content, x, y);
  }

  function drawBackground() {
    context.fillStyle = "#0b1026";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#54608c";
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);
  }

  function drawShip(x, y, isHit) {
    if (!isHit) {
      fillPolygon(
        [[x - 7, y + ship.tailHeight], [x, y + ship.tailHeight + 14], [x + 7, y + ship.tailHeight]],
        "#ffb13b",
      );
    }
    fillPolygon(shipOutline(x, y), isHit ? "#ff5a5a" : "#6ee7ff", "#e8fbff");
  }

  function drawRock(rock) {
    const points = rock.outline.map(([dx, dy]) => [rock.x + dx, rock.y + dy]);
    fillPolygon(points, "#8d7b6c", "#c7b4a1");
  }

  function drawOverlay(title, lines) {
    context.fillStyle = "rgba(5, 8, 20, 0.72)";
    context.fillRect(0, 0, width, height);
    text(title, width / 2, 170, 64, "#ffd166");
    lines.forEach((line, index) => text(line, width / 2, 260 + index * 46, 26));
  }

  function draw({ mode, x, rocks, points }) {
    drawBackground();
    for (const rock of rocks) drawRock(rock);
    drawShip(x, ship.y, mode === "over");

    if (mode === "title") {
      drawOverlay("ROCK DODGE", [
        "Dodge the falling rocks for as long as you can",
        "Move: Left / Right or A / D      Restart: R",
        "Press Enter or Space to start",
      ]);
    } else if (mode === "over") {
      drawOverlay("GAME OVER", [`Points: ${points}`, "Press R, Enter or Space to play again"]);
    } else {
      text(`Points: ${points}`, 18, 26, 24, "#e8eefc", "left");
    }
  }

  return { draw };
})();

// Shared by drawing and collision so the hull the player sees is the hull that gets hit.
function shipOutline(x, y) {
  const { halfWidth, noseHeight, tailHeight } = CONFIG.ship;
  return [
    [x, y - noseHeight],
    [x + halfWidth, y + tailHeight],
    [x - halfWidth, y + tailHeight],
  ];
}
