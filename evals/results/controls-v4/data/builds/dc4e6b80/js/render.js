"use strict";

const renderer = (() => {
  const context = document.getElementById("screen").getContext("2d");
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * CONFIG.width,
    y: Math.random() * CONFIG.height,
    size: 1 + Math.random() * 1.2,
  }));

  function tracePolygon(points) {
    context.beginPath();
    points.forEach((p, i) => (i === 0 ? context.moveTo(p.x, p.y) : context.lineTo(p.x, p.y)));
    context.closePath();
  }

  function drawBackground() {
    context.fillStyle = "#0b0e1f";
    context.fillRect(0, 0, CONFIG.width, CONFIG.height);
    context.fillStyle = "#4a5278";
    for (const star of stars) context.fillRect(star.x, star.y, star.size, star.size);
  }

  function drawShip(ship) {
    context.save();
    context.translate(ship.x, ship.y);
    tracePolygon(CONFIG.shipShape);
    context.fillStyle = "#5ee6ff";
    context.fill();
    context.fillStyle = "#0b0e1f";
    context.beginPath();
    context.arc(0, 2, 5, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawRock(rock) {
    context.save();
    context.translate(rock.x, rock.y);
    context.rotate(rock.angle);
    tracePolygon(rock.outline);
    context.fillStyle = "#8d7b6c";
    context.fill();
    context.lineWidth = 3;
    context.strokeStyle = "#c4ae98";
    context.stroke();
    context.restore();
  }

  function drawText(text, y, size, color = "#ffffff", x = CONFIG.width / 2, align = "center") {
    context.font = `bold ${size}px system-ui, sans-serif`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function dim() {
    context.fillStyle = "rgba(5, 6, 15, 0.7)";
    context.fillRect(0, 0, CONFIG.width, CONFIG.height);
  }

  return {
    draw(screen, world) {
      drawBackground();
      world.rocks.forEach(drawRock);
      drawShip(world.ship);

      if (screen === "title") {
        drawText("ROCK DODGE", 170, 72, "#5ee6ff");
        drawText("Dodge the falling rocks. Survive to score.", 250, 24);
        drawText("Move: Left / Right arrows or A / D", 300, 20, "#aab2d5");
        drawText("Restart: R", 330, 20, "#aab2d5");
        drawText("Press Enter or Space to start", 400, 28, "#ffd166");
      } else if (screen === "playing") {
        drawText(`Points: ${world.points}`, 28, 24, "#ffffff", 20, "left");
      } else {
        dim();
        drawText("GAME OVER", 190, 64, "#ff6b6b");
        drawText(`Points: ${world.points}`, 270, 36);
        drawText("Press R to play again", 360, 28, "#ffd166");
      }
    },
  };
})();
