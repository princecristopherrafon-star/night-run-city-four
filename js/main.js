async function startGame() {
const startButton = document.getElementById("start");

try {
console.log("YUDIPARTMENT: Loading 3D engine...");

// Load Three.js safely.
const THREE = await import(
  "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"
);

console.log("YUDIPARTMENT: Three.js loaded.");

const [
  { default: Player },
  { default: Score },
  { default: SaveDAO },
  { default: GameView },
  { default: GameController }
] = await Promise.all([
  import("./models/Player.js"),
  import("./models/Score.js"),
  import("./dao/SaveDAO.js"),
  import("./views/GameView.js"),
  import("./controllers/GameController.js")
]);

const player = new Player();
const score = new Score();
const saveDAO = new SaveDAO();

score.best = saveDAO.getBest();

const view = new GameView(THREE);

const controller = new GameController(
  THREE,
  view,
  player,
  score,
  saveDAO
);

const clock = new THREE.Clock();
controller.setClock(clock);

console.log("YUDIPARTMENT: Creating 3D world...");

view.init();

controller.setReady(true);
controller.bind();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("./sw.js")
    .catch(error => {
      console.warn("Service Worker:", error);
    });
}

let animationStarted = false;

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.04);
  const time = clock.elapsedTime;

  controller.update(dt, time);
  view.render();
}

if (!animationStarted) {
  animationStarted = true;
  animate();
}

console.log("YUDIPARTMENT READY");

} catch (error) {
console.error("YUDIPARTMENT STARTUP FAILED:", error);

const message = error?.message || String(error);

alert("GAME STARTUP ERROR:\n\n" + message);

if (startButton) {
  startButton.disabled = false;
  startButton.textContent = "RELOAD GAME";
  startButton.onclick = () => window.location.reload();
}

}
}

startGame();
