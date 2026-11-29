
import Weapon from "../models/Weapon.js";

export default class GameController {
  constructor(THREE, view, player, score, saveDAO) {
    this.THREE = THREE;
    this.view = view;
    this.player = player;
    this.score = score;
    this.saveDAO = saveDAO;

    this.playing = false;
    this.paused = false;
    this.gameOver = false;
    this.ready = false;

    this.joystick = { x: 0, y: 0 };
    this.joystickPointer = null;
    this.touchLook = null;
    this.sprintHeld = false;
    this.shootHeld = false;

    this.musicOn = true;
    this.bgMusic = null;
    this.audioContext = null;
    this.masterGain = null;
    this.droneOsc = null;
    this.enemyAudio = [];

    this.clock = null;
    this.toastTimer = null;
    this.muzzleTimer = null;

    this.weapons = {};
    this.currentWeapon = null;
    this.pickupObjects = [];
    this.nearbyPickup = null;

    this.fireCooldown = 0;
    this.raycaster = new THREE.Raycaster();

    this.$ = id => document.getElementById(id);

    this.boundLookMove = event => this.handleLookMove(event);
    this.boundLookEnd = event => this.handleLookEnd(event);
  }

  setClock(clock) {
    this.clock = clock;
  }

  setReady(value) {
    this.ready = Boolean(value);

    if (this.ready) {
      this.createPickups();
      this.updateWeaponHud();
    }
  }

  toast(message) {
    const element = this.$("toast");
    if (!element) return;

    element.textContent = message;
    element.style.opacity = "1";

    clearTimeout(this.toastTimer);

    this.toastTimer = setTimeout(() => {
      element.style.opacity = "0";
    }, 2400);
  }

  showStartError(error) {
    console.error("GAME START ERROR:", error);

    this.playing = false;
    this.paused = false;

    const menu = this.$("menu");
    const hud = this.$("hud");

    if (menu) menu.style.display = "flex";
    if (hud) hud.style.display = "none";

    const message =
      error?.message || String(error) || "Unknown error";

    this.toast("START ERROR: " + message);

    alert("GAME START ERROR:\n\n" + message);
  }

