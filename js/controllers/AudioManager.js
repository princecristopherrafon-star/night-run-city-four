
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

    this.bgMusic = new Audio("./assets/BG music.mp3");
    this.bgMusic.loop = true;
    this.bgMusic.volume = 0.75;
    this.bgMusic.preload = "auto";

    this.bgMusic.addEventListener("error", () => {
      console.error(
        "CS FIRE: Lobby music failed to load.",
        this.bgMusic.error
      );
    });

    const paths = [
      "./assets/GA BASA BASA PA NOY [BUDOTS BOMB] DJ PAUL BIGATA REMIX MEME REMIX.mp3",
      "./assets/Busing.mp3",
      "./assets/hehe.mp3",
      "./assets/speed.mp3"
    ];

    this.enemyAudio = paths.map(src => {
      const audio = new Audio(src);

      audio.loop = true;
      audio.preload = "auto";
      audio.volume = 0;

      audio.addEventListener("error", () => {
        console.warn("CS FIRE audio failed:", src);
      });

      return audio;
    });
  }

  attach(controller) {
    this.makeAudio();

    controller.musicOn = this.musicOn;
    controller.bgMusic = this.bgMusic;
    controller.enemyAudio = this.enemyAudio;

    controller.makeAudio = () => this.makeAudio();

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

    return this;
  }

  playLobbyMusic(controller) {
    this.makeAudio();

    if (
      !controller.musicOn ||
      controller.playing ||
      controller.paused ||
      controller.gameOver
    ) {
      this.bgMusic.pause();
      return;
    }

    if (this.bgMusic.paused) {
      const promise = this.bgMusic.play();

      if (promise?.catch) {
        promise.catch(error => {
          console.warn(
            "CS FIRE: Lobby music needs a user interaction.",
            error
          );
        });
      }
    }

    this.resumeContext();
  }

  pauseAllMusic() {
    this.bgMusic?.pause();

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

    // Never let lobby music continue during gameplay.
    this.bgMusic?.pause();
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
    if (!this.context || !this.masterGain) {
      return;
    }

    if (!this.musicOn) return;

    if (this.context.state === "suspended") {
      this.resumeContext();
    }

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
      this.pauseAllMusic();

      if (this.masterGain) {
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

    if (!controller.playing) {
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
        
