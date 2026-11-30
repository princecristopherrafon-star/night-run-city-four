
const rand = (min, max) => min + Math.random() * (max - min);

const SPAWN_POINTS = [
  { x: 0, z: -48 }
];
const AVOID_ANGLES = [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2];

const MODEL_FILES = [
  "./js/models/GhillieSniper.glb",
  "./js/models/AssaultTeamLeader.glb",
  "./js/models/ConvictCommando.glb",
  "./js/models/BlackOpsOperator.glb"
];

const MODEL_ROLES = ["sniper", "rusher", "commando", "blackops"];

const boundsCache = new WeakMap();

function getBounds(object, isBuilding = false) {
  if (!object || object.visible === false) return null;

  const cached = boundsCache.get(object);
  if (cached) return cached;

  let width;
  let depth;
  let height;

  if (isBuilding && object.userData) {
    width = object.userData.width;
    depth = object.userData.depth;
    height = object.userData.height;
  } else {
    const params = object.geometry?.parameters;
    if (!params) return null;

    width = params.width * (object.scale?.x || 1);
    depth = params.depth * (object.scale?.z || 1);
    height = params.height * (object.scale?.y || 1);
  }

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(depth) ||
    width <= 0 ||
    depth <= 0
  ) return null;

  const bounds = {
    x: object.position.x,
    z: object.position.z,
    halfW: width * 0.5,
    halfD: depth * 0.5,
    height: Number(height) || 0
  };

  boundsCache.set(object, bounds);
  return bounds;
}

export default class Enemy {
  constructor(THREE, scene, textureLoader, seed, portraitPaths) {
    this.THREE = THREE;
    this.scene = scene;
    this.seed = seed;

    this.textureLoader = textureLoader;
    this.portraitPaths = portraitPaths || [];

    this.health = 100;
    this.active = true;
    this.deadUntil = 0;
    this.deathFinished = false;
    this.disposed = false;

    this.role = MODEL_ROLES[
      Math.abs(seed) % MODEL_ROLES.length
    ];

    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.currentAction = null;
    this.currentActionName = "";
    this.modelLoadToken = 0;

    this._nearbyBounds = [];
    this._distance = Infinity;
    this._boundsTimer = 0;
    this._hitTimer = 0;
    this._deathTimer = 0;
    this._attackCooldown = 0;

    if (!this.scene.userData.csFireSquad) {
      this.scene.userData.csFireSquad = {
        members: [],
        alertUntil: 0,
        forceAlert: false,
        lastKnownX: 0,
        lastKnownZ: 0
      };
    }

    this.squad = this.scene.userData.csFireSquad;
    this.squad.members.push(this);

    this.group = new THREE.Group();

    this.group.userData = {
      seed,
      role: this.role,
      hitFlash: 0,
      hitShake: 0,
      hitShakeTime: 0,
      mode: "roam",
      speed: 1,
      phase: 0
    };

    this.texture = null;
    this.picture = null;

    this.createPicture();
    this.reset(seed);
    this.scene.add(this.group);

    this.loadModel();
  }

  // ==========================================
  // FALLBACK PORTRAIT WHILE MODEL LOADS
  // ==========================================

  createPicture() {
    if (!this.portraitPaths.length || !this.textureLoader) return;

    const path = this.portraitPaths[
      Math.abs(this.seed) % this.portraitPaths.length
    ];

    if (!path) return;

    const texture = this.textureLoader.load(
      path,
      loadedTexture => {
        if (this.disposed) {
          loadedTexture.dispose();
          return;
        }

        const image = loadedTexture.image;

        if (image?.width && image?.height && this.picture) {
          const aspect = image.width / image.height;
          const height = 1.8;
          const width = Math.max(0.55, Math.min(1.8, height * aspect));

          this.picture.scale.set(width, height, 1);
        }
      },
      undefined,
      error => {
        console.warn("CS FIRE: Enemy fallback portrait failed:", path, error);
      }
    );

    texture.colorSpace = this.THREE.SRGBColorSpace;
    this.texture = texture;

    const material = new this.THREE.SpriteMaterial({
      map: texture,
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.03,
      depthWrite: false
    });

    this.picture = new this.THREE.Sprite(material);
    this.picture.center.set(0.5, 0);
    this.picture.scale.set(1.35, 1.8, 1);
    this.picture.position.set(0, 0, 0);
    this.picture.renderOrder = 2;

    this.group.add(this.picture);
  }

