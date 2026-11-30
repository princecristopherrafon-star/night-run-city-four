
export default class AudioManager {
  constructor() {
    this.musicOn = true;
    this.effectsOn = true;

    this.bgMusic = null;
    this.enemyAudio = [];

    this.context = null;
    this.masterGain = null;
    this.ambientGain = null;
    this.droneOsc = null;

    this.sfxBuffers = new Map();
    this.sfxPaths = {
      gun: "./assets/gun.mp3",
      reload: "./assets/reload.mp3",
      hit: "./assets/hit.mp3"
    };

    this.loadingSfx = false;
    this.initialized = false;
    this.controller = null;

    this.boundVisibilityHandler = null;
    this.boundPageHideHandler = null;
  }

  makeAudio() {
    if (this.bgMusic) return;

    this.bgMusic = new Audio(
      encodeURI("./assets/BG music.mp3")
    );

    this.bgMusic.loop = true;
    this.bgMusic.volume = 0.65;
    this.bgMusic.preload = "auto";

    this.bgMusic.addEventListener("error", () => {
      console.error(
        "CS FIRE: Background music failed to load.",
        this.bgMusic?.error
      );
    });

    const paths = [
      "./assets/GA BASA BASA PA NOY [BUDOTS BOMB] DJ PAUL BIGATA REMIX MEME REMIX.mp3",
      "./assets/Busing.mp3",
      "./assets/hehe.mp3",
      "./assets/speed.mp3"
    ];

    this.enemyAudio = paths.map(src => {
      const audio = new Audio(encodeURI(src));

      audio.loop = true;
      audio.preload = "auto";
      audio.volume = 0;

      audio.addEventListener("error", () => {
        console.warn(
          "CS FIRE: Enemy ambience failed:",
          src
        );
      });

      return audio;
    });
  }

attach(controller) {
  this.controller = controller;
  this.makeAudio();

  // Keep the controller's original bind() method.
  // Share the music state without replacing its original listeners.
  Object.defineProperty(controller, "musicOn", {
    configurable: true,
    get: () => this.musicOn,
    set: value => {
      this.setMusicEnabled(value);
    }
  });

  controller.bgMusic = this.bgMusic;
  controller.enemyAudio = this.enemyAudio;

  controller.makeAudio = () => this.makeAudio();
  controller.playAudio = () => this.playLobbyMusic();
  controller.pauseAudio = () => this.pauseAllMusic();
  controller.initAudio = () => this.initializeEffects();

  controller.sound = (
    frequency = 180,
    duration = 0.14,
    volume = 0.35,
    type = "sawtooth"
  ) => {
    this.playEffect(frequency, duration, volume, type);
  };

  controller.playSfx = name => {
    this.playSfx(name);
  };

  controller.playPositionalSfx = (name, x, y = 1, z) => {
    this.playPositionalSfx(name, x, y, z);
  };

  controller.updateAudio = distance => {
    this.updateAmbient(distance);
    this.updateListener(controller.view?.camera);
  };

  controller.updateEnemySounds = () => {
    this.updateEnemySounds(controller);
  };

  // Important: do not override controller.bind().
  return this;
}
  bindController(controller) {
    this.makeAudio();

    controller.setupButtons();

    const oldButton = document.getElementById("musicBtn");

    if (oldButton) {
      const musicButton = oldButton.cloneNode(true);
      oldButton.replaceWith(musicButton);

      this.updateMusicButton(musicButton);

      musicButton.addEventListener("click", () => {
        this.setMusicEnabled(!this.musicOn);
        this.updateMusicButton(musicButton);
      });
    }

    controller.setupJoystick();
    controller.setupCameraControls();
    controller.setupKeyboardControls();

    if (this.boundVisibilityHandler) {
      document.removeEventListener(
        "visibilitychange",
        this.boundVisibilityHandler
      );
    }

    if (this.boundPageHideHandler) {
      window.removeEventListener(
        "pagehide",
        this.boundPageHideHandler
      );
    }

    this.boundVisibilityHandler = () => {
      if (document.hidden) {
        if (controller.playing && !controller.paused) {
          controller.pause();
        }

        this.pauseAllMusic();
      }
    };

    this.boundPageHideHandler = () => {
      this.pauseAllMusic();
    };

    document.addEventListener(
      "visibilitychange",
      this.boundVisibilityHandler
    );

    window.addEventListener(
      "pagehide",
      this.boundPageHideHandler
    );
  }

  updateMusicButton(button) {
    if (!button) return;

    button.textContent = this.musicOn
      ? "MUSIC ON"
      : "MUSIC OFF";

    button.setAttribute(
      "aria-pressed",
      String(this.musicOn)
    );
  }

  playLobbyMusic() {
    this.makeAudio();

    const controller = this.controller;

    if (
      !this.musicOn ||
      !controller ||
      controller.playing ||
      controller.paused ||
      controller.gameOver ||
      document.hidden
    ) {
      this.pauseLobbyMusic();
      return;
    }

    if (!this.bgMusic.paused) return;

    this.bgMusic.play().catch(error => {
      console.warn(
        "CS FIRE: Lobby music playback blocked.",
        error
      );
    });
  }

