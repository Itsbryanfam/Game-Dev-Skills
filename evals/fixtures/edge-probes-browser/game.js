// Known answers for the edge probes: this page keeps held keys through a
// focus loss on purpose, counts key repeats and records the buttons it saw
// clicked.
const canvas = document.getElementById("c");
const g = canvas.getContext("2d");
const held = new Set();
const clicks = [];
const playAgain = { label: "Play again", x: 400, y: 280, w: 160, h: 48 };
let x = 320;
let repeats = 0;
let focused = document.hasFocus();

addEventListener("keydown", (e) => {
  if (e.repeat) repeats += 1;
  held.add(e.code);
});
addEventListener("keyup", (e) => held.delete(e.code));
addEventListener("blur", () => { focused = false; });
addEventListener("focus", () => { focused = true; });
document.getElementById("restart").addEventListener("click", () => clicks.push("Restart"));
canvas.addEventListener("click", (e) => {
  const r = canvas.getBoundingClientRect();
  const px = e.clientX - r.left;
  const py = e.clientY - r.top;
  const b = playAgain;
  const inside = px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;
  clicks.push(inside ? b.label : `point ${Math.round(px)},${Math.round(py)}`);
});

function frame() {
  if (held.has("ArrowRight")) x += 2;
  if (held.has("ArrowLeft")) x -= 2;
  g.fillStyle = "#102030";
  g.fillRect(0, 0, 640, 360);
  g.fillStyle = "#e0c040";
  g.fillRect(x - 10, 290, 20, 20);
  g.fillStyle = "#406080";
  g.fillRect(playAgain.x, playAgain.y, playAgain.w, playAgain.h);
  g.fillStyle = "#ffffff";
  g.font = "20px sans-serif";
  g.fillText(playAgain.label, playAgain.x + 32, playAgain.y + 31);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.getPlayer = () => ({ x, y: 300 });
window.getState = () => ({ held: [...held].sort(), x, repeats, clicks: [...clicks], focused });
window.getButtons = () => [playAgain];
console.log("TELEMETRY " + JSON.stringify({ e: "start" }));
