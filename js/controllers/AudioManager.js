
export default class AudioManager {
  constructor() {
    this.musicOn = true;
    this.bgMusic = null;
    this.enemyAudio = [];

    this.context = null;
    this.masterGain = null;
    this.droneOsc = null;

    this.initialized = false;
  }

  makeAudio() {
    if (this.bgMusic) return;

    this.bgMusic = new Audio(
      encodeURI("./assets/BG music.mp3")
    );

    this.bgMusic.loop = true;
    this.bgMusic.volume = 0.75;
    this.bgMusic.preload = "auto";

    this.bgMusic.addEventListener("error", () => {
      console.error(
        "CS FIRE: Background music failed to load.",
        this.bgMusic.error
      );
    });

    this.bgMusic.addEventListener("playing", () => {
      console.log("CS FIRE: Lobby music playing.");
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
          "CS FIRE enemy audio failed:",
          src
        );
      });

      return audio;
    });
  }

  attach(controller) {
    this.makeAudio();

    controller.musicOn = this.musicOn;
    controller.bgMusic = this.bgMusic;
    controller.enemyAudio = this.enemyAudio;

    controller.makeAudio = () => {
      this.makeAudio();
    };

    controller.playAudio = () => {
      this.playLobbyMusic(controller);
    };

    controller.pauseAudio = () => {
      this.pauseAllMusic();
    };

    controller.initAudio = () => {
      this.initializeEffects();
    };

    controller.sound = (
      frequency = 180,
      duration = 0.14,
      volume = 0.35,
      type = "sawtooth"
    ) => {
      this.playEffect(
        frequency,
        duration,
        volume,
        type
      );
    };

    controller.updateAudio = distance => {
      this.updateAmbient(distance, controller);
    };

    // Replace bind so the old pointerdown music
    // handler cannot accidentally toggle music off.
    controller.bind = () => {
      this.makeAudio();

      controller.setupButtons();

      // Remove the old music button event listener.
      const oldButton =
        document.getElementById("musicBtn");

      if (oldButton) {
        const musicButton = oldButton.cloneNode(true);

        oldButton.replaceWith(musicButton);

        musicButton.textContent = "MUSIC ON";

        musicButton.addEventListener("click", () => {
          // First tap starts music.
          // A later tap stops it.
          const shouldEnable =
            !this.musicOn ||
            this.bgMusic.paused;

          this.setEnabled(
            shouldEnable,
            controller
          );

          musicButton.textContent =
            this.musicOn
              ? "MUSIC ON"
              : "MUSIC OFF";
        });
      }

      controller.setupJoystick();
      controller.setupCameraControls();
      controller.setupKeyboardControls();

      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.hidden) {
            if (
              controller.playing &&
              !controller.paused
            ) {
              controller.pause();
            }

            this.pauseAllMusic();
          }
        }
      );

      // Do not autoplay here.
      // The user starts lobby music with MUSIC ON.
    };

    return this;
  }

  playLobbyMusic(controller) {
    this.makeAudio();

    if (
      !this.musicOn ||
      !controller.musicOn ||
      controller.playing ||
      controller.paused ||
      controller.gameOver
    ) {
      this.bgMusic.pause();
      return;
    }

    if (this.bgMusic.paused) {
      this.bgMusic.currentTime = 0;

      const promise = this.bgMusic.play();

      if (promise?.catch) {
        promise.catch(error => {
          console.warn(
            "CS FIRE: Lobby music playback blocked.",
            error
          );
        });
      }
    }
  }

  pauseLobbyMusic() {
    if (!this.bgMusic) return;

    this.bgMusic.pause();
    this.bgMusic.currentTime = 0;
  }

  pauseAllMusic() {
    this.pauseLobbyMusic();

    for (const audio of this.enemyAudio) {
      audio.pause();
      audio.volume = 0;
    }
  }

  initializeEffects() {
    this.makeAudio();

    if (!this.context) {
      const AudioContextClass =
        window.AudioContext ||
        window.webkitAudioContext;

      if (!AudioContextClass) {
        console.warn(
          "CS FIRE: Web Audio is not supported."
        );
        return;
      }

      try {
        this.context = new AudioContextClass();

        this.masterGain =
          this.context.createGain();

        this.masterGain.gain.value = 0.8;

        this.masterGain.connect(
          this.context.destination
        );

        const filter =
          this.context.createBiquadFilter();

        const ambientGain =
          this.context.createGain();

        this.droneOsc =
          this.context.createOscillator();

        this.droneOsc.type = "sawtooth";
        this.droneOsc.frequency.value = 42;

        filter.type = "lowpass";
        filter.frequency.value = 100;

        ambientGain.gain.value = 0.025;

        this.droneOsc.connect(filter);
        filter.connect(ambientGain);
        ambientGain.connect(this.masterGain);

        this.droneOsc.start();

        this.initialized = true;

      } catch (error) {
        console.error(
          "CS FIRE audio initialization failed:",
          error
        );
      }
    }

    this.resumeContext();

    // Always stop lobby music when gameplay starts.
    this.pauseLobbyMusic();
  }

  resumeContext() {
    if (
      this.context &&
      this.context.state === "suspended"
    ) {
      this.context.resume().catch(error => {
        console.warn(
          "CS FIRE audio resume failed:",
          error
        );
      });
    }
  }

  playEffect(
    frequency = 180,
    duration = 0.14,
    volume = 0.35,
    type = "sawtooth"
  ) {
    if (
      !this.context ||
      !this.masterGain ||
      !this.musicOn
    ) {
      return;
    }

    this.resumeContext();

    try {
      const oscillator =
        this.context.createOscillator();

      const gain =
        this.context.createGain();

      const now = this.context.currentTime;

      const safeDuration = Math.max(
        0.04,
        Math.min(duration, 1)
      );

      const safeVolume = Math.max(
        0.001,
        Math.min(volume, 0.8)
      );

      oscillator.type = type;

      oscillator.frequency.setValueAtTime(
        Math.max(30, frequency),
        now
      );

      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(30, frequency * 0.45),
        now + safeDuration
      );

      gain.gain.setValueAtTime(
        safeVolume,
        now
      );

      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + safeDuration
      );

      oscillator.connect(gain);
      gain.connect(this.masterGain);

      oscillator.start(now);
      oscillator.stop(now + safeDuration);

      oscillator.addEventListener(
        "ended",
        () => {
          oscillator.disconnect();
          gain.disconnect();
        },
        { once: true }
      );

    } catch (error) {
      console.warn(
        "CS FIRE sound effect failed:",
        error
      );
    }
  }

  updateAmbient(distance, controller) {
    if (
      !this.context ||
      !this.droneOsc ||
      !this.masterGain
    ) {
      return;
    }

    const nearest = Number.isFinite(distance)
      ? distance
      : 50;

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

    this.masterGain.gain.setTargetAtTime(
      controller.musicOn ? 0.8 : 0,
      now,
      0.12
    );
  }

  setEnabled(enabled, controller) {
    this.musicOn = Boolean(enabled);
    controller.musicOn = this.musicOn;

    if (!this.musicOn) {
      this.pauseLobbyMusic();

      if (this.masterGain && this.context) {
        this.masterGain.gain.setTargetAtTime(
          0,
          this.context.currentTime,
          0.05
        );
      }

      return;
    }

    if (this.masterGain && this.context) {
      this.masterGain.gain.setTargetAtTime(
        0.8,
        this.context.currentTime,
        0.05
      );
    }

    if (
      !controller.playing &&
      !controller.paused &&
      !controller.gameOver
    ) {
      this.playLobbyMusic(controller);
    }
  }

  destroy() {
    this.pauseAllMusic();

    if (this.droneOsc) {
      try {
        this.droneOsc.stop();
      } catch {}
    }

    if (this.context) {
      this.context.close().catch(() => {});
    }
  }
  }