  // ==========================================
  // LOAD 3D ENEMY MODEL
  // ==========================================

  async loadModel() {
    const token = ++this.modelLoadToken;
    const modelPath = MODEL_FILES[
      Math.abs(this.seed) % MODEL_FILES.length
    ];

    try {
      const { GLTFLoader } = await import(
        "three/addons/loaders/GLTFLoader.js"
      );

      if (this.disposed || token !== this.modelLoadToken) return;

      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(modelPath);

      if (this.disposed || token !== this.modelLoadToken) {
        return;
      }

      const model = gltf.scene;

      model.traverse(child => {
        if (!child.isMesh) return;

        child.castShadow = false;
        child.receiveShadow = false;

        if (child.material) {
          const materials = Array.isArray(child.material)
            ? child.material
            : [child.material];

          for (const material of materials) {
            material.side = this.THREE.FrontSide;
          }
        }
      });

      // Normalize the model height without changing its proportions.
      model.updateMatrixWorld(true);

      const box = new this.THREE.Box3().setFromObject(model);
      const size = new this.THREE.Vector3();
      const center = new this.THREE.Vector3();

      box.getSize(size);
      box.getCenter(center);

      if (size.y > 0.001) {
        const targetHeight = 1.8;
        const scale = targetHeight / size.y;
        model.scale.setScalar(scale);
      }

      model.updateMatrixWorld(true);

      const normalizedBox = new this.THREE.Box3().setFromObject(model);
      const normalizedCenter = new this.THREE.Vector3();
      normalizedBox.getCenter(normalizedCenter);

      // Center the character horizontally and place its feet on the floor.
      model.position.x -= normalizedCenter.x;
      model.position.z -= normalizedCenter.z;
      model.position.y -= normalizedBox.min.y;

      this.model = model;
      this.group.add(model);

      // Remove the temporary portrait after successful 3D loading.
      if (this.picture) {
        this.group.remove(this.picture);

        if (this.picture.material) {
          this.picture.material.dispose();
        }

        this.picture = null;
      }

      if (this.texture) {
        this.texture.dispose();
        this.texture = null;
      }

      if (gltf.animations && gltf.animations.length) {
        this.mixer = new this.THREE.AnimationMixer(model);

        for (const clip of gltf.animations) {
          const name = clip.name || "Animation";
          this.actions[name.toLowerCase()] = this.mixer.clipAction(clip);
        }

        this.mixer.addEventListener("finished", event => {
          if (event.action !== this.currentAction) return;

          const finishedName = this.currentActionName;

          this.currentAction = null;
          this.currentActionName = "";

          if (finishedName === "death") {
            this.deathFinished = true;
          } else if (
            (finishedName === "hit" || finishedName === "attack") &&
            this.active
          ) {
            this.playLocomotion();
          }
        });

        // If this enemy died while its GLB was loading, play Death now.
        if (!this.active) {
          const played = this.playAnimation("death", 0.12, false);

          if (!played) {
            this.deathFinished = true;
          }
        } else {
          this.playAnimation("idle", 0.15);
        }
      } else if (!this.active) {
        this.deathFinished = true;
      }

      console.info(
        `CS FIRE: Loaded ${this.role} model`,
        modelPath,
        "Animations:",
        gltf.animations?.map(clip => clip.name) || []
      );

    } catch (error) {
      if (this.disposed || token !== this.modelLoadToken) return;

      console.error(
        `CS FIRE: Could not load enemy model: ${modelPath}`,
        error
      );

      // The fallback portrait remains visible if model loading fails.
      if (!this.active) {
        this.deathFinished = true;
      }
    }
  }

  // ==========================================
  // ANIMATION HELPERS
  // ==========================================

  findAnimation(name) {
    const key = name.toLowerCase();

    const exact = this.actions[key];
    if (exact) return exact;

    const foundKey = Object.keys(this.actions).find(actionName =>
      actionName.includes(key)
    );

    return foundKey ? this.actions[foundKey] : null;
  }

