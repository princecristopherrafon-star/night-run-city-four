async function initializeCSFire() {
  const startButton = document.getElementById("start");

  let animationFrameId = null;
  let clock = null;
  let view = null;
  let controller = null;
  let audioManager = null;

  let isShuttingDown = false;
  let simulationFaulted = false;

  let previewScene = null;
  let previewCamera = null;
  let previewRenderer = null;
  let previewAvatar = null;
  let previewPlayer = null;
  let previewFloor = null;
  let previewResizeHandler = null;
  let previewElapsed = 0;

  let selectedCharacterIndex = 0;
  let selectedMode = "endless";

  const characterDescriptions = [
    "LONG RANGE SPECIALIST",
    "TACTICAL ASSAULT LEADER",
    "CLOSE COMBAT SPECIALIST",
    "ELITE SPECIAL OPERATIONS"
  ];

  const characterNameElement =
    document.getElementById("characterName");

  const characterDescriptionElement =
    document.getElementById("characterDescription");

  const characterNumberElement =
    document.getElementById("characterNumber");

  const selectedOperatorElement =
    document.getElementById("selectedOperatorShort");

  const selectedModeElement =
    document.getElementById("selectedModeName");

  const previewContainer =
    document.getElementById("characterPreview");

  const previewLoading =
    previewContainer?.querySelector(".preview-loading");

  const previousCharacterButton =
    document.getElementById("previousCharacter");

  const nextCharacterButton =
    document.getElementById("nextCharacter");

  const modeButtons = Array.from(
    document.querySelectorAll(".mode-button[data-mode]")
  );

  function updateCharacterLabels(PLAYER_MODELS) {
    const character = PLAYER_MODELS[selectedCharacterIndex];

    if (!character) return;

    if (characterNameElement) {
      characterNameElement.textContent = character.name;
    }

    if (characterDescriptionElement) {
      characterDescriptionElement.textContent =
        characterDescriptions[selectedCharacterIndex] ||
        "COMBAT OPERATOR";
    }

    if (characterNumberElement) {
      characterNumberElement.textContent =
        String(selectedCharacterIndex + 1).padStart(2, "0");
    }

    if (selectedOperatorElement) {
      selectedOperatorElement.textContent =
        character.name.split(" ")[0];
    }
  }

  function resizeLobbyPreview() {
    if (
      !previewContainer ||
      !previewRenderer ||
      !previewCamera
    ) {
      return;
    }

    const width = Math.max(
      1,
      previewContainer.clientWidth
    );

    const height = Math.max(
      1,
      previewContainer.clientHeight
    );

    previewCamera.aspect = width / height;
    previewCamera.updateProjectionMatrix();

    previewRenderer.setSize(width, height, false);
  }

  function destroyLobbyPreview() {
    if (previewResizeHandler) {
      window.removeEventListener(
        "resize",
        previewResizeHandler
      );

      previewResizeHandler = null;
    }

    if (previewAvatar) {
      previewAvatar.dispose();
      previewAvatar = null;
    }

    if (previewScene && previewFloor) {
      previewScene.remove(previewFloor);

      previewFloor.geometry?.dispose();
      previewFloor.material?.dispose();

      previewFloor = null;
    }

    if (previewRenderer) {
      previewRenderer.dispose();

      previewRenderer.domElement.remove();
      previewRenderer = null;
    }

    previewScene = null;
    previewCamera = null;
    previewPlayer = null;
  }

  function createLobbyPreview(THREE, PlayerAvatar) {
    if (!previewContainer) {
      console.warn(
        "CS FIRE: Character preview container not found."
      );
      return;
    }

    try {
      previewScene = new THREE.Scene();

      previewCamera = new THREE.PerspectiveCamera(
        32,
        1,
        0.1,
        40
      );

      previewCamera.position.set(0, 1.55, 6.8);
      previewCamera.lookAt(0, 1.32, 0);

      previewRenderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        depth: true,
        stencil: false
      });

      previewRenderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, 1.25)
      );

      previewRenderer.outputColorSpace =
        THREE.SRGBColorSpace;

      previewRenderer.toneMapping =
        THREE.ACESFilmicToneMapping;

      previewRenderer.toneMappingExposure = 1.12;

      previewRenderer.setClearColor(0x000000, 0);

      previewRenderer.domElement.style.display = "block";
      previewRenderer.domElement.style.width = "100%";
      previewRenderer.domElement.style.height = "100%";
      previewRenderer.domElement.style.pointerEvents = "none";

      previewContainer.appendChild(
        previewRenderer.domElement
      );

      const ambient = new THREE.HemisphereLight(
        0xdceaff,
        0x202b3b,
        2.1
      );

      previewScene.add(ambient);

      const keyLight = new THREE.DirectionalLight(
        0xffe0c4,
        2.7
      );

      keyLight.position.set(-3.5, 6, 4);
      previewScene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(
        0x55baff,
        2.0
      );

      rimLight.position.set(4, 3, -4);
      previewScene.add(rimLight);

      previewFloor = new THREE.Mesh(
        new THREE.CircleGeometry(1.85, 32),
        new THREE.MeshStandardMaterial({
          color: 0x1a2a3c,
          roughness: 0.48,
          metalness: 0.55,
          transparent: true,
          opacity: 0.75
        })
      );

      previewFloor.rotation.x = -Math.PI / 2;
      previewFloor.position.y = -0.035;

      previewScene.add(previewFloor);

      previewPlayer = {
        x: 0,
        y: 1.7,
        z: 0,
        yaw: -Math.PI,
        velocity: {
          x: 0,
          y: 0,
          z: 0
        },
        jumpActive: false
      };

      previewAvatar = new PlayerAvatar(
        THREE,
        previewScene,
        previewPlayer
      );

      previewAvatar.setCharacter(
        selectedCharacterIndex
      );

      previewResizeHandler = () => {
        resizeLobbyPreview();
      };

      window.addEventListener(
        "resize",
        previewResizeHandler
      );

      resizeLobbyPreview();

      if (previewLoading) {
        previewLoading.style.display = "flex";
      }

      console.info(
        "CS FIRE: 3D lobby preview initialized."
      );

    } catch (error) {
      console.error(
        "CS FIRE: Lobby preview initialization failed.",
        error
      );

      destroyLobbyPreview();
    }
  }

  function changeLobbyCharacter(
    direction,
    PLAYER_MODELS,
    PlayerAvatar
  ) {
    if (!PLAYER_MODELS.length) return;

    selectedCharacterIndex =
      (
        selectedCharacterIndex +
        direction +
        PLAYER_MODELS.length
      ) % PLAYER_MODELS.length;

    if (view) {
      view.playerCharacterIndex =
        selectedCharacterIndex;
    }

    updateCharacterLabels(PLAYER_MODELS);

    if (previewAvatar) {
      previewAvatar.dispose();
      previewAvatar = null;
    }

    if (previewScene && previewPlayer) {
      previewAvatar = new PlayerAvatar(
        view.THREE,
        previewScene,
        previewPlayer
      );

      previewAvatar.setCharacter(
        selectedCharacterIndex
      );
    }

    if (previewLoading) {
      previewLoading.style.display = "flex";
    }
  }

  function renderLobbyPreview(dt) {
    if (
      !previewRenderer ||
      !previewScene ||
      !previewCamera ||
      !previewAvatar ||
      !previewPlayer
    ) {
      return;
    }

    previewElapsed += dt;

    // Slow operator turntable rotation.
    previewPlayer.yaw =
      -Math.PI + previewElapsed * 0.22;

    previewAvatar.update(dt);

    if (
      previewAvatar.model &&
      previewLoading
    ) {
      previewLoading.style.display = "none";
    }

    previewRenderer.render(
      previewScene,
      previewCamera
    );
  }

  try {
    console.log("Loading CS FIRE...");

    if (startButton) {
      startButton.disabled = true;
      startButton.textContent = "INITIALIZING...";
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
      { default: AudioManager },
      {
        default: PlayerAvatar,
        PLAYER_MODELS
      }
    ] = await Promise.all([
      import("./models/Player.js"),
      import("./models/Score.js"),
      import("./dao/SaveDAO.js"),
      import("./views/GameView.js"),
      import("./controllers/GameController.js"),
      import("./controllers/AudioManager.js"),
      import("./models/PlayerAvatar.js")
    ]);

    const player = new Player();
    const score = new Score();
    const saveDAO = new SaveDAO();

    score.best = saveDAO.getBest();

    view = new GameView(THREE);

    // Ghillie Sniper is the default selected operator.
    selectedCharacterIndex = 0;
    view.playerCharacterIndex = selectedCharacterIndex;

    view.selectedMode = selectedMode;

    controller = new GameController(
      THREE,
      view,
      player,
      score,
      saveDAO
    );

    audioManager = new AudioManager();
    audioManager.attach(controller);

    clock = new THREE.Clock();
    controller.setClock(clock);

    // Initialize the actual battlefield behind the lobby.
    view.init();

    controller.setReady(true);
    controller.bind();

    // ==========================================
    // LOBBY CHARACTER PREVIEW
    // ==========================================

    updateCharacterLabels(PLAYER_MODELS);

    createLobbyPreview(THREE, PlayerAvatar);

    if (previousCharacterButton) {
      previousCharacterButton.addEventListener(
        "click",
        () => {
          changeLobbyCharacter(
            -1,
            PLAYER_MODELS,
            PlayerAvatar
          );
        }
      );
    }

    if (nextCharacterButton) {
      nextCharacterButton.addEventListener(
        "click",
        () => {
          changeLobbyCharacter(
            1,
            PLAYER_MODELS,
            PlayerAvatar
          );
        }
      );
    }

    // ==========================================
    // MODE SELECTION
    // ==========================================

    for (const button of modeButtons) {
      button.addEventListener("click", () => {
        if (button.disabled) return;

        const mode = button.dataset.mode;

        if (mode !== "endless") {
          return;
        }

        selectedMode = mode;
        view.selectedMode = selectedMode;

        for (const item of modeButtons) {
          const active =
            item.dataset.mode === selectedMode;

          item.classList.toggle("selected", active);

          item.setAttribute(
            "aria-pressed",
            String(active)
          );
        }

        if (selectedModeElement) {
          selectedModeElement.textContent =
            selectedMode.toUpperCase();
        }
      });
    }

    // Keep the chosen operator for the real game.
    if (startButton) {
      startButton.addEventListener("click", () => {
        if (!controller.playing) return;

        view.playerCharacterIndex =
          selectedCharacterIndex;

        destroyLobbyPreview();
      });
    }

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

        const gameIsVisible =
          controller.playing ||
          controller.paused ||
          controller.gameOver;

        if (gameIsVisible) {
          view.render();
        } else {
          renderLobbyPreview(frameTime);
        }

      } catch (error) {
        console.error(
          "CS FIRE GAME LOOP ERROR:",
          error
        );

        accumulator = 0;
        simulationFaulted = true;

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

      destroyLobbyPreview();

      if (clock) {
        clock.stop();
      }

      audioManager?.destroy();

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
      startButton.innerHTML =
        '<span class="start-button-copy"><small>DEPLOY OPERATOR</small><strong>START GAME</strong></span><span class="start-button-arrow">➜</span>';
    }

  } catch (error) {
    console.error(
      "CS FIRE STARTUP FAILED:",
      error
    );

    try {
      destroyLobbyPreview();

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

initializeCSFire();