  pauseLobbyMusic() {
    if (this.bgMusic) {
      this.bgMusic.pause();
    }
  }

  pauseAllMusic() {
    this.pauseLobbyMusic();

    for (const audio of this.enemyAudio) {
      audio.pause();
      audio.volume = 0;
    }
  }

  setMusicEnabled(enabled) {
    this.musicOn = Boolean(enabled);

    if (this.controller) {
      this.controller.musicOn = this.musicOn;
    }

    if (!this.musicOn) {
      this.pauseLobbyMusic();
      return;
    }

    const controller = this.controller;

    if (
      controller &&
      !controller.playing &&
      !controller.paused &&
      !controller.gameOver
    ) {
      this.playLobbyMusic();
    }
  }

  setEnabled(enabled) {
    this.setMusicEnabled(enabled);
  }

  initializeEffects() {
    this.makeAudio();

    if (!this.context) {
      const AudioContextClass =
        window.AudioContext ||
        window.webkitAudioContext;

      if (!AudioContextClass) {
        console.warn("CS FIRE: Web Audio is unsupported.");
        return;
      }

      try {
        this.context = new AudioContextClass();

        this.masterGain = this.context.createGain();
        this.masterGain.gain.value = 0.85;
        this.masterGain.connect(this.context.destination);

        this.ambientGain = this.context.createGain();
        this.ambientGain.gain.value = 0.025;

        const filter = this.context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 100;

        this.droneOsc = this.context.createOscillator();
        this.droneOsc.type = "sawtooth";
        this.droneOsc.frequency.value = 42;

        this.droneOsc.connect(filter);
        filter.connect(this.ambientGain);
        this.ambientGain.connect(this.masterGain);

        this.droneOsc.start();

        this.initialized = true;
      } catch (error) {
        console.error(
          "CS FIRE: Audio initialization failed.",
          error
        );
        return;
      }
    }

    this.resumeContext();
    this.loadSfxBuffers();
    this.pauseLobbyMusic();
  }

  resumeContext() {
    if (
      this.context &&
      this.context.state === "suspended"
    ) {
      this.context.resume().catch(() => {});
    }
  }

  async loadSfxBuffers() {
    if (
      this.loadingSfx ||
      !this.context ||
      this.sfxBuffers.size === 3
    ) {
      return;
    }

    this.loadingSfx = true;

    for (const [name, path] of Object.entries(this.sfxPaths)) {
      if (this.sfxBuffers.has(name)) continue;

      try {
        const response = await fetch(encodeURI(path));

        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }

        const data = await response.arrayBuffer();
        const buffer = await this.context.decodeAudioData(data);

        this.sfxBuffers.set(name, buffer);
      } catch (error) {
        console.warn(
          "CS FIRE: Could not load sound:",
          path,
          error
        );
      }
    }

    this.loadingSfx = false;
  }

  playSfx(name, volume = 1) {
    if (!this.effectsOn || !this.context) return;

    this.resumeContext();

    const buffer = this.sfxBuffers.get(name);

    if (!buffer) {
      this.loadSfxBuffers();
      return;
    }

    try {
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();

      source.buffer = buffer;
      gain.gain.value = Math.max(0, Math.min(volume, 1));

      source.connect(gain);
      gain.connect(this.masterGain);

      source.addEventListener("ended", () => {
        source.disconnect();
        gain.disconnect();
      }, { once: true });

      source.start(0);
    } catch (error) {
      console.warn("CS FIRE: SFX playback failed:", error);
    }
  }

  playPositionalSfx(name, x, y = 1, z) {
    if (!this.effectsOn || !this.context) return;

    this.resumeContext();

    const buffer = this.sfxBuffers.get(name);

    if (!buffer) {
      this.loadSfxBuffers();
      return;
    }

    try {
      const source = this.context.createBufferSource();
      const panner = this.context.createPanner();
      const gain = this.context.createGain();

      source.buffer = buffer;

      panner.panningModel = "HRTF";
      panner.distanceModel = "inverse";
      panner.refDistance = 5;
      panner.maxDistance = 65;
      panner.rolloffFactor = 1.15;

      panner.positionX.value = Number(x) || 0;
      panner.positionY.value = Number(y) || 1;
      panner.positionZ.value = Number(z) || 0;

      gain.gain.value = 0.95;

      source.connect(panner);
      panner.connect(gain);
      gain.connect(this.masterGain);

      source.addEventListener("ended", () => {
        source.disconnect();
        panner.disconnect();
        gain.disconnect();
      }, { once: true });

      source.start(0);
    } catch (error) {
      console.warn(
        "CS FIRE: Positional sound failed:",
        error
      );
    }
  }

  playEffect(
    frequency = 180,
    duration = 0.14,
    volume = 0.35,
    type = "sawtooth"
  ) {
    if (
      !this.effectsOn ||
      !this.context ||
      !this.masterGain
    ) {
      return;
    }

    this.resumeContext();

    try {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      const now = this.context.currentTime;

      const safeDuration = Math.max(
        0.04,
        Math.min(Number(duration) || 0.14, 1)
      );

      const safeFrequency = Math.max(
        30,
        Number(frequency) || 180
      );

      const safeVolume = Math.max(
        0.001,
        Math.min(Number(volume) || 0.1, 0.8)
      );

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(
        safeFrequency,
        now
      );

      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(30, safeFrequency * 0.45),
        now + safeDuration
      );

      gain.gain.setValueAtTime(safeVolume, now);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + safeDuration
      );

      oscillator.connect(gain);
      gain.connect(this.masterGain);

      oscillator.start(now);
      oscillator.stop(now + safeDuration);

      oscillator.addEventListener("ended", () => {
        oscillator.disconnect();
        gain.disconnect();
      }, { once: true });
    } catch (error) {
      console.warn("CS FIRE: Synth sound failed:", error);
    }
  }

  updateAmbient(distance) {
    if (!this.context || !this.droneOsc || !this.ambientGain) {
      return;
    }

    const nearest = Number.isFinite(distance) ? distance : 50;

    const danger = Math.max(
      0,
      Math.min(1, 1 - nearest / 35)
    );

    const now = this.context.currentTime;

    this.droneOsc.frequency.setTargetAtTime(
      42 + danger * 45,
      now,
      0.2
    );

    this.ambientGain.gain.setTargetAtTime(
      this.effectsOn ? 0.025 + danger * 0.035 : 0,
      now,
      0.12
    );
  }