  playAnimation(name, fade = 0.2, loop = true) {
    if (!this.mixer || this.disposed) return false;

    const action = this.findAnimation(name);
    if (!action) return false;

    if (this.currentAction === action && action.isRunning()) {
      return true;
    }

    if (this.currentAction) {
      this.currentAction.fadeOut(fade);
    }

    action.reset();
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);

    action.setLoop(
      loop ? this.THREE.LoopRepeat : this.THREE.LoopOnce,
      loop ? Infinity : 1
    );

    action.clampWhenFinished = !loop;

    action.fadeIn(fade);
    action.play();

    this.currentAction = action;
    this.currentActionName = name.toLowerCase();

    return true;
  }

  playLocomotion() {
    if (!this.active || this.disposed) return;

    // Do not interrupt a one-shot combat animation.
    if (
      this.currentAction &&
      (this.currentActionName === "attack" ||
       this.currentActionName === "hit") &&
      this.currentAction.isRunning()
    ) {
      return;
    }

    const data = this.group.userData;
    const moving = data.moving === true;

    if (moving) {
      const running = data.mode === "chase";
      const played = this.playAnimation(
        running ? "run" : "walk",
        0.2
      );

      if (!played) this.playAnimation("idle", 0.2);
    } else {
      this.playAnimation("idle", 0.2);
    }
  }

  // ==========================================
  // RESET ENEMY
  // ==========================================

  reset(index = 0) {
    this.health = 100;
    this.active = true;
    this.deadUntil = 0;
    this.deathFinished = false;

    this.group.visible = true;
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);

    const spawn = SPAWN_POINTS[
      Math.abs(index) % SPAWN_POINTS.length
    ];

    // Squad formation faces toward the center of the map (+Z).
    // Sniper stays behind, rusher takes point, and support units hold the flanks.
    const formation = {
      sniper: { x: 0, z: -7 },
      rusher: { x: 0, z: 5 },
      commando: { x: -4, z: 0 },
      blackops: { x: 4, z: 0 }
    };

    const slot = formation[this.role] || { x: 0, z: 0 };
    const x = spawn.x + slot.x + rand(-0.5, 0.5);
    const z = spawn.z + slot.z + rand(-0.5, 0.5);

    this.group.position.set(x, 0, z);

    const data = this.group.userData;

    data.mode = "roam";
    data.roamCenterX = x;
    data.roamCenterZ = z;
    data.targetX = x + rand(-6, 6);
    data.targetZ = z + rand(-6, 6);
    data.nextDecision = 0;
    data.pauseUntil = 0;
    data.lastKnownX = x;
    data.lastKnownZ = z;
    data.phase = rand(0, Math.PI * 2);
    data.speed = rand(0.85, 1.15);
    data.searchDirection = index % 2 === 0 ? 1 : -1;
    data.hitFlash = 0;
    data.hitShake = 0;
    data.hitShakeTime = 0;
    data.moving = false;
    data.scanBaseYaw = rand(-Math.PI, Math.PI);
    data.tacticalDecisionAt = 0;
    data.scatterAngle = (Math.abs(index) % 4) * (Math.PI * 0.5);
    data.searchUntil = 0;

    if (index === 0 && this.squad) {
      this.squad.alertUntil = 0;
      this.squad.forceAlert = false;
    }

    this._hitTimer = 0;
    this._deathTimer = 0;
    this._attackCooldown = 0;
    this._boundsTimer = 0;
    this._nearbyBounds.length = 0;

    if (this.picture) {
      this.picture.position.set(0, 0, 0);
      this.picture.material.color.setHex(0xffffff);
    }

    if (this.model) {
      this.model.visible = true;
    }

    if (this.mixer) {
      this.mixer.stopAllAction();
      this.currentAction = null;
      this.currentActionName = "";
      this.playAnimation("idle", 0.1);
    }
      }
    
  // ==========================================
  // ROAM TARGET
  // ==========================================

  chooseRoamTarget(time) {
    const data = this.group.userData;

    data.targetX = data.roamCenterX + rand(-13, 13);
    data.targetZ = data.roamCenterZ + rand(-13, 13);
    data.nextDecision = time + rand(3, 7);

    if (Math.random() < 0.3) {
      data.pauseUntil = time + rand(0.8, 2.2);
    }
  }

  // ==========================================
  // OBSTACLE AVOIDANCE
  // ==========================================

  getSafeDirection(directionX, directionZ, obstacles) {
    if (!obstacles.length) {
      return { x: directionX, z: directionZ };
    }

    const position = this.group.position;
    let bestScore = -Infinity;
    let bestX = directionX;
    let bestZ = directionZ;

    for (const angle of AVOID_ANGLES) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const candidateX = directionX * cos - directionZ * sin;
      const candidateZ = directionX * sin + directionZ * cos;

      let score = candidateX * directionX + candidateZ * directionZ;

      for (const distance of [1, 2.5, 4]) {
        const checkX = position.x + candidateX * distance;
        const checkZ = position.z + candidateZ * distance;

        for (const obstacle of obstacles) {
          const closestX = Math.max(
            obstacle.x - obstacle.halfW,
            Math.min(checkX, obstacle.x + obstacle.halfW)
          );

          const closestZ = Math.max(
            obstacle.z - obstacle.halfD,
            Math.min(checkZ, obstacle.z + obstacle.halfD)
          );

          const dx = checkX - closestX;
          const dz = checkZ - closestZ;

          if (dx * dx + dz * dz < 0.81) {
            score -= 5;
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestX = candidateX;
        bestZ = candidateZ;
      }
    }

    return { x: bestX, z: bestZ };
  }

  // ==========================================
  // ENEMY UPDATE
  // ==========================================

  update(
    player,
    dt,
    time,
    index,
    enemySpeed,
    obstacles = [],
    buildings = []
  ) {
    if (!this.group.visible) return Infinity;

    dt = Math.min(Math.max(Number(dt) || 0, 0), 0.05);

    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Dead enemies still need updates so their Death clip can finish.
    if (!this.active) {
      this._deathTimer += dt;

      if (!this.mixer && this._deathTimer >= 2.5) {
        this.deathFinished = true;
      }

      return Infinity;
    }

    this._attackCooldown = Math.max(
      0,
      this._attackCooldown - dt
    );

    const enemy = this.group;
    const data = enemy.userData;
    const position = enemy.position;

    const dx = player.x - position.x;
    const dz = player.z - position.z;
    const distanceSquared = dx * dx + dz * dz;
    const distance = Math.sqrt(distanceSquared);

    this._distance = distance;

    let targetX = position.x;
    let targetZ = position.z;
    let speed = 0;

    const isSniper = this.role === "sniper";
    const isRusher = this.role === "rusher";
    const seesPlayer = distanceSquared <= 38 * 38;

    // A nearby sighting alerts the whole squad.
    if (seesPlayer) {
      this.squad.lastKnownX = player.x;
      this.squad.lastKnownZ = player.z;
      this.squad.alertUntil = time + 8;
    }

    if (this.squad.forceAlert) {
      this.squad.lastKnownX = this.squad.forceAlertX;
      this.squad.lastKnownZ = this.squad.forceAlertZ;
      this.squad.alertUntil = time + 8;
      this.squad.forceAlert = false;
    }

    const squadAlert = this.squad.alertUntil > time;

    if (seesPlayer && squadAlert) {
      data.lastKnownX = player.x;
      data.lastKnownZ = player.z;

      // Assign different tactical lanes so the squad spreads out.
      const baseAngle = Math.atan2(
        position.x - player.x,
        position.z - player.z
      );

      const roleOffset = {
        rusher: 0,
        commando: 1.25,
        blackops: -1.25,
        sniper: 0
      };

      const roleRadius = {
        rusher: 3.2,
        commando: 8.5,
        blackops: 8.5,
        sniper: 19
      };

      const angle = baseAngle +
        (roleOffset[this.role] || 0) +
        data.scatterAngle * 0.12;

      const radius = roleRadius[this.role] || 8;
      targetX = player.x + Math.sin(angle) * radius;
      targetZ = player.z + Math.cos(angle) * radius;

      if (isSniper) {
        data.mode = "sniper";
        speed = distance < 15 ? 2.4 * data.speed : 0.9 * data.speed;
      } else if (isRusher) {
        data.mode = "chase";
        const prediction = Math.min(0.35, distance / 24);
        targetX = player.x +
          (player.velocity?.x || 0) * prediction +
          Math.sin(angle) * radius;
        targetZ = player.z +
          (player.velocity?.z || 0) * prediction +
          Math.cos(angle) * radius;
        speed = (Number(enemySpeed) || 3) * data.speed * 1.12;
      } else {
        data.mode = "flank";
        speed = 3.1 * data.speed;
      }

      data.tacticalDecisionAt = time + rand(1.1, 1.8);

    } else if (squadAlert) {
      // Search the last known area after losing sight of the player.
      data.mode = "search";
      data.lastKnownX = this.squad.lastKnownX;
      data.lastKnownZ = this.squad.lastKnownZ;

      if (time >= data.tacticalDecisionAt) {
        const searchAngle = data.scatterAngle + rand(-0.9, 0.9);
        const searchRadius = rand(3, 8);

        data.targetX = data.lastKnownX + Math.sin(searchAngle) * searchRadius;
        data.targetZ = data.lastKnownZ + Math.cos(searchAngle) * searchRadius;
        data.tacticalDecisionAt = time + rand(1.4, 2.4);
      }

      targetX = data.targetX;
      targetZ = data.targetZ;
      speed = 2.2 * data.speed;

    } else {
      data.mode = "roam";

      if (time >= data.nextDecision) {
        this.chooseRoamTarget(time);
      }

      targetX = data.targetX;
      targetZ = data.targetZ;
      speed = time < data.pauseUntil ? 0 : 1.35 * data.speed;

      const roamDX = targetX - position.x;
      const roamDZ = targetZ - position.z;

      if (roamDX * roamDX + roamDZ * roamDZ < 1.44) {
        this.chooseRoamTarget(time);
        targetX = data.targetX;
        targetZ = data.targetZ;
      }
    }

    const moveX = targetX - position.x;
    const moveZ = targetZ - position.z;
    const targetDistance = Math.hypot(moveX, moveZ);

    data.moving = targetDistance > 0.05 && speed > 0;

    if (data.moving) {
      let directionX = moveX / targetDistance;
      let directionZ = moveZ / targetDistance;

      this._boundsTimer -= dt;

      if (this._boundsTimer <= 0) {
        this._boundsTimer = 0.22;
        const nearby = this._nearbyBounds;
        nearby.length = 0;

        for (const object of obstacles) {
          const bounds = getBounds(object, false);
          if (!bounds) continue;

          const ox = bounds.x - position.x;
          const oz = bounds.z - position.z;

          if (ox * ox + oz * oz < 12 * 12) {
            nearby.push(bounds);
          }
        }

        for (const object of buildings) {
          const bounds = getBounds(object, true);
          if (!bounds) continue;

          const ox = bounds.x - position.x;
          const oz = bounds.z - position.z;

          if (ox * ox + oz * oz < 12 * 12) {
            nearby.push(bounds);
          }
        }
      }

      // Separate nearby teammates to avoid a single overlapping cluster.
      let separationX = 0;
      let separationZ = 0;

      for (const teammate of this.squad.members) {
        if (!teammate || teammate === this ||
            !teammate.active || !teammate.group?.visible) continue;

        const tx = position.x - teammate.group.position.x;
        const tz = position.z - teammate.group.position.z;
        const separationSquared = tx * tx + tz * tz;

        if (separationSquared > 0.001 && separationSquared < 2.8 * 2.8) {
          const inverseDistance = 1 / Math.sqrt(separationSquared);
          separationX += tx * inverseDistance;
          separationZ += tz * inverseDistance;
        }
      }

      directionX += separationX * 0.85;
      directionZ += separationZ * 0.85;

      const directionLength = Math.hypot(directionX, directionZ) || 1;
      directionX /= directionLength;
      directionZ /= directionLength;

      const safe = this.getSafeDirection(
        directionX,
        directionZ,
        this._nearbyBounds
      );

      directionX = safe.x;
      directionZ = safe.z;

      const step = Math.min(speed * dt, targetDistance);

      position.x += directionX * step;
      position.z += directionZ * step;
    }

    position.x = this.THREE.MathUtils.clamp(position.x, -72, 72);
    position.z = this.THREE.MathUtils.clamp(position.z, -72, 72);
    position.y = 0;

    // Face combat movement, or slowly scan the area while patrolling.
    if (data.moving || squadAlert) {
      const faceX = data.moving ? targetX - position.x : dx;
      const faceZ = data.moving ? targetZ - position.z : dz;

      if (Math.abs(faceX) + Math.abs(faceZ) > 0.001) {
        const desiredYaw = Math.atan2(faceX, faceZ);
        const yawDelta = Math.atan2(
          Math.sin(desiredYaw - enemy.rotation.y),
          Math.cos(desiredYaw - enemy.rotation.y)
        );
        enemy.rotation.y += yawDelta * (1 - Math.exp(-7 * dt));
      }
    } else {
      const scanYaw = data.scanBaseYaw +
        Math.sin(time * 0.85 + data.phase) * 0.62;
      const yawDelta = Math.atan2(
        Math.sin(scanYaw - enemy.rotation.y),
        Math.cos(scanYaw - enemy.rotation.y)
      );
      enemy.rotation.y += yawDelta * (1 - Math.exp(-2.8 * dt));
    }

    if (this.model && this.mixer) {
      if (this._hitTimer <= 0) {
        this.playLocomotion();
      }
    }

    // Hit shake.
    if (data.hitShakeTime > 0) {
      data.hitShakeTime = Math.max(0, data.hitShakeTime - dt);

      const strength = data.hitShake * (data.hitShakeTime / 0.18);

      if (this.picture) {
        this.picture.position.x = Math.sin(time * 65) * strength;
      }
    } else if (this.picture) {
      this.picture.position.x = 0;
    }

    // Portrait damage flash. GLB materials are not recolored every frame.
    if (data.hitFlash > 0) {
      data.hitFlash = Math.max(0, data.hitFlash - dt);

      if (this.picture) {
        const flash = Math.min(1, data.hitFlash * 2);
        this.picture.material.color.setRGB(1, 1 - flash, 1 - flash);
      }
    } else if (this.picture) {
      this.picture.material.color.setHex(0xffffff);
    }

    if (this._hitTimer > 0) {
      this._hitTimer = Math.max(0, this._hitTimer - dt);
    }

    return distance;
  }

  // ==========================================
  // HIT REACTION
  // ==========================================

  hitReaction(power = 1) {
    if (!this.active) return;

    const data = this.group.userData;

    data.hitFlash = 0.35;
    data.hitShake = Math.min(0.16, 0.08 * power);
    data.hitShakeTime = 0.18;

    // A damaged enemy alerts the squad to its current area.
    this.squad.forceAlert = true;
    this.squad.forceAlertX = this.group.position.x;
    this.squad.forceAlertZ = this.group.position.z;

    this._hitTimer = 0.35;

    if (this.mixer && this.findAnimation("hit")) {
      this.playAnimation("hit", 0.08, false);
    }
  }

  // ==========================================
  // ATTACK
  // ==========================================

  attack() {
    if (!this.active || this.disposed || !this.mixer) return false;

    if (this._attackCooldown > 0 || this._hitTimer > 0) {
      return false;
    }

    if (!this.findAnimation("attack")) {
      return false;
    }

    this._attackCooldown = 0.9;

    return this.playAnimation("attack", 0.08, false);
  }
  die() {
    if (!this.active) return;

    this.active = false;
    this.deathFinished = false;
    this._deathTimer = 0;

    // If the model has loaded, start Death immediately.
    // Otherwise loadModel() will start it when the GLB finishes loading.
    if (this.mixer) {
      const played = this.playAnimation("death", 0.12, false);

      if (!played) {
        this.deathFinished = true;
      }
    }
  }

  // ==========================================
  // DISPOSE
  // ==========================================
  dispose() {
    if (this.disposed) return;

    this.disposed = true;
    this.modelLoadToken++;

    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }

    this.actions = {};
    this.currentAction = null;

    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }

    if (this.picture?.material) {
      this.picture.material.dispose();
    }

    this.picture = null;

    this.scene.remove(this.group);
    this._nearbyBounds.length = 0;

    if (this.squad?.members) {
      const memberIndex = this.squad.members.indexOf(this);
      if (memberIndex >= 0) {
        this.squad.members.splice(memberIndex, 1);
      }
    }
  }
                   }
        
