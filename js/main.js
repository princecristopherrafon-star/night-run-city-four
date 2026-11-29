
async function startGame() {
  const startButton = document.getElementById("start");

  try {
    console.log("Loading NIGHT RUN CITY FOUR...");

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

    // Initialize the 3D world.
    view.init();

    // Tell the controller that the world is ready.
    controller.setReady(true);

    // Bind keyboard, mobile and menu controls.
    controller.bind();

    // Register service worker.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("./sw.js")
        .catch(error => {
          console.warn("Service Worker registration failed:", error);
        });
    }

    // Fixed-step simulation.
    const FIXED_STEP = 1 / 60;
    const MAX_FRAME_TIME = 0.1;
    const MAX_STEPS = 5;

    let accumulator = 0;
    let simulationTime = 0;

    let animationFrameId = null;

    function animate() {
      animationFrameId = requestAnimationFrame(animate);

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
          accumulator += frameTime;

          accumulator = Math.min(
            accumulator,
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

        // Rendering continues even while paused or in the menu.
        view.render();

      } catch (error) {
        console.error("GAME LOOP ERROR:", error);

        accumulator = 0;
      }
    }

    animate();

    // Prevent duplicate animation loops if initialization is repeated.
    window.addEventListener("beforeunload", () => {
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }

      clock.stop();
    }, { once: true });

    console.log("NIGHT RUN CITY FOUR READY!");

  } catch (error) {
    console.error("GAME STARTUP FAILED:", error);

    const message =
      error?.stack ||
      error?.message ||
      String(error);

    alert(
      "GAME STARTUP ERROR:\n\n" + message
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
        