  makeAudio() {
    if (this.bgMusic) return;

    this.bgMusic = new Audio("./assets/BG music.mp3");
    this.bgMusic.loop = true;
    this.bgMusic.volume = 0.8;
    this.bgMusic.preload = "auto";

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
      return audio;
    });
  }

  playAudio() {
    this.makeAudio();

    // Lobby music must never play during gameplay.
    if (
      this.musicOn &&
      !this.playing &&
      !this.paused &&
      !this.gameOver
    ) {
      this.bgMusic.play().catch(() => {});
    } else {
      this.bgMusic.pause();
    }

    if (
      this.audioContext &&
      this.audioContext.state === "suspended"
    ) {
      this.audioContext.resume().catch(() => {});
    }
  }

  pauseAudio() {
    if (this.bgMusic) {
      this.bgMusic.pause();
    }

    for (const audio of this.enemyAudio) {
      audio.pause();
      audio.volume = 0;
    }
  }

  initAudio() {
    this.makeAudio();

    if (!this.audioContext) {
      try {
        const AudioContextClass =
          window.AudioContext ||
          window.webkitAudioContext;

        if (!AudioContextClass) return;

        this.audioContext = new AudioContextClass();

        this.masterGain =
          this.audioContext.createGain();

        this.masterGain.gain.value =
          this.musicOn ? 0.12 : 0;

        this.masterGain.connect(
          this.audioContext.destination
        );

        this.droneOsc =
          this.audioContext.createOscillator();

        const filter =
          this.audioContext.createBiquadFilter();

        const gain =
          this.audioContext.createGain();

        this.droneOsc.type = "sawtooth";
        this.droneOsc.frequency.value = 43;

        filter.type = "lowpass";
        filter.frequency.value = 110;

        gain.gain.value = 0.1;

        this.droneOsc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);

        this.droneOsc.start();

      } catch (error) {
        console.warn("Audio initialization failed:", error);
      }
    }

    if (
      this.audioContext &&
      this.audioContext.state === "suspended"
    ) {
      this.audioContext.resume().catch(() => {});
    }

    // Stop the lobby track when gameplay is active.
    if (this.bgMusic) {
      this.bgMusic.pause();
    }
  }

  sound(
    frequency = 120,
    duration = 0.12,
    volume = 0.12,
    type = "sine"
  ) {
    if (
      !this.audioContext ||
      !this.masterGain ||
      !this.musicOn
    ) {
      return;
    }

    try {
      const oscillator =
        this.audioContext.createOscillator();

      const gain =
        this.audioContext.createGain();

      const now = this.audioContext.currentTime;

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(
        frequency,
        now
      );

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + duration
      );

      oscillator.connect(gain);
      gain.connect(this.masterGain);

      oscillator.start(now);
      oscillator.stop(now + duration);

    } catch (error) {
      console.warn("Sound effect failed:", error);
    }
  }

  updateAudio(distance) {
    if (
      !this.audioContext ||
      !this.droneOsc ||
      !this.masterGain
    ) {
      return;
    }

    const danger = this.THREE.MathUtils.clamp(
      1 - distance / 35,
      0,
      1
    );

    const now = this.audioContext.currentTime;

    this.droneOsc.frequency.setTargetAtTime(
      43 + danger * 35,
      now,
      0.2
    );

    this.masterGain.gain.setTargetAtTime(
      this.musicOn ? 0.12 : 0,
      now,
      0.15
    );
  }

  updateEnemySounds() {
    if (!this.enemyAudio.length) return;

    this.view.enemies.forEach((enemy, index) => {
      const audio = this.enemyAudio[index];
      if (!audio) return;

      if (
        !enemy.group ||
        enemy.active === false ||
        !this.playing ||
        this.paused ||
        !this.musicOn
      ) {
        audio.pause();
        audio.volume = 0;
        return;
      }

      const distance = Math.hypot(
        this.player.x - enemy.group.position.x,
        this.player.z - enemy.group.position.z
      );

      const volume = this.THREE.MathUtils.clamp(
        (32 - distance) / 27,
        0,
        0.8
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

  updateWeaponHud() {
    const name = this.$("weaponName");
    const ammo = this.$("weaponAmmo");
    const shoot = this.$("shootBtn");

    if (name) {
      name.textContent = this.currentWeapon
        ? this.currentWeapon.name
        : "NO WEAPON";
    }

    if (ammo) {
      ammo.textContent = this.currentWeapon
        ? "AMMO " + this.currentWeapon.ammo
        : "AMMO --";
    }

    if (shoot) {
      shoot.style.display =
        this.currentWeapon ? "flex" : "none";
    }

    this.renderWeaponInventory();
  }

  renderWeaponInventory() {
    const inventory = this.$("weaponInventory");
    if (!inventory) return;

    inventory.innerHTML = "";

    for (const type of ["pistol", "rifle", "shotgun"]) {
      const weapon = this.weapons[type];
      if (!weapon) continue;

      const button = document.createElement("button");

      button.type = "button";
      button.className = "weapon-slot";

      if (weapon === this.currentWeapon) {
        button.classList.add("active");
      }

      button.textContent =
        type.toUpperCase() + " · " + weapon.ammo;

      button.addEventListener("click", () => {
        if (this.playing && !this.paused) {
          this.switchWeapon(type);
        }
      });

      inventory.appendChild(button);
    }
  }

  switchWeapon(type) {
    const weapon = this.weapons[type];
    if (!weapon) return;

    this.currentWeapon = weapon;

    this.view.createFirstPersonWeapon(type);

    this.updateWeaponHud();
    this.toast(type.toUpperCase() + " EQUIPPED");
    this.sound(620, 0.1, 0.1, "square");
}

  createPickups() {
    if (!this.view.scene) return;

    const THREE = this.THREE;

    const pickupDefinitions = [
      { type: "pistol", x: -8, z: 8 },
      { type: "rifle", x: 25, z: 8 },
      { type: "shotgun", x: -25, z: -8 },
      { type: "ammo", x: 8, z: -8 },
      { type: "ammo", x: 0, z: 35 }
    ];

    this.pickupObjects = [];

    for (const definition of pickupDefinitions) {
      const group = new THREE.Group();

      group.position.set(
        definition.x,
        0.8,
        definition.z
      );

      const color =
        definition.type === "pistol" ? 0x42c8ff :
        definition.type === "rifle" ? 0xffb52d :
        definition.type === "shotgun" ? 0xff5555 :
        0x58e68a;

      const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.35,
        metalness: 0.35,
        roughness: 0.45
      });

      const geometry = new THREE.BoxGeometry(
        0.65,
        0.35,
        0.35
      );

      const mesh = new THREE.Mesh(geometry, material);
      group.add(mesh);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.045, 6, 16),
        new THREE.MeshBasicMaterial({ color })
      );

      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      this.view.scene.add(group);

      this.pickupObjects.push({
        type: definition.type,
        group,
        baseY: group.position.y,
        active: true
      });
    }
  }

  removePickup(pickup) {
    if (!pickup || !pickup.active) return;

    pickup.active = false;

    this.view.scene.remove(pickup.group);

    pickup.group.traverse(object => {
      object.geometry?.dispose();

      if (object.material) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        for (const material of materials) {
          material.dispose?.();
        }
      }
    });
  }

  collectPickup(pickup) {
    if (!pickup || !pickup.active) return;

    if (pickup.type === "ammo") {
      let collected = false;

      for (const weapon of Object.values(this.weapons)) {
        weapon.addAmmo?.(20);
        collected = true;
      }

      if (!collected) {
        this.toast("PICK UP A WEAPON FIRST");
        return;
      }

      this.toast("AMMO COLLECTED");
      this.sound(820, 0.12, 0.12, "sine");

    } else {
      if (!Weapon.isValidType(pickup.type)) return;

      if (!this.weapons[pickup.type]) {
        this.weapons[pickup.type] = new Weapon(pickup.type);
      } else {
        this.weapons[pickup.type].addAmmo?.(20);
      }

      this.switchWeapon(pickup.type);
      this.toast(pickup.type.toUpperCase() + " PICKED UP");
    }

    this.removePickup(pickup);
  }

  findNearbyPickup() {
    let closest = null;
    let closestDistance = 2.8;

    for (const pickup of this.pickupObjects) {
      if (!pickup.active) continue;

      const dx =
        this.player.x - pickup.group.position.x;

      const dz =
        this.player.z - pickup.group.position.z;

      const distance = Math.hypot(dx, dz);

      if (distance < closestDistance) {
        closestDistance = distance;
        closest = pickup;
      }
    }

    this.nearbyPickup = closest;

    const button = this.$("pickupBtn");

    if (button) {
      button.style.display = closest ? "flex" : "none";
    }
  }

  pickup() {
    if (!this.playing || this.paused || this.gameOver) {
      return;
    }

    if (this.nearbyPickup) {
      this.collectPickup(this.nearbyPickup);
    }
  }

  updatePickups(time) {
    for (const pickup of this.pickupObjects) {
      if (!pickup.active) continue;

      pickup.group.position.y =
        pickup.baseY + Math.sin(time * 2.5) * 0.12;

      pickup.group.rotation.y += 0.012;
    }

    this.findNearbyPickup();
  }

  getWeaponDirection() {
    const direction = new this.THREE.Vector3(0, 0, -1);

    direction.applyQuaternion(this.view.camera.quaternion);
    direction.normalize();

    return direction;
  }

  shoot() {
    if (
      !this.playing ||
      this.paused ||
      this.gameOver ||
      !this.currentWeapon
    ) {
      return;
    }

    if (this.fireCooldown > 0) return;

    if (!this.currentWeapon.consume()) {
      this.toast("OUT OF AMMO");
      this.sound(100, 0.12, 0.08, "square");
      this.updateWeaponHud();
      return;
    }

    this.fireCooldown =
      1 / Math.max(0.1, this.currentWeapon.fireRate);

    const direction = this.getWeaponDirection();

    const origin = this.view.camera.position.clone();

    this.raycaster.set(origin, direction);
    this.raycaster.far = this.currentWeapon.range;

    const targets = [];

    for (const enemy of this.view.enemies) {
      if (
        enemy.active !== false &&
        enemy.group
      ) {
        enemy.group.traverse(object => {
          if (object.isMesh || object.isSprite) {
            targets.push(object);
          }
        });
      }
    }

    const hits = this.raycaster.intersectObjects(
      targets,
      false
    );

    if (hits.length > 0) {
      const hitObject = hits[0].object;

      const enemy = this.view.enemies.find(candidate => {
        let found = false;

        candidate.group?.traverse(object => {
          if (object === hitObject) found = true;
        });

        return found;
      });

      if (enemy) {
        enemy.hitReaction?.();

        enemy.health = Math.max(
          0,
          (enemy.health ?? 100) - this.currentWeapon.damage
        );

        if (enemy.health <= 0) {
          enemy.active = false;

          if (enemy.group) {
            enemy.group.visible = false;
          }

          this.score.update?.(1);
          this.toast("ENEMY ELIMINATED");
        }
      }
    }

    this.sound(
      this.currentWeapon.type === "shotgun" ? 75 : 160,
      0.1,
      0.16,
      "sawtooth"
    );

    this.updateWeaponHud();
  }

  resolveCollision(x, z, halfWidth, halfDepth, top = Infinity, bottom = -Infinity) {
    const playerFeet = this.player.y - 1.7;

    if (
      playerFeet >= top ||
      this.player.y <= bottom
    ) {
      return false;
    }

    const dx = this.player.x - x;
    const dz = this.player.z - z;

    const overlapX =
      halfWidth + 0.35 - Math.abs(dx);

    const overlapZ =
      halfDepth + 0.35 - Math.abs(dz);

    if (overlapX <= 0 || overlapZ <= 0) {
      return false;
    }

    if (overlapX < overlapZ) {
      this.player.x += Math.sign(dx || 1) * overlapX;
    } else {
      this.player.z += Math.sign(dz || 1) * overlapZ;
    }

    return true;
  }

  updateObstacles() {
    const obstacles = [
      ...(this.view.obstacles || []),
      ...(this.view.buildings || [])
    ];

    for (const obstacle of obstacles) {
      if (!obstacle?.position || !obstacle.userData) {
        continue;
      }

      const data = obstacle.userData;

      if (data.solid === false) continue;

      this.resolveCollision(
        obstacle.position.x,
        obstacle.position.z,
        (data.width || 1) / 2,
        (data.depth || 1) / 2,
        data.top ?? Infinity,
        data.bottom ?? -Infinity
      );
    }
  }

  updateEnemies(dt, time) {
    let nearestDistance = Infinity;

    for (let index = 0; index < this.view.enemies.length; index++) {
      const enemy = this.view.enemies[index];

      if (!enemy || enemy.active === false) continue;

      enemy.update?.(
        this.player,
        dt,
        time,
        index,
        this.view.config.enemySpeed,
        this.view.obstacles,
        this.view.buildings
      );

      if (enemy.group) {
        const distance = Math.hypot(
          this.player.x - enemy.group.position.x,
          this.player.z - enemy.group.position.z
        );

        nearestDistance = Math.min(
          nearestDistance,
          distance
        );
      }
    }

    this.updateAudio(nearestDistance);
    this.updateEnemySounds();
  }

  updateWeapon(dt) {
    this.fireCooldown = Math.max(
      0,
      this.fireCooldown - dt
    );

    if (this.shootHeld) {
      this.shoot();
    }
  }

  updateCamera() {
    this.view.setCamera(
      this.player,
      this.player.yaw || 0,
      this.player.pitch || 0
    );
  }

  update(dt, time) {
    if (
      !this.playing ||
      this.paused ||
      this.gameOver ||
      !this.ready
    ) {
      return;
    }

    this.player.update(
      this.THREE,
      dt,
      this.joystick,
      this.sprintHeld,
      this.view.config,
      (x, z, y) => this.view.getGroundHeight(x, z, y)
    );

    this.updateObstacles();
    this.updateEnemies(dt, time);
    this.updateWeapon(dt);
    this.updatePickups(time);
    this.updateCamera();

    this.score.update?.(dt);

    const timer = this.$("timer");

    if (timer) {
      timer.textContent = this.score.formattedTime;
    }
}
  
  start() {
    if (!this.ready || this.playing) return;

    try {
      this.resetGame();

      this.initAudio();
      this.pauseAudio();

      this.playing = true;
      this.paused = false;
      this.gameOver = false;

      const menu = this.$("menu");
      const hud = this.$("hud");
      const pauseScreen = this.$("pauseScreen");
      const gameOverScreen = this.$("gameOverScreen");

      if (menu) menu.style.display = "none";
      if (hud) hud.style.display = "block";
      if (pauseScreen) pauseScreen.style.display = "none";
      if (gameOverScreen) gameOverScreen.style.display = "none";

      this.updateCamera();
      this.updateWeaponHud();

      this.toast("SURVIVE!");

    } catch (error) {
      this.showStartError(error);
    }
  }

  resetGame() {
    this.playing = false;
    this.paused = false;
    this.gameOver = false;

    this.joystick.x = 0;
    this.joystick.y = 0;

    this.sprintHeld = false;
    this.shootHeld = false;

    this.fireCooldown = 0;
    this.nearbyPickup = null;

    this.weapons = {};
    this.currentWeapon = null;

    this.player.reset?.();

    this.score.reset?.();

    this.view.resetWorld();

    this.createPickups();

    const timer = this.$("timer");
    if (timer) timer.textContent = "00:00";

    const health = this.$("health");
    if (health) health.textContent = "100";

    this.view.createFirstPersonWeapon("pistol");

    this.updateWeaponHud();
  }

  pause() {
    if (!this.playing || this.gameOver) return;

    this.paused = true;
    this.shootHeld = false;
    this.sprintHeld = false;

    this.joystick.x = 0;
    this.joystick.y = 0;

    this.pauseAudio();

    const pauseScreen = this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "flex";
    }
  }

  resume() {
    if (!this.playing || !this.paused || this.gameOver) {
      return;
    }

    this.paused = false;

    const pauseScreen = this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "none";
    }

    this.initAudio();
  }

  endGame() {
    if (this.gameOver) return;

    this.gameOver = true;
    this.playing = false;
    this.paused = false;

    this.shootHeld = false;
    this.sprintHeld = false;

    this.joystick.x = 0;
    this.joystick.y = 0;

    this.pauseAudio();

    const finalTime = this.score.seconds || 0;
    const best = this.saveDAO.saveBest(finalTime);

    const finalTimeElement = this.$("finalTime");
    const bestElement = this.$("bestTime");

    if (finalTimeElement) {
      finalTimeElement.textContent =
        this.score.formattedTime;
    }

    if (bestElement) {
      bestElement.textContent =
        this.formatTime(best);
    }

    const hud = this.$("hud");
    const gameOverScreen = this.$("gameOverScreen");

    if (hud) hud.style.display = "none";

    if (gameOverScreen) {
      gameOverScreen.style.display = "flex";
    }
  }

  formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));

    const minutes = Math.floor(total / 60);
    const remainder = total % 60;

    return (
      String(minutes).padStart(2, "0") +
      ":" +
      String(remainder).padStart(2, "0")
    );
  }

  setupJoystick() {
    const base = this.$("joystick");
    const knob = this.$("joystickKnob");

    if (!base || !knob) return;

    const update = event => {
      const rect = base.getBoundingClientRect();

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const maxDistance = rect.width * 0.34;

      let dx = event.clientX - centerX;
      let dy = event.clientY - centerY;

      const distance = Math.hypot(dx, dy);

      if (distance > maxDistance) {
        const scale = maxDistance / distance;

        dx *= scale;
        dy *= scale;
      }

      this.joystick.x = dx / maxDistance;
      this.joystick.y = dy / maxDistance;

      knob.style.transform =
        `translate(${dx}px, ${dy}px)`;
    };

    const reset = () => {
      this.joystick.x = 0;
      this.joystick.y = 0;

      knob.style.transform = "translate(0px, 0px)";
      this.joystickPointer = null;
    };

    base.addEventListener("pointerdown", event => {
      if (!this.playing || this.paused) return;

      event.preventDefault();

      this.joystickPointer = event.pointerId;

      base.setPointerCapture?.(event.pointerId);

      update(event);
    });

    base.addEventListener("pointermove", event => {
      if (event.pointerId !== this.joystickPointer) return;

      event.preventDefault();
      update(event);
    });

    base.addEventListener("pointerup", event => {
      if (event.pointerId !== this.joystickPointer) return;

      reset();
    });

    base.addEventListener("pointercancel", reset);
    base.addEventListener("lostpointercapture", reset);
  }

  setupCameraControls() {
    const canvas = this.view.renderer?.domElement;

    if (!canvas) return;

    canvas.style.touchAction = "none";

    let pointerId = null;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener("pointerdown", event => {
      if (!this.playing || this.paused) return;

      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }

      // Ignore joystick and HUD controls.
      if (
        event.target.closest?.(
          "#joystick, #hud button, .control-button"
        )
      ) {
        return;
      }

      pointerId = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;

      canvas.setPointerCapture?.(pointerId);
    });

    canvas.addEventListener("pointermove", event => {
      if (event.pointerId !== pointerId) return;

      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;

      lastX = event.clientX;
      lastY = event.clientY;

      this.player.yaw =
        (this.player.yaw || 0) - dx * 0.004;

      this.player.pitch =
        (this.player.pitch || 0) - dy * 0.004;

      this.player.pitch = this.THREE.MathUtils.clamp(
        this.player.pitch,
        -1.45,
        1.45
      );

      this.updateCamera();
    });

    const endLook = event => {
      if (event.pointerId !== pointerId) return;

      pointerId = null;
    };

    canvas.addEventListener("pointerup", endLook);
    canvas.addEventListener("pointercancel", endLook);
    canvas.addEventListener("lostpointercapture", endLook);

    window.addEventListener("blur", () => {
      pointerId = null;
    });
  }

  setupKeyboardControls() {
    window.addEventListener("keydown", event => {
      if (!this.playing || this.paused) return;

      switch (event.code) {
        case "KeyW":
        case "ArrowUp":
          this.joystick.y = -1;
          break;

        case "KeyS":
        case "ArrowDown":
          this.joystick.y = 1;
          break;

        case "KeyA":
        case "ArrowLeft":
          this.joystick.x = -1;
          break;

        case "KeyD":
        case "ArrowRight":
          this.joystick.x = 1;
          break;

        case "ShiftLeft":
        case "ShiftRight":
          this.sprintHeld = true;
          break;

        case "Space":
          event.preventDefault();
          this.player.jump?.(() => this.sound(240, 0.1));
          break;

        case "KeyE":
          this.pickup();
          break;

        case "Digit1":
          this.switchWeapon("pistol");
          break;

        case "Digit2":
          this.switchWeapon("rifle");
          break;

        case "Digit3":
          this.switchWeapon("shotgun");
          break;

        case "KeyR":
          if (this.currentWeapon) {
            this.currentWeapon.refill?.();
            this.updateWeaponHud();
          }
          break;
      }
    });

    window.addEventListener("keyup", event => {
      switch (event.code) {
        case "KeyW":
        case "ArrowUp":
        case "KeyS":
        case "ArrowDown":
          this.joystick.y = 0;
          break;

        case "KeyA":
        case "ArrowLeft":
        case "KeyD":
        case "ArrowRight":
          this.joystick.x = 0;
          break;

        case "ShiftLeft":
        case "ShiftRight":
          this.sprintHeld = false;
          break;
      }
    });

    window.addEventListener("blur", () => {
      this.joystick.x = 0;
      this.joystick.y = 0;
      this.sprintHeld = false;
      this.shootHeld = false;
    });
  }

  setupButtons() {
    const bindClick = (id, callback) => {
      const element = this.$(id);

      if (!element) return;

      element.addEventListener("click", event => {
        event.preventDefault();
        callback();
      });
    };

    bindClick("start", () => this.start());
    bindClick("pauseBtn", () => this.pause());
    bindClick("resumeBtn", () => this.resume());
    bindClick("restartBtn", () => this.start());
    bindClick("pickupBtn", () => this.pickup());

    bindClick("shootBtn", () => this.shoot());

    bindClick("musicBtn", () => {
      this.musicOn = !this.musicOn;

      if (!this.musicOn) {
        this.pauseAudio();
      } else if (!this.playing) {
        this.playAudio();
      }

      const button = this.$("musicBtn");

      if (button) {
        button.textContent = this.musicOn
          ? "MUSIC ON"
          : "MUSIC OFF";
      }
    });

    const sprintButton = this.$("sprintBtn");

    if (sprintButton) {
      sprintButton.addEventListener("pointerdown", event => {
        event.preventDefault();
        this.sprintHeld = true;
      });

      sprintButton.addEventListener("pointerup", () => {
        this.sprintHeld = false;
      });

      sprintButton.addEventListener("pointercancel", () => {
        this.sprintHeld = false;
      });

      sprintButton.addEventListener("lostpointercapture", () => {
        this.sprintHeld = false;
      });
    }

    const shootButton = this.$("shootBtn");

    if (shootButton) {
      shootButton.addEventListener("pointerdown", event => {
        event.preventDefault();
        this.shootHeld = true;
        this.shoot();
      });

      const releaseShoot = () => {
        this.shootHeld = false;
      };

      shootButton.addEventListener("pointerup", releaseShoot);
      shootButton.addEventListener("pointercancel", releaseShoot);
      shootButton.addEventListener("lostpointercapture", releaseShoot);
    }
  }

  bind() {
    this.makeAudio();

    this.setupButtons();
    this.setupJoystick();
    this.setupCameraControls();
    this.setupKeyboardControls();

    const unlockLobbyMusic = () => {
      if (!this.playing && !this.paused && this.musicOn) {
        this.playAudio();
      }
    };

    document.addEventListener(
      "pointerdown",
      unlockLobbyMusic
    );

    document.addEventListener(
      "keydown",
      unlockLobbyMusic
    );

    this.playAudio();

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.pauseAudio();

        if (this.playing && !this.paused) {
          this.pause();
        }
      } else if (!this.playing && this.musicOn) {
        this.playAudio();
      }
    });
  }
      }
    
          
