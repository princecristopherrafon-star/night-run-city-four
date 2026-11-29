
async function startGame() {
  const startButton = document.getElementById("start");

  let animationFrameId = null;
  let clock = null;
  let view = null;
  let controller = null;
  let audioManager = null;
  let isShuttingDown = false;
  let simulationFaulted = false;

  try {
    console.log("Loading CS FIRE...");

    if (startButton) {
      startButton.disabled = true;
      startButton.textContent = "LOADING...";
    }

    const THREE = await import(
      "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"
    );

    const [
      { default: Player },
      { default: Score },
      { default: SaveDAO },
      { default: GameView },
      { default: GameController },
      { default: AudioManager }
    ] = await Promise.all([
      import("./models/Player.js"),
      import("./models/Score.js"),
      import("./dao/SaveDAO.js"),
      import("./views/GameView.js"),
      import("./controllers/GameController.js"),
      import("./controllers/AudioManager.js")
    ]);

    const player = new Player();
    const score = new Score();
    const saveDAO = new SaveDAO();

    score.best = saveDAO.getBest();

    view = new GameView(THREE);

    controller = new GameController(
      THREE,
      view,
      player,
      score,
      saveDAO
    );

    // Connect the dedicated audio manager.
    audioManager = new AudioManager();
    audioManager.attach(controller);

    clock = new THREE.Clock();

    controller.setClock(clock);

    // Initialize the 3D world.
    view.init();

    controller.setReady(true);

    // AudioManager handles all controller bindings,
    // including the single MUSIC ON / MUSIC OFF listener.
    controller.bind();

    // Register service worker.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("./sw.js")
        .then(registration => {
          console.log(
            "CS FIRE Service Worker registered:",
            registration.scope
          );
        })
        .catch(error => {
          console.warn(
            "CS FIRE Service Worker registration failed:",
            error
          );
        });
    }

    // ==========================================
    // FIXED-STEP GAME LOOP
    // ==========================================

    const FIXED_STEP = 1 / 60;
    const MAX_FRAME_TIME = 0.1;
    const MAX_STEPS_PER_FRAME = 5;

    let accumulator = 0;
    let simulationTime = 0;

    function animate() {
      if (isShuttingDown) return;

      animationFrameId = requestAnimationFrame(animate);

      if (document.hidden) {
        accumulator = 0;
        clock.getDelta();
        return;
      }

      const frameTime = Math.min(
        Math.max(clock.getDelta(), 0),
        MAX_FRAME_TIME
      );

      try {
        if (
          controller.playing &&
          !controller.paused &&
          !controller.gameOver &&
          !simulationFaulted
        ) {
          accumulator += frameTime;

          accumulator = Math.min(
            accumulator,
            FIXED_STEP * MAX_STEPS_PER_FRAME
          );

          let steps = 0;

          while (
            accumulator >= FIXED_STEP &&
            steps < MAX_STEPS_PER_FRAME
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

        view.render();

      } catch (error) {
        console.error(
          "CS FIRE GAME LOOP ERROR:",
          error
        );

        accumulator = 0;
        simulationFaulted = true;

        // Stop repeated update errors.
        // The page remains available for inspection/reload.
        console.error(
          "CS FIRE simulation stopped after a fatal update error."
        );
      }
    }

    animate();

    // ==========================================
    // CLEANUP
    // ==========================================

    function shutdown() {
      if (isShuttingDown) return;

      isShuttingDown = true;

      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }

      if (clock) {
        clock.stop();
      }

      audioManager?.destroy();

      // Release Three.js resources and renderer.
      view?.dispose?.();
    }

    window.addEventListener(
      "beforeunload",
      shutdown,
      { once: true }
    );

    window.addEventListener(
      "pagehide",
      shutdown,
      { once: true }
    );

    console.log("CS FIRE READY!");

    if (startButton) {
      startButton.disabled = false;
      startButton.textContent = "START GAME";
    }

  } catch (error) {
    console.error(
      "CS FIRE STARTUP FAILED:",
      error
    );

    // Clean up anything initialized before the failure.
    try {
      audioManager?.destroy();
      view?.dispose?.();
      clock?.stop();
    } catch (cleanupError) {
      console.warn(
        "CS FIRE startup cleanup warning:",
        cleanupError
      );
    }

    const message =
      error?.stack ||
      error?.message ||
      String(error);

    if (startButton) {
      startButton.disabled = false;
      startButton.textContent = "RELOAD GAME";

      startButton.onclick = () => {
        window.location.reload();
      };
    }

    alert(
      "CS FIRE STARTUP ERROR:\n\n" + message
    );
  }
}

startGame();
    
