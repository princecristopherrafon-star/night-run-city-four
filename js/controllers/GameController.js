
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
    this.fireCooldown = 0;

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

    this.raycaster = new THREE.Raycaster();
    this.enemyTracers = [];

    // Spatial collision cache.
    this.collisionGrid = new Map();
    this.collisionGridCellSize = 8;
    this.collisionGridObstacles = null;
    this.collisionGridBuildings = null;
    this.collisionGridObstacleCount = -1;
    this.collisionGridBuildingCount = -1;
    this.collisionCandidates = [];
    this.collisionCandidateSet = new Set();

    this.$ = id => document.getElementById(id);
  }

  // ==========================================
  // INITIALIZATION
  // ==========================================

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
    }, 2200);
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

    const message = error?.message || String(error);

    this.toast("START ERROR: " + message);

    alert("CS FIRE START ERROR:\n\n" + message);
  }

  // ==========================================
  // AUDIO COMPATIBILITY
  // ==========================================

  makeAudio() {
    if (this.bgMusic) return;

    this.bgMusic = new Audio(
      encodeURI("./assets/BG music.mp3")
    );

    this.bgMusic.loop = true;
    this.bgMusic.volume = 0.75;
    this.bgMusic.preload = "auto";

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

      return audio;
    });
  }

  playAudio() {
    this.makeAudio();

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
  }

  pauseAudio() {
    this.bgMusic?.pause();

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
          this.musicOn ? 0.8 : 0;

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
        this.droneOsc.frequency.value = 42;

        filter.type = "lowpass";
        filter.frequency.value = 100;

        gain.gain.value = 0.025;

        this.droneOsc.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);

        this.droneOsc.start();

      } catch (error) {
        console.warn(
          "CS FIRE audio initialization failed:",
          error
        );
      }
    }

    if (this.audioContext?.state === "suspended") {
      this.audioContext.resume().catch(() => {});
    }

    this.bgMusic?.pause();
  }

  sound(
    frequency = 180,
    duration = 0.14,
    volume = 0.35,
    type = "sawtooth"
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

      const safeDuration = Math.max(
        0.04,
        Math.min(duration, 1)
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
        Math.max(0.001, volume),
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

      oscillator.addEventListener("ended", () => {
        oscillator.disconnect();
        gain.disconnect();
      }, { once: true });

    } catch (error) {
      console.warn("CS FIRE sound failed:", error);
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

    const nearest = Number.isFinite(distance)
      ? distance
      : 50;

    const danger = this.THREE.MathUtils.clamp(
      1 - nearest / 35,
      0,
      1
    );

    const now = this.audioContext.currentTime;

    this.droneOsc.frequency.setTargetAtTime(
      42 + danger * 45,
      now,
      0.2
    );

    this.masterGain.gain.setTargetAtTime(
      this.musicOn ? 0.8 : 0,
      now,
      0.12
    );
  }

  updateEnemySounds() {
    this.view.enemies.forEach((enemy, index) => {
      const audio = this.enemyAudio[index];

      if (!audio) return;

      if (
        !enemy?.group ||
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

  // ==========================================
  // HEALTH HUD
  // ==========================================

  updateHealthHud() {
    const element = this.$("health");

    if (element) {
      element.textContent = String(
        Math.max(0, Math.ceil(this.health))
      );
    }
  }

  // ==========================================
  // WEAPON HUD
  // ==========================================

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
      if (this.currentWeapon) {
        ammo.textContent =
          "AMMO " +
          this.currentWeapon.ammo +
          " / " +
          this.currentWeapon.reserveAmmo;
      } else {
        ammo.textContent = "AMMO --";
      }
    }

    if (shoot) {
      shoot.style.display =
        this.currentWeapon ? "flex" : "none";
    }

    const reloadButton = this.$("reloadBtn");

    if (reloadButton) {
      reloadButton.style.display =
        this.currentWeapon ? "flex" : "none";
    }

    this.renderWeaponInventory();
  }

  renderWeaponInventory() {
    const inventory = this.$("weaponInventory");

    if (!inventory) return;

    inventory.innerHTML = "";

    for (const type of [
      "pistol",
      "rifle",
      "shotgun"
    ]) {
      const weapon = this.weapons[type];

      if (!weapon) continue;

      const button = document.createElement("button");

      button.type = "button";
      button.className = "weapon-slot";

      if (weapon === this.currentWeapon) {
        button.classList.add("active");
      }

      button.textContent =
        type.toUpperCase() +
        " · " +
        weapon.ammo +
        "/" +
        weapon.reserveAmmo;

      button.addEventListener("click", () => {
        if (this.playing && !this.paused) {
          this.switchWeapon(type);
        }
      });

      inventory.appendChild(button);
    }
  }

  // ==========================================
  // WEAPON SWITCHING
  // ==========================================

  switchWeapon(type) {
    const weapon = this.weapons[type];

    if (!weapon) return;

    if (this.currentWeapon === weapon) return;

    this.currentWeapon = weapon;
    this.fireCooldown = 0;


    this.updateWeaponHud();

    this.toast(type.toUpperCase() + " EQUIPPED");

    this.sound(620, 0.1, 0.1, "square");
  }

  // ==========================================
  // PICKUP CREATION
  // ==========================================

  createPickups() {
    for (const object of this.pickupObjects) {
      this.view.scene.remove(object);

      object.geometry?.dispose();
      object.material?.dispose();
    }

    this.pickupObjects = [];

    const THREE = this.THREE;

    const definitions = [
      {
        type: "pistol",
        x: -8,
        z: 8,
        color: 0x55aaff
      },
      {
        type: "rifle",
        x: 25,
        z: 8,
        color: 0xffaa33
      },
      {
        type: "shotgun",
        x: -25,
        z: -8,
        color: 0xff5555
      },
      {
        type: "ammo",
        x: 8,
        z: -8,
        color: 0x55ff99
                },
      {
        type: "ammo",
        x: 0,
        z: 35,
        color: 0x55ff99
      }
    ];

    for (const item of definitions) {
      const geometry = new THREE.BoxGeometry(
        item.type === "ammo" ? 0.6 : 0.9,
        0.35,
        item.type === "ammo" ? 0.6 : 0.9
      );

      const material =
        new THREE.MeshStandardMaterial({
          color: item.color,
          roughness: 0.5,
          metalness: 0.25,
          emissive: item.color,
          emissiveIntensity: 0.15
        });

      const mesh = new THREE.Mesh(
        geometry,
        material
      );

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

  // ==========================================
  // PICKUP COLLECTION
  // ==========================================

  collectPickup(object) {
    if (!object || object.userData.collected) {
      return;
    }

    const type = object.userData.pickupType;

    object.userData.collected = true;

    if (type === "ammo") {
      if (!this.currentWeapon) {
        this.toast("PICK UP A WEAPON FIRST");

        object.userData.collected = false;
        return;
      }

      const added = this.currentWeapon.addAmmo(30);

      if (added > 0) {
        this.toast("RESERVE AMMO +" + added);
      } else {
        this.toast("RESERVE AMMO FULL");
      }

      this.removePickup(object);

      this.updateWeaponHud();

      this.sound(700, 0.1, 0.1);

      return;
    }

    if (!Weapon.isValidType(type)) {
      this.removePickup(object);
      return;
    }

    if (!this.weapons[type]) {
      this.weapons[type] = new Weapon(type);
    } else {
      const added = this.weapons[type].addAmmo(30);

      if (added > 0) {
        this.toast(
          type.toUpperCase() + " AMMO +" + added
        );
      } else {
        this.toast("RESERVE AMMO FULL");
      }
    }

    this.switchWeapon(type);

    this.removePickup(object);

    this.updateWeaponHud();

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
        0.45 +
        Math.sin(
          time * 2 + object.position.x
        ) * 0.08;
    }

    this.findNearbyPickup();
  }

  // ==========================================
  // WEAPON AIMING
  // ==========================================

  getWeaponDirection() {
    const direction = new this.THREE.Vector3();

    this.view.camera.getWorldDirection(direction);

    return direction.normalize();
  }

  // ==========================================
  // SHOOTING SYSTEM
  // ==========================================

  shoot() {
    if (
      !this.playing ||
      this.paused ||
      this.gameOver ||
      !this.currentWeapon ||
      this.fireCooldown > 0
    ) {
      return;
    }

    const weapon = this.currentWeapon;

    // IMPORTANT:
    // Always update HUD when ammunition is empty.
    if (!weapon.consume(1)) {
      this.updateWeaponHud();

      this.toast("OUT OF AMMO");

      this.fireCooldown = 0.25;

      this.sound(100, 0.08, 0.08);

      return;
    }

    // Update immediately after successful consumption.
    this.updateWeaponHud();

    this.fireCooldown = weapon.fireRate;

    const targets = [];
    const enemyLookup = new Map();

    for (const enemy of this.view.enemies) {
      if (
        !enemy ||
        !enemy.active ||
        !enemy.group ||
        !enemy.group.visible
      ) {
        continue;
      }

      enemy.group.traverse(child => {
        if (child.isMesh || child.isSprite) {
          targets.push(child);

          enemyLookup.set(child, enemy);
        }
      });
    }

    const pelletCount = weapon.pellets || 1;
    const spread = weapon.spread || 0;

    const baseDirection = this.getWeaponDirection();

    const hitEnemies = new Map();

    for (let i = 0; i < pelletCount; i++) {
      const direction = baseDirection.clone();

      if (spread > 0) {
        direction.x +=
          (Math.random() - 0.5) * spread;

        direction.y +=
          (Math.random() - 0.5) * spread;

        direction.z +=
          (Math.random() - 0.5) * spread;

        direction.normalize();
      }

      this.raycaster.set(
        this.view.camera.position,
        direction
      );

      this.raycaster.far = weapon.range;

      const hits = this.raycaster.intersectObjects(
        targets,
        false
      );

      if (!hits.length) continue;

      let node = hits[0].object;
      let enemy = null;

      while (node && !enemy) {
        enemy = enemyLookup.get(node) || null;

        node = node.parent;
      }

      if (!enemy) continue;

      hitEnemies.set(
        enemy,
        (hitEnemies.get(enemy) || 0) + weapon.damage
      );
    }

    let eliminated = 0;

    for (const [enemy, damage] of hitEnemies) {
      if (!enemy.active) continue;

      enemy.health -= damage;
      this.playSfx?.("hit");

      enemy.hitReaction?.(
        Math.min(2, damage / 25)
      );

      if (enemy.health <= 0) {
        enemy.health = 0;
        enemy.die?.();

        this.score.kills =
          (this.score.kills || 0) + 1;

        eliminated++;
      }
    }

    // Refresh all ammo displays after firing.
    this.updateWeaponHud();

    if (eliminated > 0) {
      this.toast(
        eliminated === 1
          ? "ENEMY ELIMINATED"
          : eliminated + " ENEMIES ELIMINATED"
      );
    } else if (hitEnemies.size > 0) {
      this.toast("HIT!");
    }

    this.playSfx?.("gun");
  }

  // ==========================================
  // RELOAD SYSTEM
  // ==========================================

  reload() {
    if (
      !this.playing ||
      this.paused ||
      !this.currentWeapon
    ) {
      return;
    }

    const weapon = this.currentWeapon;

    if (weapon.full) {
      this.toast("MAGAZINE FULL");
      return;
    }

    if (weapon.reserveEmpty) {
      this.toast("NO RESERVE AMMO");
      return;
    }

    const transferred = weapon.reload();

    if (transferred <= 0) {
      this.updateWeaponHud();

      this.toast("RELOAD FAILED");

      return;
    }

    this.fireCooldown = 0;

    this.updateWeaponHud();

    this.toast("RELOADED +" + transferred);

    this.playSfx?.("reload");
  }

  // ==========================================
  // PLAYER DAMAGE
  // ==========================================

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

    this.playSfx?.("hit");

    if (this.health <= 0) {
      this.endGame();
    }
  }

  // ==========================================
  // COLLISION SPATIAL GRID
  // ==========================================

  getCollisionCellKey(x, z) {
    const size = this.collisionGridCellSize;

    const cellX = Math.floor(x / size);
    const cellZ = Math.floor(z / size);

    return cellX + ":" + cellZ;
  }

  rebuildCollisionGrid() {
    const obstacles = this.view.obstacles || [];
    const buildings = this.view.buildings || [];

    this.collisionGrid.clear();

    const insert = object => {
      if (
        !object?.position ||
        !object.userData
      ) {
        return;
      }

      const data = object.userData;

      if (data.solid === false) return;

      const halfWidth = (data.width || 0) / 2;
      const halfDepth = (data.depth || 0) / 2;

      if (halfWidth <= 0 || halfDepth <= 0) return;

      const size = this.collisionGridCellSize;

      const minX = Math.floor(
        (object.position.x - halfWidth) / size
      );

      const maxX = Math.floor(
        (object.position.x + halfWidth) / size
      );

      const minZ = Math.floor(
        (object.position.z - halfDepth) / size
      );

      const maxZ = Math.floor(
        (object.position.z + halfDepth) / size
      );

      for (let cellX = minX; cellX <= maxX; cellX++) {
        for (let cellZ = minZ; cellZ <= maxZ; cellZ++) {
          const key = cellX + ":" + cellZ;

          let bucket = this.collisionGrid.get(key);

          if (!bucket) {
            bucket = [];
            this.collisionGrid.set(key, bucket);
          }

          bucket.push(object);
        }
      }
    };

    for (const obstacle of obstacles) {
      insert(obstacle);
    }

    for (const building of buildings) {
      insert(building);
    }

    this.collisionGridObstacles = obstacles;
    this.collisionGridBuildings = buildings;
    this.collisionGridObstacleCount = obstacles.length;
    this.collisionGridBuildingCount = buildings.length;
  }

  getNearbyCollisionObjects(radius = 0.45) {
    const obstacles = this.view.obstacles || [];
    const buildings = this.view.buildings || [];

    if (
      obstacles !== this.collisionGridObstacles ||
      buildings !== this.collisionGridBuildings ||
      obstacles.length !== this.collisionGridObstacleCount ||
      buildings.length !== this.collisionGridBuildingCount
    ) {
      this.rebuildCollisionGrid();
    }

    this.collisionCandidates.length = 0;
    this.collisionCandidateSet.clear();

    const size = this.collisionGridCellSize;

    const minX = Math.floor(
      (this.player.x - radius) / size
    );

    const maxX = Math.floor(
      (this.player.x + radius) / size
    );

    const minZ = Math.floor(
      (this.player.z - radius) / size
    );

    const maxZ = Math.floor(
      (this.player.z + radius) / size
    );

    for (let cellX = minX; cellX <= maxX; cellX++) {
      for (let cellZ = minZ; cellZ <= maxZ; cellZ++) {
        const bucket = this.collisionGrid.get(
          cellX + ":" + cellZ
        );

        if (!bucket) continue;

        for (const object of bucket) {
          if (this.collisionCandidateSet.has(object)) {
            continue;
          }

          this.collisionCandidateSet.add(object);
          this.collisionCandidates.push(object);
        }
      }
    }

    return this.collisionCandidates;
  }

  resolveCollision() {
    const radius = 0.45;

    const playerFeet = this.player.y - 1.7;
    const playerHead = this.player.y + 0.1;

    const obstacles = this.getNearbyCollisionObjects(radius);

    for (const obstacle of obstacles) {
      if (
        !obstacle?.position ||
        !obstacle.userData
      ) {
        continue;
      }

      const data = obstacle.userData;

      if (data.solid === false) continue;

      const bottom = data.bottom ?? -Infinity;
      const top = data.top ?? Infinity;

      if (
        playerFeet >= top ||
        playerHead <= bottom
      ) {
        continue;
      }

      const halfWidth =
        (data.width || 0) / 2;

      const halfDepth =
        (data.depth || 0) / 2;

      if (
        halfWidth <= 0 ||
        halfDepth <= 0
      ) {
        continue;
      }

      const dx =
        this.player.x - obstacle.position.x;

      const dz =
        this.player.z - obstacle.position.z;

      if (
        Math.abs(dx) >= halfWidth + radius ||
        Math.abs(dz) >= halfDepth + radius
      ) {
        continue;
      }

      const overlapX =
        halfWidth + radius - Math.abs(dx);

      const overlapZ =
        halfDepth + radius - Math.abs(dz);

      if (overlapX < overlapZ) {
        this.player.x +=
          Math.sign(dx || 1) * overlapX;

        this.player.velocity.x = 0;

      } else {
        this.player.z +=
          Math.sign(dz || 1) * overlapZ;

        this.player.velocity.z = 0;
      }
    }
  }

  // ==========================================
  // ENEMY BULLET TRACERS
  // ==========================================

  createEnemyTracer(start, end) {
    const THREE = this.THREE;

    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(start.x, start.y, start.z),
      new THREE.Vector3(end.x, end.y, end.z)
    ]);
          const material = new THREE.LineBasicMaterial({
      color: 0xffbd68,
      transparent: true,
      opacity: 0.95,
      depthWrite: false
    });

    const line = new THREE.Line(geometry, material);

    this.view.scene.add(line);

    this.enemyTracers.push({
      line,
      life: 0.14,
      maxLife: 0.14
    });
  }

  updateEnemyTracers(dt) {
    for (let i = this.enemyTracers.length - 1; i >= 0; i--) {
      const tracer = this.enemyTracers[i];

      tracer.life -= dt;

      if (tracer.life <= 0) {
        this.view.scene.remove(tracer.line);
        tracer.line.geometry.dispose();
        tracer.line.material.dispose();
        this.enemyTracers.splice(i, 1);
        continue;
      }

      tracer.line.material.opacity =
        tracer.life / tracer.maxLife;
    }
  }

  clearEnemyTracers() {
    for (const tracer of this.enemyTracers) {
      this.view.scene.remove(tracer.line);
      tracer.line.geometry.dispose();
      tracer.line.material.dispose();
    }

    this.enemyTracers = [];
  }

  // ==========================================
  // ENEMY UPDATE
  // ==========================================

  updateEnemies(dt, time) {
        
     
    let nearestDistance = Infinity;

    for (const enemy of this.view.enemies) {
      if (
        !enemy ||
        !enemy.group ||
        !enemy.group.visible
      ) {
        continue;
      }

      // Keep updating dead enemies so their Death animation can finish.
      enemy.update?.(
        this.player,
        dt,
        time,
        0,
        this.view.config?.enemySpeed || 3,
        this.view.obstacles || [],
        this.view.buildings || []
      );

      if (enemy.active === false) {
        if (enemy.deathFinished) {
          enemy.group.visible = false;
        }

        continue;
      }

      const distance = Math.hypot(
        this.player.x - enemy.group.position.x,
        this.player.z - enemy.group.position.z
      );

      nearestDistance = Math.min(
        nearestDistance,
        distance
      );

      if (distance < 1.5) {
        enemy.attack?.();
        this.damagePlayer(10);
      } else if (distance <= 30) {
        if (!Number.isFinite(enemy._rangedCooldown)) {
          enemy._rangedCooldown = Math.random() * 1.5;
        }

        enemy._rangedCooldown = Math.max(
          0,
          enemy._rangedCooldown - dt
        );

        if (enemy._rangedCooldown <= 0) {
          enemy._rangedCooldown =
            2.2 + Math.random() * 1.2;

          const hitChance = Math.max(
            0.45,
            0.74 - distance * 0.009
          );

          const hitPlayer = Math.random() < hitChance;

          const start = {
            x: enemy.group.position.x,
            y: enemy.group.position.y + 1.35,
            z: enemy.group.position.z
          };

          const end = {
            x: this.player.x + (hitPlayer ? 0 : (Math.random() - 0.5) * 7),
            y: this.player.y - 0.45,
            z: this.player.z + (hitPlayer ? 0 : (Math.random() - 0.5) * 7)
          };

          this.createEnemyTracer(start, end);

          this.playPositionalSfx?.(
            "gun",
            start.x,
            start.y,
            start.z
          );

          if (hitPlayer) {
            this.damagePlayer(
              8 + Math.floor(Math.random() * 5)
            );
          }
        }
      }
    }

    this.updateAudio(nearestDistance);

    this.updateEnemySounds();
  }

  // ==========================================
  // CAMERA
  // ==========================================

  updateCamera() {
    this.view.setCamera(
      this.player,
      this.player.yaw || 0,
      this.player.pitch || 0
    );
  }

  // ==========================================
  // WEAPON TIMING
  // ==========================================

  updateWeapon(dt) {
    this.fireCooldown = Math.max(
      0,
      this.fireCooldown - dt
    );

    this.damageCooldown = Math.max(
      0,
      this.damageCooldown - dt
    );

    if (
      this.shootHeld &&
      this.fireCooldown <= 0
    ) {
      this.shoot();
    }
  }

  // ==========================================
  // MAIN GAME UPDATE
  // ==========================================

  update(dt, time) {
    if (
      !this.playing ||
      this.paused ||
      this.gameOver
    ) {
      return;
    }

    dt = Math.min(
      Math.max(Number(dt) || 0, 0),
      0.05
    );

    const config = this.view.config || {};

    this.player.update(
      this.THREE,
      dt,
      this.joystick,
      this.sprintHeld,
      config,
      (x, z, y) =>
        this.view.getGroundHeight(x, z, y)
    );

        this.resolveCollision();

    this.view.updatePlayerAvatar?.(dt);

    this.updateEnemies(dt, time);

    this.updateWeapon(dt);

    this.updatePickups();

    this.updateCamera();

    this.updateEnemyTracers(dt);

    this.updateHealthHud();

    this.score.update?.(dt);

    const timer = this.$("timer");

    if (timer) {
      timer.textContent = this.formatTime(
        this.score.elapsed || 0
      );
    }
  }

  // ==========================================
  // TIMER
  // ==========================================

  formatTime(seconds) {
    const total = Math.max(
      0,
      Math.floor(Number(seconds) || 0)
    );

    const minutes = Math.floor(total / 60);
    const remaining = total % 60;

    return (
      String(minutes).padStart(2, "0") +
      ":" +
      String(remaining).padStart(2, "0")
    );
  }

  // ==========================================
  // INPUT RESET
  // ==========================================

  resetInput() {
    this.joystick.x = 0;
    this.joystick.y = 0;

    this.keys.clear();

    this.sprintHeld = false;
    this.shootHeld = false;

    this.joystickPointer = null;

    const knob = this.$("joystickKnob");

    if (knob) {
      knob.style.transform =
        "translate(0px, 0px)";
    }
  }

  // ==========================================
  // GAME RESET
  // ==========================================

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

    this.nearbyPickup = null;

    this.player.reset?.();
    this.score.reset?.();

        this.clearEnemyTracers();

    this.view.disposePlayerAvatar?.();

    this.view.resetWorld();

    this.view.createPlayerAvatar?.(
      this.player,
      this.view.playerCharacterIndex ?? 0
    );

    this.weapons.pistol = new Weapon("pistol");

    this.currentWeapon = this.weapons.pistol;

    this.createPickups();

    

    this.updateWeaponHud();
    this.updateHealthHud();

    const timer = this.$("timer");

    if (timer) {
      timer.textContent = "00:00";
    }

    const gameOverScreen =
      this.$("gameOverScreen");

    if (gameOverScreen) {
      gameOverScreen.style.display = "none";
    }

    const pauseScreen =
      this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "none";
    }
  }

  // ==========================================
  // START GAME
  // ==========================================

  start() {
    if (this.playing && !this.gameOver) {
      return;
    }

    try {
      this.resetGame();

      this.initAudio();

      this.pauseAudio();

      this.playing = true;
      this.paused = false;
      this.gameOver = false;

      const menu = this.$("menu");
      const hud = this.$("hud");

      if (menu) {
        menu.style.display = "none";
      }

      if (hud) {
        hud.style.display = "flex";
      }

      this.updateCamera();

      this.updateWeaponHud();

      this.toast("CS FIRE — GOOD LUCK!");

    } catch (error) {
      this.showStartError(error);
    }
  }

  // ==========================================
  // RESTART
  // ==========================================

  restart() {
    this.playing = false;
    this.paused = false;
    this.gameOver = false;

    this.start();
  }

  // ==========================================
  // PAUSE
  // ==========================================

  pause() {
    if (!this.playing || this.paused) {
      return;
    }

    this.paused = true;

    this.resetInput();

    this.pauseAudio();

    const pauseScreen =
      this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "flex";
    }
  }

  // ==========================================
  // RESUME
  // ==========================================

  resume() {
    if (
      !this.playing ||
      !this.paused ||
      this.gameOver
    ) {
      return;
    }

    this.paused = false;

    const pauseScreen =
      this.$("pauseScreen");

    if (pauseScreen) {
      pauseScreen.style.display = "none";
    }

    this.initAudio();

    this.pauseAudio();
  }

  // ==========================================
  // GAME OVER
  // ==========================================

  endGame() {
    if (this.gameOver) return;

    this.gameOver = true;
    this.playing = false;
    this.paused = false;

    this.resetInput();

    this.pauseAudio();

    const finalTime =
      this.score.elapsed || 0;

    this.score.finish?.();

    const best = this.saveDAO.saveBest
      ? this.saveDAO.saveBest(finalTime)
      : this.saveDAO.getBest?.() || finalTime;

    const finalTimeElement =
      this.$("finalTime");

    const bestTimeElement =
      this.$("bestTime");

    const gameOverScreen =
      this.$("gameOverScreen");

    const hud = this.$("hud");

    const pauseScreen =
      this.$("pauseScreen");

    if (finalTimeElement) {
      finalTimeElement.textContent =
        this.formatTime(finalTime);
    }

    if (bestTimeElement) {
      bestTimeElement.textContent =
        this.formatTime(best);

    }

    if (hud) {
      hud.style.display = "none";
    }

    if (pauseScreen) {
      pauseScreen.style.display = "none";
    }

    if (gameOverScreen) {
      gameOverScreen.style.display = "flex";
    }
  }

  // ==========================================
  // MOBILE JOYSTICK
  // ==========================================

  setupJoystick() {
    const base = this.$("joystick");
    const knob = this.$("joystickKnob");

    if (!base || !knob) return;

    const update = event => {
      if (
        this.joystickPointer !== event.pointerId
      ) {
        return;  
            }

      const rect = base.getBoundingClientRect();

      const centerX =
        rect.left + rect.width / 2;

      const centerY =
        rect.top + rect.height / 2;

      let x = event.clientX - centerX;
      let y = event.clientY - centerY;

      const max = rect.width * 0.32;

      const length = Math.hypot(x, y);

      if (length > max) {
        x = (x / length) * max;
        y = (y / length) * max;
      }

      this.joystick.x = x / max;
      this.joystick.y = y / max;

      knob.style.transform =
        `translate(${x}px, ${y}px)`;
          };

    base.addEventListener(
      "pointerdown",
      event => {
        if (!this.playing || this.paused) {
          return;
        }

        event.preventDefault();

        this.joystickPointer = event.pointerId;

        base.setPointerCapture?.(
          event.pointerId
        );

        update(event);
      }
    );

    base.addEventListener(
      "pointermove",
      update
    );

    const release = event => {
      if (
        this.joystickPointer !== event.pointerId
      ) {
        return;
      }

      this.joystickPointer = null;

      this.joystick.x = 0;
      this.joystick.y = 0;

      knob.style.transform =
        "translate(0px, 0px)";
    };
    
    base.addEventListener("pointerup", release);
    base.addEventListener("pointercancel", release);
    base.addEventListener(
      "lostpointercapture",
      release
    );
  }

  // ==========================================
  // CAMERA TOUCH CONTROLS
  // ==========================================

  setupCameraControls() {
    const canvas = this.view.renderer?.domElement;

    if (!canvas) {
      console.error(
        "CS FIRE: Game canvas not found."
      );

      return;
    }

    let activePointer = null;

    let lastX = 0;
    let lastY = 0;

    const sensitivity = 0.004;

    document.body.style.touchAction = "none";
    canvas.style.touchAction = "none";

    canvas.addEventListener(
      "pointerdown",
      event => {
        if (!this.playing || this.paused) {
          return;
        }

        if (
          event.target.closest?.(
            "#joystick, #hud button, .control-button"
          )
        ) {
          return;
        }

        activePointer = event.pointerId;

        lastX = event.clientX;
        lastY = event.clientY;

        canvas.setPointerCapture?.(
          event.pointerId
        );
      }
    );

    canvas.addEventListener(
      "pointermove",
      event => {
        if (
          activePointer !== event.pointerId
        ) {
          return;
        }

        if (!this.playing || this.paused) {
          return;
        }

        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;

        lastX = event.clientX;
        lastY = event.clientY;

        this.player.yaw -= dx * sensitivity;

        this.player.pitch -= dy * sensitivity;

        this.player.pitch =
          this.THREE.MathUtils.clamp(
            this.player.pitch,
            -1.45,
            1.45
          );

        this.updateCamera();
      }
    );

    const release = event => {
      if (
        activePointer !== event.pointerId
      ) {
        return;
      }

      activePointer = null;
    };

    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);

    canvas.addEventListener(
      "lostpointercapture",
      release
    );
  }

  // ==========================================
  // KEYBOARD CONTROLS
  // ==========================================

  setupKeyboardControls() {
    const updateMovement = () => {
      let x = 0;
      let y = 0;

      if (
        this.keys.has("KeyA") ||
        this.keys.has("ArrowLeft")
      ) {
        x -= 1;
      }

      if (
        this.keys.has("KeyD") ||
        this.keys.has("ArrowRight")
      ) {
        x += 1;
      }

      if (
        this.keys.has("KeyW") ||
        this.keys.has("ArrowUp")
      ) {
        y -= 1;
      }

      if (
        this.keys.has("KeyS") ||
        this.keys.has("ArrowDown")
      ) {
        y += 1;
      }

      const length = Math.hypot(x, y) || 1;

      this.joystick.x = x / length;
      this.joystick.y = y / length;

      this.sprintHeld =
        this.keys.has("ShiftLeft") ||
        this.keys.has("ShiftRight");
    };

    window.addEventListener(
      "keydown",
      event => {
        if (!this.playing || this.paused) {
          return;
        }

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
          this.player.jump?.(
            (frequency, duration, volume) =>
              this.sound(
                frequency,
                duration,
                volume
              )
          );
        }

        if (event.code === "KeyE") {
          this.pickup();
        }

        if (event.code === "Digit1") {
          this.switchWeapon("pistol");
        }

        if (event.code === "Digit2") {
          this.switchWeapon("rifle");
        }

        if (event.code === "Digit3") {
          this.switchWeapon("shotgun");
        }

        if (event.code === "KeyR") {
          this.reload();
        }
      }
    );

    window.addEventListener(
      "keyup",
      event => {
        this.keys.delete(event.code);

        updateMovement();
      }
    );

    window.addEventListener(
      "blur",
      () => {
        this.resetInput();
      }
    );
  }

  // ==========================================
  // BUTTON CONTROLS
  // ==========================================

  setupButtons() {
    const bindClick = (id, callback) => {
      const element = this.$(id);

      if (!element) return;

      element.addEventListener(
        "click",
        event => {
          event.preventDefault();

          callback();
        }
      );
    };

    bindClick("start", () => this.start());

    bindClick("pauseBtn", () => this.pause());

    bindClick("resumeBtn", () => this.resume());

    bindClick("restartBtn", () => this.restart());

    bindClick("playAgainBtn", () => this.restart());

    bindClick("pickupBtn", () => this.pickup());

    bindClick("reloadBtn", () => this.reload());

        const jumpButton = this.$("jumpBtn");

    if (jumpButton) {
      jumpButton.addEventListener(
        "pointerdown",
        event => {
          if (!this.playing || this.paused) {
            return;
          }

          event.preventDefault();

          this.player.jump?.(
            (frequency, duration, volume) =>
              this.sound(
                frequency,
                duration,
                volume
              )
          );
        }
      );
    }

    const musicButton = this.$("musicBtn");

    if (musicButton) {
      musicButton.addEventListener(
        "click",
        () => {
          this.musicOn = !this.musicOn;

          musicButton.textContent =
            this.musicOn
              ? "MUSIC ON"
              : "MUSIC OFF";

          if (!this.musicOn) {
            this.pauseAudio();
          } else if (!this.playing) {
            this.playAudio();
          }

          if (this.masterGain) {
            this.masterGain.gain.value =
              this.musicOn ? 0.8 : 0;
          }
        }
      );
    }

    const sprintButton = this.$("sprintBtn");

    if (sprintButton) {
      sprintButton.addEventListener(
        "pointerdown",
        event => {
          if (!this.playing || this.paused) {
            return;
          }

          event.preventDefault();

          sprintButton.setPointerCapture?.(
            event.pointerId
          );

          this.sprintHeld = true;
        }
      );

      const releaseSprint = () => {
        this.sprintHeld = false;
      };

      sprintButton.addEventListener(
        "pointerup",
        releaseSprint
      );

      sprintButton.addEventListener(
        "pointercancel",
        releaseSprint
      );

      sprintButton.addEventListener(
        "lostpointercapture",
        releaseSprint
      );

      sprintButton.addEventListener(
        "pointerleave",
        releaseSprint
      );
    }

    const shootButton = this.$("shootBtn");

    if (shootButton) {
      shootButton.addEventListener(
        "pointerdown",
        event => {
          if (!this.playing || this.paused) {
            return;
          }

          event.preventDefault();

          shootButton.setPointerCapture?.(
            event.pointerId
          );

          this.shootHeld = true;

          this.shoot();
        }
      );

      const releaseShoot = () => {
        this.shootHeld = false;
      };

      shootButton.addEventListener(
        "pointerup",
        releaseShoot
      );

      shootButton.addEventListener(
        "pointercancel",
        releaseShoot
      );

      shootButton.addEventListener(
        "lostpointercapture",
        releaseShoot
      );

      shootButton.addEventListener(
        "pointerleave",
        releaseShoot
      );
    }
  }

  // ==========================================
  // BIND ALL CONTROLS
  // ==========================================

  bind() {
    this.makeAudio();

    this.setupButtons();

    this.setupJoystick();

    this.setupCameraControls();

    this.setupKeyboardControls();

    const unlockLobbyMusic = () => {
      if (
        !this.playing &&
        !this.paused &&
        !this.gameOver &&
        this.musicOn
      ) {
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

    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) {
          if (
            this.playing &&
            !this.paused
          ) {
            this.pause();
          }

          this.pauseAudio();
        }
      }
    );

    this.playAudio();
  }
            }
            
