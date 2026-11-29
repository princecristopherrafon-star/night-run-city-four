
const rand = (min, max) =>
  min + Math.random() * (max - min);

const SPAWN_POINTS = [
  { x: -48, z: -48 },
  { x: 48, z: -48 },
  { x: -48, z: 48 },
  { x: 48, z: 48 }
];

const AVOID_ANGLES = [
  0,
  -0.5,
  0.5,
  -1,
  1,
  -1.5,
  1.5,
  -2,
  2
];

// Static arena geometry collision cache.
const boundsCache = new WeakMap();

function getBounds(object, isBuilding = false) {
  if (!object || object.visible === false) {
    return null;
  }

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

    width = params.width;
    depth = params.depth;
    height = params.height;

    width *= object.scale?.x || 1;
    depth *= object.scale?.z || 1;
    height *= object.scale?.y || 1;
  }

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(depth) ||
    width <= 0 ||
    depth <= 0
  ) {
    return null;
  }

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
  constructor(
    THREE,
    scene,
    textureLoader,
    seed,
    portraitPaths
  ) {
    this.THREE = THREE;
    this.scene = scene;
    this.seed = seed;

    this.textureLoader = textureLoader;
    this.portraitPaths = portraitPaths || [];

    this.health = 100;
    this.active = true;
    this.deadUntil = 0;
    this.disposed = false;

    this._nearbyBounds = [];
    this._distance = Infinity;

    this.group = new THREE.Group();

    this.group.userData = {
      seed,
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
  }

  // ==========================================
  // ENEMY PORTRAIT
  // ==========================================

  createPicture() {
    const THREE = this.THREE;

    if (!this.portraitPaths.length) {
      console.error(
        "CS FIRE: No enemy portrait paths supplied."
      );

      return;
    }

    const path = this.portraitPaths[
      Math.abs(this.seed) %
      this.portraitPaths.length
    ];

    if (!path) {
      console.error(
        "CS FIRE: Missing enemy portrait path:",
        this.seed
      );

      return;
    }

    const texture = this.textureLoader.load(
      path,

      loadedTexture => {
        if (this.disposed) {
          loadedTexture.dispose();
          return;
        }

        const image = loadedTexture.image;

        if (
          image?.width &&
          image?.height &&
          this.picture
        ) {
          const aspect =
            image.width / image.height;

          const height = 3.2;

          const width = Math.max(
            1.2,
            Math.min(3.2, height * aspect)
          );

          this.picture.scale.set(
            width,
            height,
            1
          );
        }
      },

      undefined,

      error => {
        console.error(
          "CS FIRE: Enemy image failed to load:",
          path,
          error
        );
      }
    );

    texture.colorSpace = THREE.SRGBColorSpace;

    this.texture = texture;

    const material = new THREE.SpriteMaterial({
      map: texture,
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.03,
      depthWrite: false
    });

    this.picture = new THREE.Sprite(material);

    this.picture.center.set(0.5, 0);

    this.picture.scale.set(
      2.4,
      3.2,
      1
    );

    this.picture.position.set(0, 0, 0);

    this.picture.renderOrder = 2;

    this.group.add(this.picture);
  }

  // ==========================================
  // RESET ENEMY
  // ==========================================

  reset(index = 0) {
    this.health = 100;
    this.active = true;
    this.deadUntil = 0;

    this.group.visible = true;

    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);

    const spawn = SPAWN_POINTS[
      Math.abs(index) % SPAWN_POINTS.length
    ];

    const x = spawn.x + rand(-3, 3);
    const z = spawn.z + rand(-3, 3);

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

    data.searchDirection =
      index % 2 === 0 ? 1 : -1;

    data.hitFlash = 0;
    data.hitShake = 0;
    data.hitShakeTime = 0;

    if (this.picture) {
      this.picture.position.set(0, 0, 0);

      this.picture.material.color.setHex(
        0xffffff
      );
    }
  }

  // ==========================================
  // ROAM TARGET
  // ==========================================

  chooseRoamTarget(time) {
    const data = this.group.userData;

    data.targetX =
      data.roamCenterX + rand(-13, 13);

    data.targetZ =
      data.roamCenterZ + rand(-13, 13);

    data.nextDecision = time + rand(3, 7);

    if (Math.random() < 0.3) {
      data.pauseUntil = time + rand(0.8, 2.2);
    }
  }

  // ==========================================
  // OBSTACLE AVOIDANCE
  // ==========================================

  getSafeDirection(
    directionX,
    directionZ,
    obstacles
  ) {
    if (!obstacles.length) {
      return {
        x: directionX,
        z: directionZ
      };
    }

    const position = this.group.position;

    let bestScore = -Infinity;

    let bestX = directionX;
    let bestZ = directionZ;

    for (const angle of AVOID_ANGLES) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const candidateX =
        directionX * cos -
        directionZ * sin;

      const candidateZ =
        directionX * sin +
        directionZ * cos;

      let score =
        candidateX * directionX +
        candidateZ * directionZ;

      for (const distance of [1, 2.5, 4]) {
        const checkX =
          position.x + candidateX * distance;

        const checkZ =
          position.z + candidateZ * distance;

        for (const obstacle of obstacles) {
          const closestX = Math.max(
            obstacle.x - obstacle.halfW,
            Math.min(
              checkX,
              obstacle.x + obstacle.halfW
            )
          );

          const closestZ = Math.max(
            obstacle.z - obstacle.halfD,
            Math.min(
              checkZ,
              obstacle.z + obstacle.halfD
            )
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

    return {
      x: bestX,
      z: bestZ
    };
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
    if (
      !this.active ||
      !this.group.visible
    ) {
      return Infinity;
    }

    dt = Math.min(
      Math.max(Number(dt) || 0, 0),
      0.05
    );

    const enemy = this.group;
    const data = enemy.userData;
    const position = enemy.position;

    const dx = player.x - position.x;
    const dz = player.z - position.z;

    const distanceSquared =
      dx * dx + dz * dz;

    const distance = Math.sqrt(distanceSquared);

    this._distance = distance;

    let targetX;
    let targetZ;
    let speed;

    // ==========================================
    // CHASE PLAYER
    // ==========================================

    if (distanceSquared < 38 * 38) {
      data.mode = "chase";

      data.lastKnownX = player.x;
      data.lastKnownZ = player.z;

      const prediction = Math.min(
        0.45,
        distance / 20
      );

      targetX =
        player.x +
        (player.velocity?.x || 0) * prediction;

      targetZ =
        player.z +
        (player.velocity?.z || 0) * prediction;

      speed =
        (Number(enemySpeed) || 3) * data.speed;

    } else {
      // ==========================================
      // ROAM AROUND SPAWN AREA
      // ==========================================

      data.mode = "roam";

      if (time >= data.nextDecision) {
        this.chooseRoamTarget(time);
      }

      targetX = data.targetX;
      targetZ = data.targetZ;

      speed =
        time < data.pauseUntil
          ? 0
          : 1.5 * data.speed;

      const roamDX = targetX - position.x;
      const roamDZ = targetZ - position.z;

      if (
        roamDX * roamDX +
        roamDZ * roamDZ < 1.44
      ) {
        this.chooseRoamTarget(time);

        targetX = data.targetX;
        targetZ = data.targetZ;
      }
    }

    // ==========================================
    // MOVEMENT AND COLLISION AVOIDANCE
    // ==========================================

    const moveX = targetX - position.x;
    const moveZ = targetZ - position.z;

    const targetDistance = Math.hypot(
      moveX,
      moveZ
    );

    if (
      targetDistance > 0.05 &&
      speed > 0
    ) {
      let directionX =
        moveX / targetDistance;

      let directionZ =
        moveZ / targetDistance;

      const nearby = this._nearbyBounds;

      nearby.length = 0;

      // Nearby obstacles.
      for (const object of obstacles) {
        const bounds = getBounds(
          object,
          false
        );

        if (!bounds) continue;

        const ox = bounds.x - position.x;
        const oz = bounds.z - position.z;

        if (
          ox * ox + oz * oz <
          12 * 12
        ) {
          nearby.push(bounds);
        }
      }

      // Nearby buildings.
      for (const object of buildings) {
        const bounds = getBounds(
          object,
          true
        );

        if (!bounds) continue;

        const ox = bounds.x - position.x;
        const oz = bounds.z - position.z;

        if (
          ox * ox + oz * oz <
          12 * 12
        ) {
          nearby.push(bounds);
        }
      }

      const safe = this.getSafeDirection(
        directionX,
        directionZ,
        nearby
      );

      directionX = safe.x;
      directionZ = safe.z;

      const step = Math.min(
        speed * dt,
        targetDistance
      );

      position.x += directionX * step;
      position.z += directionZ * step;
    }

    // ==========================================
    // ARENA BOUNDARIES
    // ==========================================

    position.x = this.THREE.MathUtils.clamp(
      position.x,
      -72,
      72
    );

    position.z = this.THREE.MathUtils.clamp(
      position.z,
      -72,
      72
    );

    position.y = 0;

    // ==========================================
    // HIT SHAKE
    // ==========================================

    if (data.hitShakeTime > 0) {
      data.hitShakeTime = Math.max(
        0,
        data.hitShakeTime - dt
      );

      const strength =
        data.hitShake *
        (data.hitShakeTime / 0.18);

      if (this.picture) {
        this.picture.position.x =
          Math.sin(time * 65) * strength;
      }

    } else if (this.picture) {
      this.picture.position.x = 0;
    }

    // ==========================================
    // DAMAGE FLASH
    // ==========================================

    if (data.hitFlash > 0) {
      data.hitFlash = Math.max(
        0,
        data.hitFlash - dt
      );

      if (this.picture) {
        const flash = Math.min(
          1,
          data.hitFlash * 2
        );

        this.picture.material.color.setRGB(
          1,
          1 - flash,
          1 - flash
        );
      }

    } else if (this.picture) {
      this.picture.material.color.setHex(
        0xffffff
      );
    }

    return distance;
  }

  // ==========================================
  // HIT REACTION
  // ==========================================

  hitReaction(power = 1) {
    const data = this.group.userData;

    data.hitFlash = 0.35;

    data.hitShake = Math.min(
      0.16,
      0.08 * power
    );

    data.hitShakeTime = 0.18;
  }

  // ==========================================
  // DISPOSE
  // ==========================================

  dispose() {
    if (this.disposed) return;

    this.disposed = true;

    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }

    if (this.picture?.material) {
      this.picture.material.dispose();
    }

    this.scene.remove(this.group);

    this._nearbyBounds.length = 0;
  }
      }
      
