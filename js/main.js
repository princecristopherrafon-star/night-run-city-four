
async function startGame() {
  const startButton = document.getElementById("start");

  try {
    console.log("Loading 3D engine...");

    const THREE = await import(
      "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"
    );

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

    // Smooth fixed-step game simulation.
    const FIXED_STEP = 1 / 60;
    const MAX_FRAME_TIME = 0.1;
    const MAX_STEPS = 5;

    let accumulator = 0;
    let simulationTime = 0;

    
function animate() {
  requestAnimationFrame(animate);

  const frameTime = Math.min(
    clock.getDelta(),
    MAX_FRAME_TIME
  );

  try {
    if (
      controller.playing &&
      !controller.paused &&
      !controller.gameOver
    ) {
      accumulator = Math.min(
        accumulator + frameTime,
        FIXED_STEP * MAX_STEPS
      );

      let steps = 0;

      while (
        accumulator >= FIXED_STEP &&
        steps < MAX_STEPS
      ) {
        simulationTime += FIXED_STEP;

        controller.update(
          FIXED_STEP,
          simulationTime
        );

        accumulator -= FIXED_STEP;
        steps++;
      }
    } else {
      accumulator = 0;
    }
  } catch (error) {
    console.error("GAME UPDATE ERROR:", error);
    accumulator = 0;
  }

  // Always render, even if a game update fails.
  view.render();
}
    

    animate();

    console.log("NIGHT RUN CITY FOUR READY!");

  } catch (error) {
    console.error("GAME STARTUP FAILED:", error);
alert(
  "GAME STARTUP ERROR:\n\n" +
  (error?.stack || error?.message || String(error))
);

    if (startButton) {
      startButton.disabled = false;
      startButton.textContent = "RELOAD GAME";

      startButton.onclick = () => {
        window.location.reload();
      };
    }
  }
}

startGame();
