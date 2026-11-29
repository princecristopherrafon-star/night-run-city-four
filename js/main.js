
async function startGame() {
  const startButton = document.getElementById("start");

  let animationFrameId = null;
  let clock = null;
  let view = null;
  let controller = null;
  let isShuttingDown = false;

  try {
    console.log("Loading CS FIRE...");

    if (startButton) {
      startButton.disabled = true;
      startButton.textContent = "LOADING...";
    }

    // Load Three.js.
    const THREE = await import(
      "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"
    );

    // Load game modules.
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

    // Create game systems.
    const player = new Player();
    const score = new Score();
    const saveDAO = new SaveDAO();

    // Restore saved best time.
    score.best = saveDAO.getBest();

    // Create the 3D view.
    view = new GameView(THREE);

    // Create the main game controller.
    controller = new GameController(
      THREE,
      view,
      player,
      score,
      saveDAO
    );

    // Create the game clock.
    clock = new THREE.Clock();

    controller.setClock(clock);

    // Initialize the 3D world.
    view.init();

    // Tell the controller that initialization is complete.
    controller.setReady(true);

    // Register all game controls and lobby audio.
    controller.bind();

    // Register the service worker.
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

    // Fixed-step game simulation.
    const FIXED_STEP = 1 / 60;
    const MAX_FRAME_TIME = 0.1;
    const MAX_STEPS_PER_FRAME = 5;

    let accumulator = 0;
    let simulationTime = 0;

    // Main animation loop.
    function animate() {
      if (isShuttingDown) return;

      animationFrameId = requestAnimationFrame(animate);

      // Avoid unnecessary rendering while the tab is hidden.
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
          !controller.gameOver
        ) {
          accumulator += frameTime;

          // Prevent simulation backlog.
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

        // Render the scene even when the game is in the lobby
        // or paused.
        view.render();

      } catch (error) {
        console.error(
          "CS FIRE GAME LOOP ERROR:",
          error
        );

        accumulator = 0;
      }
    }

    // Start the animation loop.
    animate();

    // Cleanup when leaving the page.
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
    }

    window.addEventListener(
      "beforeunload",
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

// Start CS FIRE.
startGame();
