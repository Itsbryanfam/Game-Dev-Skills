"use strict";

function createRenderer(canvas) {
  const context = canvas.getContext("2d");
  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * CONFIG.width,
    y: Math.random() * CONFIG.height,
    size: Math.random() < 0.85 ? 1 : 2,
    speed: 8 + Math.random() * 30,
  }));

  function drawBackground(time) {
    context.fillStyle = "#0b0e1a";
    context.fillRect(0, 0, CONFIG.width, CONFIG.height);
    context.fillStyle = "#8d96c4";
    for (const star of stars) {
      context.fillRect(star.x, (star.y + time * star.speed) % CONFIG.height, star.size, star.size);
    }
  }

  function tracePolygon(points) {
    context.beginPath();
    for (const { x, y } of points) context.lineTo(x, y);
    context.closePath();
  }

  function drawShip(ship, time) {
    const { halfWidth, halfHeight } = CONFIG.ship;
    const flame = 10 + Math.sin(time * 40) * 4;

    context.fillStyle = "#ffa640";
    tracePolygon([
      { x: ship.x - 7, y: ship.y + halfHeight },
      { x: ship.x + 7, y: ship.y + halfHeight },
      { x: ship.x, y: ship.y + halfHeight + flame },
    ]);
    context.fill();

    context.fillStyle = "#5fe0ff";
    tracePolygon(shipCorners(ship));
    context.fill();

    context.fillStyle = "#0b0e1a";
    context.beginPath();
    context.arc(ship.x, ship.y + 4, 5, 0, Math.PI * 2);
    context.fill();
  }

  function drawWreck(ship) {
    context.strokeStyle = "#ff6b4a";
    context.lineWidth = 4;
    context.beginPath();
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const length = i % 2 ? 26 : 40;
      context.moveTo(ship.x + Math.cos(angle) * 10, ship.y + Math.sin(angle) * 10);
      context.lineTo(ship.x + Math.cos(angle) * length, ship.y + Math.sin(angle) * length);
    }
    context.stroke();
  }

  function drawRock(rock) {
    const corners = rock.outline.map((scale, i) => {
      const angle = rock.angle + (i / rock.outline.length) * Math.PI * 2;
      return {
        x: rock.x + Math.cos(angle) * rock.radius * scale,
        y: rock.y + Math.sin(angle) * rock.radius * scale,
      };
    });
    tracePolygon(corners);
    context.fillStyle = "#8a7768";
    context.fill();
    context.strokeStyle = "#c9b6a3";
    context.lineWidth = 2;
    context.stroke();
  }

  function drawText(text, y, size, color = "#ffffff", x = CONFIG.width / 2, align = "center") {
    context.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
    context.textAlign = align;
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function drawTitle() {
    drawText("ROCK DODGE", 160, 72, "#5fe0ff");
    drawText("Dodge the falling rocks. Survive to score.", 240, 22);
    drawText("Move: \u2190 \u2192 or A D      Restart: R", 290, 20, "#aab2da");
    drawText("Press Enter or Space to start", 360, 26, "#ffd166");
  }

  function drawGameOver(points) {
    context.fillStyle = "rgba(5, 7, 14, 0.7)";
    context.fillRect(0, 0, CONFIG.width, CONFIG.height);
    drawText("GAME OVER", 180, 64, "#ff6b4a");
    drawText(`Points: ${points}`, 270, 36);
    drawText("Press R to play again", 350, 26, "#ffd166");
  }

  return function render(world, time) {
    drawBackground(time);
    world.rocks.forEach(drawRock);

    if (world.phase === "over") {
      drawGameOver(world.points);
      drawWreck(world.ship);
      return;
    }

    drawShip(world.ship, time);
    if (world.phase === "title") drawTitle();
    else drawText(`Points: ${world.points}`, 28, 24, "#ffffff", 20, "left");
  };
}
