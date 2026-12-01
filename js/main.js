async function initializeCSFire() {
  const startButton = document.getElementById("start");

  let animationFrameId = null;
  let clock = null;
  let view = null;
  let controller = null;
  let audioManager = null;

  let isShuttingDown = false;
  let simulationFaulted = false;

  // Lobby preview resources.
  let previewScene = null;
  let previewCamera = null;
  let previewRenderer = null;
  let previewAvatar = null;
  let previewPlayer = null;
  let previewFloor = null;
  let previewResizeHandler = null;
  let previewElapsed = 0;

  const CHARACTER_STORAGE_KEY = "csfire.characterIndex";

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

  let selectedCharacterIndex = 0;
  let selectedMode = "endless";

  function loadSavedCharacter() {
    try {
      const saved = Number(
        localStorage.getItem(CHARACTER_STORAGE_KEY)
      );

      if (
        Number.isInteger(saved) &&
        saved >= 0 &&
        saved < 4
      ) {
        return saved;
      }
    } catch (error) {
      console.warn(
        "CS FIRE: Character preference could not be read.",
        error
      );
    }

    return 0;
  }

  function saveSelectedCharacter() {
    try {
      localStorage.setItem(
        CHARACTER_STORAGE_KEY,
        String(selectedCharacterIndex)
      );
    } catch (error) {
      console.warn(
        "CS FIRE: Character preference could not be saved.",
        error
      );
    }
  }

  function updateCharacterLabels(PLAYER_MODELS) {
    const character =
      PLAYER_MODELS[selectedCharacterIndex];

    if (!character) return;

    if (characterNameElement) {
      characterNameElement.textContent =
        character.name;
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

    previewRenderer.setSize(
      width,
      height,
      false
    );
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

      if (previewRenderer.domElement.parentNode) {
        previewRenderer.domElement.remove();
      }

      previewRenderer = null;
    }

    previewScene = null;
    previewCamera = null;
    previewPlayer = null;
  }

  function showPreviewLoading(show) {
    if (!previewLoading) return;

    previewLoading.style.display =
      show ? "flex" : "none";
  }

  let startLoadingOverlay = null;
  let startInProgress = false;

  function ensureStartLoadingOverlay() {
    if (startLoadingOverlay) return startLoadingOverlay;
    const overlay = document.createElement("div");
    overlay.id = "csfire-start-loading";
    Object.assign(overlay.style, {
      position: "fixed", inset: "0", zIndex: "10000",
      display: "none", alignItems: "center", justifyContent: "center",
      padding: "24px",
      background: "radial-gradient(ellipse at 50% 35%, rgba(40,55,75,.96), rgba(5,8,14,.99) 72%)",
      color: "#f4f7fb", fontFamily: "Arial, Helvetica, sans-serif"
    });
    overlay.innerHTML = `
      <div style="width:min(520px,100%);padding:30px 26px;border:1px solid rgba(180,205,230,.2);background:rgba(10,16,25,.94);box-shadow:0 24px 80px rgba(0,0,0,.5)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:28px">
          <strong style="font-size:14px;letter-spacing:3px">CS FIRE</strong>
          <span style="font-size:10px;letter-spacing:2px;color:#ff795f">DEPLOYMENT PREP</span>
        </div>
        <div style="font-size:11px;letter-spacing:3px;color:#ff795f;margin-bottom:10px">PLEASE STAND BY</div>
        <div style="font-size:clamp(24px,6vw,36px);font-weight:900;letter-spacing:1px;margin-bottom:8px">PREPARING BATTLEFIELD</div>
        <div id="csfire-loading-detail" style="font-size:12px;color:#9eacbd;min-height:18px;margin-bottom:24px">Initializing deployment systems...</div>
        <div style="height:7px;background:#202b39;overflow:hidden;margin-bottom:10px">
          <div id="csfire-loading-bar" style="height:100%;width:0%;background:linear-gradient(90deg,#ff563d,#ffad62);transition:width .2s ease"></div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:11px;letter-spacing:1px;color:#aeb9c7">
          <span id="csfire-loading-stage">INITIALIZING</span>
          <strong id="csfire-loading-percent" style="color:#f4f7fb">0%</strong>
        </div>
        <div style="height:1px;background:rgba(180,205,230,.14);margin:24px 0 18px"></div>
        <div style="font-size:10px;line-height:2;color:#9eacbd;letter-spacing:1px">PLAYER OPERATOR · ENEMY UNITS · COMBAT SYSTEMS</div>
      </div>
    `;
    document.body.appendChild(overlay);
    startLoadingOverlay = overlay;
    return overlay;
  }

  function updateStartLoading(progress, stage, detail) {
    const overlay = ensureStartLoadingOverlay();
    overlay.style.display = "flex";
    const bar = overlay.querySelector("#csfire-loading-bar");
    const percent = overlay.querySelector("#csfire-loading-percent");
    const stageElement = overlay.querySelector("#csfire-loading-stage");
    const detailElement = overlay.querySelector("#csfire-loading-detail");
    const safeProgress = Math.max(0, Math.min(100, Number(progress) || 0));
    if (bar) bar.style.width = safeProgress + "%";
        if (percent) percent.textContent = Math.round(safeProgress) + "%";
    if (stageElement) stageElement.textContent = String(stage || "PREPARING").toUpperCase();
    if (detailElement) detailElement.textContent = detail || "Preparing game assets...";
  }

  function hideStartLoading() {
    if (startLoadingOverlay) startLoadingOverlay.style.display = "none";
  }

  function waitForNextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
  }

  function createPreviewAvatar(
    THREE,
    PlayerAvatar,
    characterIndex
  ) {
    if (!previewScene || !previewPlayer) {
      return;
    }

    if (previewAvatar) {
      previewAvatar.dispose();
      previewAvatar = null;
    }

    previewAvatar = new PlayerAvatar(
      THREE,
      previewScene,
      previewPlayer
    );

    // PlayerAvatar loads Ghillie by default in its constructor.
    // Only request another model when a different operator is selected.
    if (characterIndex !== 0) {
      previewAvatar.setCharacter(characterIndex);
    }

    showPreviewLoading(true);
  }

  function createLobbyPreview(
    THREE,
    PlayerAvatar
  ) {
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

      previewCamera.position.set(
        0,
        1.55,
        6.8
      );

      previewCamera.lookAt(
        0,
        1.32,
        0
      );

      previewRenderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        depth: true,
        stencil: false
      });

      previewRenderer.setPixelRatio(
        Math.min(
          window.devicePixelRatio || 1,
          1.25
        )
      );

      previewRenderer.outputColorSpace =
        THREE.SRGBColorSpace;

      previewRenderer.toneMapping =
        THREE.ACESFilmicToneMapping;

      previewRenderer.toneMappingExposure = 1.12;

      previewRenderer.setClearColor(
        0x000000,
        0
      );

      previewRenderer.domElement.style.display =
        "block";

      previewRenderer.domElement.style.width =
        "100%";

      previewRenderer.domElement.style.height =
        "100%";

      previewRenderer.domElement.style.pointerEvents =
        "none";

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

      keyLight.position.set(
        -3.5,
        6,
        4
      );

      previewScene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(
        0x55baff,
        2.0
      );

      rimLight.position.set(
        4,
        3,
        -4
      );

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

      createPreviewAvatar(
        THREE,
        PlayerAvatar,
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
    THREE,
    PlayerAvatar
  ) {
    if (!PLAYER_MODELS.length) return;

    selectedCharacterIndex =
      (
        selectedCharacterIndex +
        direction +
        PLAYER_MODELS.length
      ) % PLAYER_MODELS.length;

    // Keep the gameplay character synchronized.
    if (view) {
      view.playerCharacterIndex =
        selectedCharacterIndex;
    }

    updateCharacterLabels(PLAYER_MODELS);
    saveSelectedCharacter();

    createPreviewAvatar(
      THREE,
      PlayerAvatar,
      selectedCharacterIndex
    );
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

    const safeDelta = Math.max(
      0,
      Math.min(Number(dt) || 0, 0.05)
    );

    previewElapsed += safeDelta;

    // Smooth turntable rotation.
    previewPlayer.yaw =
      -Math.PI + previewElapsed * 0.22;

    previewAvatar.update(safeDelta);

    if (previewAvatar.model) {
      showPreviewLoading(false);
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

      startButton.textContent =
        "INITIALIZING...";
    }

    // ==========================================
    // LOAD THREE.JS AND GAME MODULES
    // ==========================================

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
      },
      { installCollisionOptimization }
    ] = await Promise.all([
      import("./models/Player.js"),
      import("./models/Score.js"),
      import("./dao/SaveDAO.js"),
      import("./views/GameView.js"),
      import("./controllers/GameController.js"),
      import("./controllers/AudioManager.js"),
      import("./models/PlayerAvatar.js"),
      import("./CollisionOptimizer.js")
    ]);

    if (!PLAYER_MODELS?.length) {
      throw new Error(
        "No player character models were found."
      );
    }

    // ==========================================
    // CREATE GAME SYSTEMS
    // ==========================================

    const player = new Player();
    const score = new Score();
    const saveDAO = new SaveDAO();

    score.best = saveDAO.getBest();

    view = new GameView(THREE);

    selectedCharacterIndex =
      loadSavedCharacter();

    // Ghillie Sniper is the fallback default.
    if (
      !PLAYER_MODELS[selectedCharacterIndex]
    ) {
      selectedCharacterIndex = 0;
    }

    view.playerCharacterIndex =
      selectedCharacterIndex;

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

    // Prepare the actual game world behind the lobby.
    // This does not start gameplay.
    await view.init();

    // Build the spatial collision grid after the map loads.
    // It is refreshed automatically whenever the world resets.
    installCollisionOptimization(controller, view);

    controller.setReady(true);
    controller.bind();

    // ==========================================
    // CHARACTER SELECTOR
    // ==========================================

    updateCharacterLabels(PLAYER_MODELS);

    createLobbyPreview(
      THREE,
      PlayerAvatar
    );

    if (previousCharacterButton) {
      previousCharacterButton.addEventListener(
        "click",
        () => {
          changeLobbyCharacter(
            -1,
            PLAYER_MODELS,
            THREE,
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
            THREE,
            PlayerAvatar
          );
        }
      );
    }

    // ==========================================
    // MODE SELECTOR
    // ==========================================

    for (const button of modeButtons) {
      button.addEventListener("click", () => {
        if (button.disabled) return;

        const mode = button.dataset.mode;

        // Only modes implemented by the current
        // GameController are allowed to launch.
        if (mode !== "endless") {
          return;
        }

        selectedMode = mode;
        view.selectedMode = selectedMode;

        for (const item of modeButtons) {
          const active =
            item.dataset.mode === selectedMode;

          item.classList.toggle(
            "selected",
            active
          );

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

    // ==========================================
    // START BUTTON — PRE-GAME LOADING GATE
    // ==========================================

    if (startButton) {
      startButton.addEventListener("click", async event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (startInProgress || !controller || !view) return;

        startInProgress = true;
        startButton.disabled = true;
        saveSelectedCharacter();

        const menu = document.getElementById("menu");
        const hud = document.getElementById("hud");

        try {
          view.playerCharacterIndex = selectedCharacterIndex;
          updateStartLoading(4, "INITIALIZING", "Starting the deployment sequence...");

          // Start synchronously from the tap, then hold simulation until assets are ready.
          controller.start();
          if (!controller.playing || !view.playerAvatar) {
            throw new Error("The game could not initialize the player.");
          }

          controller.playing = false;
          if (hud) hud.style.display = "none";

          const avatar = view.playerAvatar;
          updateStartLoading(
            12,
            "PLAYER OPERATOR",
            "Loading " + (PLAYER_MODELS[selectedCharacterIndex]?.name || "selected operator") + "..."
          );

          if (!avatar.ready) {
            throw new Error("The selected player model did not provide a loading task.");
          }

          await avatar.ready;
          if (!avatar.model) {
            throw new Error("The selected player character could not be loaded. Check the GLB file and filename.");
          }

          updateStartLoading(28, "ENEMY UNITS", "Preparing enemy models and combat animations...");

          const enemies = Array.isArray(view.enemies) ? view.enemies : [];
                    let readyEnemies = 0;
          const enemyTasks = enemies.map(async enemy => {
            if (enemy.modelReady) await enemy.modelReady;
            readyEnemies++;
            const progress = 28 + (enemies.length ? (readyEnemies / enemies.length) * 56 : 56);
            updateStartLoading(
              progress,
              "ENEMY UNITS",
              "Enemy units prepared: " + readyEnemies + " / " + enemies.length
            );
          });

          await Promise.all(enemyTasks);
          updateStartLoading(90, "FINALIZING", "Warming up the battlefield renderer...");
          view.render();
          await waitForNextFrame();
          view.render();
          await waitForNextFrame();

          updateStartLoading(100, "READY", "All required game assets are prepared. Deploying...");
          controller.updateCamera();
          controller.playing = true;
          controller.paused = false;
          controller.gameOver = false;

          if (hud) hud.style.display = "flex";
          saveSelectedCharacter();
          destroyLobbyPreview();
          hideStartLoading();

        } catch (error) {
          console.error("CS FIRE: Pre-game loading failed:", error);
          controller.playing = false;
          controller.paused = false;
          controller.pauseAudio();
          if (menu) menu.style.display = "flex";
          if (hud) hud.style.display = "none";
          hideStartLoading();
          alert("CS FIRE COULD NOT START:\n\n" + (error?.message || String(error)));
        } finally {
          startInProgress = false;
          startButton.disabled = false;
        }
      }, true);
    }

    // ==========================================
    // SERVICE WORKER
    // ==========================================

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

      animationFrameId =
        requestAnimationFrame(animate);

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
      "CS FIRE STARTUP ERROR:\n\n" +
      message
    );
  }
}

initializeCSFire();
