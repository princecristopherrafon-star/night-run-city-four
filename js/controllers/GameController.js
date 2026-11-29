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

    this.maxHealth = 100;
    this.health = 100;
    this.damageCooldown = 0;

    this.joystick = { x: 0, y: 0 };
    this.joystickPointer = null;

    this.sprintHeld = false;
    this.shootHeld = false;

    this.keys = new Set();

    this.musicOn = true;
    this.bgMusic = null;
    this.audioContext = null;
    this.masterGain = null;
    this.droneOsc = null;
    this.enemyAudio = [];

    this.clock = null;
    this.toastTimer = null;

    this.weapons = {};
    this.currentWeapon = null;

    this.pickupObjects = [];
    this.nearbyPickup = null;

    this.fireCooldown = 0;
    this.raycaster = new THREE.Raycaster();

    this.$ = id => document.getElementById(id);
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
    console.error("CS FIRE START ERROR:", error);

    this.playing = false;
    this.paused = false;

    this.pauseAudio();

    const menu = this.$("menu");
    const hud = this.$("hud");

    if (menu) menu.style.display = "flex";
    if (hud) hud.style.display = "none";

    const message =
      error?.message || String(error) || "Unknown error";

    this.toast("START ERROR: " + message);

    alert("CS FIRE START ERROR:\n\n" + message);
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

    // Background music is lobby-only.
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

    // Never resume lobby music during gameplay.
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

  updateHealthHud() {
    const healthElement = this.$("health");

    if (healthElement) {
      healthElement.textContent = String(
        Math.max(0, Math.ceil(this.health))
      );
    }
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
    for (const object of this.pickupObjects) {
      this.view.scene.remove(object);
      object.geometry?.dispose();
      object.material?.dispose();
    }

    this.pickupObjects = [];

    const THREE = this.THREE;

    const definitions = [
      { type: "pistol", x: -8, z: 8, color: 0x55aaff },
      { type: "rifle", x: 25, z: 8, color: 0xffaa33 },
      { type: "shotgun", x: -25, z: -8, color: 0xff5555 },
      { type: "ammo", x: 8, z: -8, color: 0x55ff99 },
      { type: "ammo", x: 0, z: 35, color: 0x55ff99 }
    ];

    for (const item of definitions) {
      const geometry = new THREE.BoxGeometry(
        item.type === "ammo" ? 0.6 : 0.9,
        0.35,
        item.type === "ammo" ? 0.6 : 0.9
      );

      const material = new THREE.MeshStandardMaterial({
        color: item.color,
        roughness: 0.5,
        metalness: 0.25,
        emissive: item.color,
        emissiveIntensity: 0.15
      });

      const mesh = new THREE.Mesh(geometry, material);

      mesh.position.set(item.x, 0.45, item.z);
      mesh.castShadow = false;
      mesh.receiveShadow = false;

      mesh.userData.pickupType = item.type;
      mesh.userData.collected = false;

      this.view.scene.add(mesh);
      this.pickupObjects.push(mesh);
    }
  }

  removePickup(object) {
    if (!object) return;

    this.view.scene.remove(object);

    object.geometry?.dispose();
    object.material?.dispose();

    this.pickupObjects = this.pickupObjects.filter(
      item => item !== object
    );
  }

  collectPickup(object) {
    if (!object || object.userData.collected) return;

    const type = object.userData.pickupType;

    object.userData.collected = true;

    if (type === "ammo") {
      if (this.currentWeapon) {
        this.currentWeapon.ammo += 30;
        this.toast("AMMO +30");
      } else {
        this.toast("PICK UP A WEAPON FIRST");
      }

      this.removePickup(object);
      this.updateWeaponHud();
      this.sound(700, 0.1, 0.1);
      return;
    }

    if (!this.weapons[type]) {
      this.weapons[type] = new Weapon(type);
    } else {
      this.weapons[type].ammo += 30;
    }

    this.switchWeapon(type);

    this.removePickup(object);

    this.sound(800, 0.12, 0.12);
  }

  findNearbyPickup() {
    let nearest = null;
    let nearestDistance = Infinity;

    for (const object of this.pickupObjects) {
      if (object.userData.collected) continue;

      const distance = Math.hypot(
        this.player.x - object.position.x,
        this.player.z - object.position.z
      );

      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = object;
      }
    }

    this.nearbyPickup =
      nearestDistance <= 2.8 ? nearest : null;

    const button = this.$("pickupBtn");

    if (button) {
      button.style.display =
        this.nearbyPickup ? "flex" : "none";
    }
  }

  pickup() {
    if (
      !this.playing ||
      this.paused ||
      !this.nearbyPickup
    ) {
      return;
    }

    this.collectPickup(this.nearbyPickup);
    this.nearbyPickup = null;
  }

  updatePickups() {
    const time = performance.now() * 0.001;

    for (const object of this.pickupObjects) {
      if (object.userData.collected) continue;

      object.rotation.y += 0.012;
      object.position.y =
        0.45 + Math.sin(time * 2 + object.position.x) * 0.08;
    }

    this.findNearbyPickup();
  }

  getWeaponDirection() {
    const direction = new this.THREE.Vector3();

    this.view.camera.getWorldDirection(direction);

    return direction.normalize();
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

    if (this.currentWeapon.ammo <= 0) {
      this.toast("OUT OF AMMO");
      this.sound(100, 0.08, 0.08);
      this.fireCooldown = 0.25;
      return;
    }

    const weapon = this.currentWeapon;

    this.fireCooldown =
      weapon.fireRate || 0.22;

    weapon.ammo--;

    const direction = this.getWeaponDirection();

    this.raycaster.set(
      this.view.camera.position,
      direction
    );

    this.raycaster.far =
      weapon.range || 100;

    const targets = [];

    for (const enemy of this.view.enemies) {
      if (
        enemy.active === false ||
        !enemy.group ||
        !enemy.group.visible
      ) {
        continue;
      }

      enemy.group.traverse(child => {
        if (child.isMesh) targets.push(child);
      });
    }

    const hits = this.raycaster.intersectObjects(
      targets,
      false
    );

    if (hits.length > 0) {
      const hit = hits[0];

      let enemy = this.view.enemies.find(item => {
        let node = hit.object;

        while (node) {
          if (node === item.group) return true;
          node = node.parent;
        }

        return false;
      });

      if (enemy) {
        if (typeof enemy.health !== "number") {
          enemy.health = 100;
        }

        const damage = weapon.damage || 25;

        enemy.health -= damage;

        enemy.hitReaction?.(damage);

        if (enemy.health <= 0) {
          enemy.health = 0;
          enemy.active = false;

          if (enemy.group) {
            enemy.group.visible = false;
          }

          this.score.kills =
            (this.score.kills || 0) + 1;

          this.toast("ENEMY ELIMINATED");
        } else {
          this.toast("HIT!");
        }
      }
    }

    this.updateWeaponHud();

    this.sound(weapon.soundFrequency || 180, 0.07, 0.1, "square");
  }

  reload() {
    if (!this.currentWeapon) return;

    const weapon = this.currentWeapon;

    if (weapon.ammo >= (weapon.magazineSize || 30)) {
      this.toast("MAGAZINE FULL");
      return;
    }

    const reserve = weapon.reserveAmmo || 0;

    if (reserve <= 0) {
      this.toast("NO RESERVE AMMO");
      return;
    }

    const capacity =
      weapon.magazineSize || 30;

    const needed = capacity - weapon.ammo;
    const amount = Math.min(needed, reserve);

    weapon.ammo += amount;
    weapon.reserveAmmo -= amount;

    this.updateWeaponHud();

    this.toast("RELOADED");

    this.sound(420, 0.15, 0.1);
  }

  damagePlayer(amount = 10) {
    if (
      !this.playing ||
      this.paused ||
      this.gameOver ||
      this.damageCooldown > 0
    ) {
      return;
    }

    this.damageCooldown = 0.7;

    this.health = Math.max(
      0,
      this.health - amount
    );

    this.updateHealthHud();

    const hud = this.$("hud");

    if (hud) {
      hud.classList.add("damaged");

      setTimeout(() => {
        hud.classList.remove("damaged");
      }, 180);
    }

    this.sound(85, 0.12, 0.12, "sawtooth");

    if (this.health <= 0) {
      this.endGame();
    }
    }
    resolveCollision() {
    const radius = 0.45;

    const obstacles = [
      ...(this.view.obstacles || []),
      ...(this.view.buildings || [])
    ];

    for (const obstacle of obstacles) {
      if (!obstacle?.position || !obstacle.userData) continue;

      const data = obstacle.userData;

      const halfWidth = data.halfWidth || 0;
      const halfDepth = data.halfDepth || 0;

      const dx = this.player.x - obstacle.position.x;
      const dz = this.player.z - obstacle.position.z;

      if (
        Math.abs(dx) >= halfWidth + radius ||
        Math.abs(dz) >= halfDepth + radius
      ) {
        continue;
      }

      const overlapX = halfWidth + radius - Math.abs(dx);
      const overlapZ = halfDepth + radius - Math.abs(dz);

      if (overlapX < overlapZ) {
        this.player.x += Math.sign(dx || 1) * overlapX;
      } else {
        this.player.z += Math.sign(dz || 1) * overlapZ;
      }
    }
  }

  updateEnemies(dt, time) {
    let nearestDistance = Infinity;

    for (const enemy of this.view.enemies) {
      if (
        !enemy ||
        enemy.active === false ||
        !enemy.group ||
        !enemy.group.visible
      ) {
        continue;
      }

      enemy.update?.(
        this.player,
        dt,
        time,
        0,
        this.view.config?.enemySpeed,
        this.view.obstacles,
        this.view.buildings
      );

      const distance = Math.hypot(
        this.player.x - enemy.group.position.x,
        this.player.z - enemy.group.position.z
      );

      nearestDistance = Math.min(
        nearestDistance,
        distance
      );

      if (distance < 1.5) {
        this.damagePlayer(10);
      }
    }

    this.updateAudio(nearestDistance);
    this.updateEnemySounds();
  }

  updateCamera() {
    this.view.setCamera(
      this.player,
      this.player.yaw || 0,
      this.player.pitch || 0
    );
  }

  updateWeapon(dt) {
    this.fireCooldown = Math.max(
      0,
      this.fireCooldown - dt
    );

    this.damageCooldown = Math.max(
      0,
      this.damageCooldown - dt
    );

    if (this.shootHeld && this.fireCooldown <= 0) {
      this.shoot();
    }
  }

  update(dt, time) {
    if (
      !this.playing ||
      this.paused ||
      this.gameOver
    ) {
      return;
    }

    const config = this.view.config || {};

    this.player.update(
      this.THREE,
      dt,
      this.joystick,
      this.sprintHeld,
      config,
      (x, z, y) => this.view.getGroundHeight(x, z, y)
    );

    this.resolveCollision();

    this.updateEnemies(dt, time);
    this.updateWeapon(dt);
    this.updatePickups();
    this.updateCamera();
    this.updateHealthHud();

    this.score.update?.(dt);

    const timer = this.$("timer");

    if (timer) {
      timer.textContent = this.formatTime(
        this.score.elapsed || 0
      );
    }
  }

  formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds));

    const minutes = Math.floor(total / 60);
    const remaining = total % 60;

    return (
      String(minutes).padStart(2, "0") +
      ":" +
      String(remaining).padStart(2, "0")
    );
  }

  resetInput() {
    this.joystick.x = 0;
    this.joystick.y = 0;

    this.keys.clear();

    this.sprintHeld = false;
    this.shootHeld = false;

    this.joystickPointer = null;

    const knob = this.$("joystickKnob");

    if (knob) {
      knob.style.transform = "translate(0px, 0px)";
    }
  }

  resetGame() {
    this.playing = false;
    this.paused = false;
    this.gameOver = false;

    this.health = this.maxHealth;
    this.damageCooldown = 0;
    this.fireCooldown = 0;

    this.resetInput();

    this.weapons = {};
    this.currentWeapon = null;

    this.player.reset?.();
    this.score.reset?.();

    this.view.resetWorld();

    // Give the player a real pistol, not just a visual model.
    this.weapons.pistol = new Weapon("pistol");

    this.currentWeapon = this.weapons.pistol;

    this.createPickups();

    this.view.createFirstPersonWeapon("pistol");

    this.updateWeaponHud();
    this.updateHealthHud();

    const timer = this.$("timer");

    if (timer) {
      timer.textContent = "00:00";
    }

    const gameOverScreen = this.$("gameOverScreen");

    if (gameOverScreen) {
      gameOverScreen.style.display = "none";
    }
  }

  start() {
    if (this.playing && !this.gameOver) return;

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

      if (menu) menu.style.display = "none";
      if (hud) hud.style.display = "flex";
      if (pauseScreen) pauseScreen.style.display = "none";

      this.updateCamera();
      this.updateWeaponHud();

      this.toast("CS FIRE — GOOD LUCK!");

    } catch (error) {
      this.showStartError(error);
    }
  }

  restart() {
    this.playing = false;
    this.paused = false;
    this.gameOver = false;

    this.start();
  }

  pause() {
    if (!this.playing || this.paused) return;

    this.paused = true;

    this.resetInput();
    this.pauseAudio();

    const pauseScreen = this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "flex";
    }
  }

  resume() {
    if (!this.playing || !this.paused || this.gameOver) return;

    this.paused = false;

    const pauseScreen = this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "none";
    }

    this.initAudio();
    this.pauseAudio();
  }

  endGame() {
    if (this.gameOver) return;

    this.gameOver = true;
    this.playing = false;
    this.paused = false;

    this.resetInput();
    this.pauseAudio();

    const finalTime = this.score.elapsed || 0;

    this.score.finish?.();

    const best = this.saveDAO.saveBest
      ? this.saveDAO.saveBest(finalTime)
      : this.saveDAO.getBest?.() || finalTime;

    const finalTimeElement = this.$("finalTime");
    const bestTimeElement = this.$("bestTime");
    const gameOverScreen = this.$("gameOverScreen");
    const hud = this.$("hud");
    const pauseScreen = this.$("pauseScreen");

    if (finalTimeElement) {
      finalTimeElement.textContent = this.formatTime(finalTime);
    }

    if (bestTimeElement) {
      bestTimeElement.textContent = this.formatTime(
        typeof best === "number" ? best : finalTime
      );
    }

    if (hud) hud.style.display = "none";
    if (pauseScreen) pauseScreen.style.display = "none";

    if (gameOverScreen) {
      gameOverScreen.style.display = "flex";
    }
  }

  setupJoystick() {
    const base = this.$("joystick");
    const knob = this.$("joystickKnob");

    if (!base || !knob) return;

    const update = event => {
      if (this.joystickPointer !== event.pointerId) return;

      const rect = base.getBoundingClientRect();

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      let x = event.clientX - centerX;
      let y = event.clientY - centerY;

      const max = rect.width * 0.32;
      const length = Math.hypot(x, y);

      if (length > max) {
        x = x / length * max;
        y = y / length * max;
      }

      this.joystick.x = x / max;
      this.joystick.y = y / max;

      knob.style.transform =
        `translate(${x}px, ${y}px)`;
    };

    base.addEventListener("pointerdown", event => {
      if (!this.playing || this.paused) return;

      event.preventDefault();

      this.joystickPointer = event.pointerId;

      base.setPointerCapture?.(event.pointerId);

      update(event);
    });

    base.addEventListener("pointermove", update);

    const release = event => {
      if (this.joystickPointer !== event.pointerId) return;

      this.joystickPointer = null;

      this.joystick.x = 0;
      this.joystick.y = 0;

      knob.style.transform = "translate(0px, 0px)";
    };

    base.addEventListener("pointerup", release);
    base.addEventListener("pointercancel", release);
    base.addEventListener("lostpointercapture", release);
  }

  setupCameraControls() {
    const canvas = this.view.renderer.domElement;

    let activePointer = null;
    let lastX = 0;
    let lastY = 0;

    const sensitivity = 0.004;

    canvas.style.touchAction = "none";

    canvas.addEventListener("pointerdown", event => {
      if (!this.playing || this.paused) return;

      if (event.target.closest?.(
        "#joystick, #hud button, .control-button"
      )) {
        return;
      }

      activePointer = event.pointerId;

      lastX = event.clientX;
      lastY = event.clientY;

      canvas.setPointerCapture?.(event.pointerId);
    });

    canvas.addEventListener("pointermove", event => {
      if (activePointer !== event.pointerId) return;

      if (!this.playing || this.paused) return;

      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;

      lastX = event.clientX;
      lastY = event.clientY;

      this.player.yaw -= dx * sensitivity;

      this.player.pitch -= dy * sensitivity;

      this.player.pitch = this.THREE.MathUtils.clamp(
        this.player.pitch,
        -1.45,
        1.45
      );

      this.updateCamera();
    });

    const release = event => {
      if (activePointer !== event.pointerId) return;
      activePointer = null;
    };

    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("lostpointercapture", release);
  }

  setupKeyboardControls() {
    const updateMovement = () => {
      let x = 0;
      let y = 0;

      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y -= 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y += 1;

      const length = Math.hypot(x, y) || 1;

      this.joystick.x = x / length;
      this.joystick.y = y / length;

      this.sprintHeld =
        this.keys.has("ShiftLeft") ||
        this.keys.has("ShiftRight");
    };

    window.addEventListener("keydown", event => {
      if (!this.playing || this.paused) return;

      this.keys.add(event.code);

      if (
        event.code.startsWith("Arrow") ||
        event.code === "Space"
      ) {
        event.preventDefault();
      }

      updateMovement();

      if (event.repeat) return;

      if (event.code === "Space") {
        this.player.jump?.();
      }

      if (event.code === "KeyE") {
        this.pickup();
      }

      if (event.code === "Digit1") this.switchWeapon("pistol");
      if (event.code === "Digit2") this.switchWeapon("rifle");
      if (event.code === "Digit3") this.switchWeapon("shotgun");

      if (event.code === "KeyR") {
        this.reload();
      }
    });

    window.addEventListener("keyup", event => {
      this.keys.delete(event.code);
      updateMovement();
    });

    window.addEventListener("blur", () => {
      this.resetInput();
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
    bindClick("restartBtn", () => this.restart());
    bindClick("playAgainBtn", () => this.restart());
    bindClick("pickupBtn", () => this.pickup());
    bindClick("jumpBtn", () => this.player.jump?.());

    const musicButton = this.$("musicBtn");

    if (musicButton) {
      musicButton.addEventListener("click", () => {
        this.musicOn = !this.musicOn;

        musicButton.textContent =
          this.musicOn ? "MUSIC ON" : "MUSIC OFF";

        if (!this.musicOn) {
          this.pauseAudio();
        } else if (!this.playing) {
          this.playAudio();
        }

        if (this.masterGain) {
          this.masterGain.gain.value =
            this.musicOn ? 0.12 : 0;
        }
      });
    }

    const sprintButton = this.$("sprintBtn");

    if (sprintButton) {
      sprintButton.addEventListener("pointerdown", event => {
        event.preventDefault();
        this.sprintHeld = true;
      });

      const releaseSprint = () => {
        this.sprintHeld = false;
      };

      sprintButton.addEventListener("pointerup", releaseSprint);
      sprintButton.addEventListener("pointercancel", releaseSprint);
      sprintButton.addEventListener("lostpointercapture", releaseSprint);
    }

    const shootButton = this.$("shootBtn");

    if (shootButton) {
      shootButton.addEventListener("pointerdown", event => {
        event.preventDefault();

        if (!this.playing || this.paused) return;

        this.shootHeld = true;
        this.shoot();
      });

      const releaseShoot = () => {
        this.shootHeld = false;
      };

      shootButton.addEventListener("pointerup", releaseShoot);
      shootButton.addEventListener("pointercancel", releaseShoot);
      shootButton.addEventListener("lostpointercapture", releaseShoot);
      shootButton.addEventListener("pointerleave", releaseShoot);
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

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (this.playing && !this.paused) {
          this.pause();
        }

        this.pauseAudio();
      }
    });

    this.playAudio();
  }
        }
  