updateListener(camera) {
  if (!this.context || !camera) return;

  const listener = this.context.listener;

  camera.updateMatrixWorld(true);

  const position = camera.getWorldPosition(
    new this.controller.THREE.Vector3()
  );

  const forward = camera.getWorldDirection(
    new this.controller.THREE.Vector3()
  );

  const up = camera.up;

  if (listener.positionX) {
    listener.positionX.setValueAtTime(
      position.x,
      this.context.currentTime
    );
    listener.positionY.setValueAtTime(
      position.y,
      this.context.currentTime
    );
    listener.positionZ.setValueAtTime(
      position.z,
      this.context.currentTime
    );

    listener.forwardX.setValueAtTime(
      forward.x,
      this.context.currentTime
    );
    listener.forwardY.setValueAtTime(
      forward.y,
      this.context.currentTime
    );
    listener.forwardZ.setValueAtTime(
      forward.z,
      this.context.currentTime
    );

    listener.upX.setValueAtTime(
      up.x,
      this.context.currentTime
    );
    listener.upY.setValueAtTime(
      up.y,
      this.context.currentTime
    );
    listener.upZ.setValueAtTime(
      up.z,
      this.context.currentTime
    );
  } else {
    listener.setPosition(
      position.x,
      position.y,
      position.z
    );

    listener.setOrientation(
      forward.x,
      forward.y,
      forward.z,
      up.x,
      up.y,
      up.z
    );
  }
}
  updateEnemySounds(controller) {
    if (!controller || !controller.view) return;

    const enemies = controller.view.enemies || [];

    enemies.forEach((enemy, index) => {
      const audio = this.enemyAudio[index];

      if (!audio) return;

      if (
        !this.effectsOn ||
        !enemy?.group ||
        enemy.active === false ||
        !controller.playing ||
        controller.paused ||
        controller.gameOver
      ) {
        audio.pause();
        audio.volume = 0;
        return;
      }

      const distance = Math.hypot(
        controller.player.x - enemy.group.position.x,
        controller.player.z - enemy.group.position.z
      );

      const volume = Math.max(
        0,
        Math.min(0.65, (32 - distance) / 27)
      );

      audio.volume = volume;

      if (volume > 0.015) {
        if (audio.paused) {
          audio.play().catch(() => {});
        }
      } else {
        audio.pause();
      }
    });
  }

  setEffectsEnabled(enabled) {
    this.effectsOn = Boolean(enabled);

    if (!this.effectsOn) {
      for (const audio of this.enemyAudio) {
        audio.pause();
        audio.volume = 0;
      }

      if (this.ambientGain && this.context) {
        this.ambientGain.gain.setTargetAtTime(
          0,
          this.context.currentTime,
          0.05
        );
      }
    }
  }

  destroy() {
    this.pauseAllMusic();

    if (this.boundVisibilityHandler) {
      document.removeEventListener(
        "visibilitychange",
        this.boundVisibilityHandler
      );
      this.boundVisibilityHandler = null;
    }

    if (this.boundPageHideHandler) {
      window.removeEventListener(
        "pagehide",
        this.boundPageHideHandler
      );
      this.boundPageHideHandler = null;
    }

    if (this.droneOsc) {
      try {
        this.droneOsc.stop();
      } catch {}

      this.droneOsc.disconnect();
      this.droneOsc = null;
    }

    if (this.context) {
      this.context.close().catch(() => {});
      this.context = null;
    }

    this.sfxBuffers.clear();
    this.masterGain = null;
    this.ambientGain = null;
    this.initialized = false;
  }
}
