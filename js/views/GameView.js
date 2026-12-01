import Enemy from "../models/Enemy.js";
import PlayerAvatar from "../models/PlayerAvatar.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

function rand(min, max) {
  return min + Math.random() * (max - min);
}

export default class GameView {
  constructor(THREE) {
    this.THREE = THREE;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.clock = null;
    this.textureLoader = null;

    this.enemies = [];
    this.obstacles = [];
    this.buildings = [];
    this.lamps = [];
    this.pickups = [];
    this.landmarks = [];
    this.floorZones = [];

    this.boxGeometries = new Map();
    this.baseSceneChildren = new Set();
    this.firstPersonWeapon = null;
    this.playerAvatar = null;
    this.playerCharacterIndex = 0;
    this.resizeHandler = null;
    this.animatedObjects = [];
    this.transientEffects = [];
    this.worldTime = 0;
    this.frameDelta = 1 / 60;
    this.cameraInitialized = false;
    this.cameraLookTarget = null;
    this.mapUrl = "./assets/fps_map_optimized.glb";
    this.mapRoot = null;
    this.mapCollisionRecords = [];
    this.mapFloorCache = new Map();
    this.mapFloorCacheLimit = 384;
    this.groundRaycaster = null;
    this.groundRayOrigin = null;
    this.groundRayDirection = null;
    this.groundNormalMatrix = null;
    this.mapScale = 0.62;

    this.portraitPaths = [
      "./assets/63.jpg",
      "./assets/boseng.jpg",
      "./assets/Michael.jpg",
      "./assets/speed.jpg"
    ];

    this.config = {
      height: 900,
      walkSpeed: 10,
      sprintSpeed: 19,
      acceleration: 22,
      friction: 11,
      enemySpeed: 6.5,
      enemyMinDistance: 2
    };
  }

  async init() {
    const THREE = this.THREE;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101b2b);
    this.scene.fog = new THREE.Fog(0x101b2b, 50, 145);

    this.camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      190
    );
    this.camera.position.set(0, 2.8, 4.2);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
      stencil: false,
      depth: true
    });

    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 1)
    );
    this.renderer.setSize(
      window.innerWidth,
      window.innerHeight
    );
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    const container =
      document.getElementById("game") || document.body;

    container.appendChild(this.renderer.domElement);

    Object.assign(this.renderer.domElement.style, {
      display: "block",
      width: "100%",
      height: "100%",
      touchAction: "none"
    });

    this.clock = new THREE.Clock();
    this.textureLoader = new THREE.TextureLoader();

    this.scene.add(
      new THREE.HemisphereLight(
        0xdce5e9,
        0x343a3e,
        1.9
      )
    );

    const sunlight = new THREE.DirectionalLight(
      0xffe8c7,
      2.0
    );
    sunlight.position.set(-38, 68, 32);
    sunlight.castShadow = false;
    this.scene.add(sunlight);

    this.cameraLookTarget = new THREE.Vector3();
    this.groundRaycaster = new THREE.Raycaster();
    this.groundRayOrigin = new THREE.Vector3();
    this.groundRayDirection = new THREE.Vector3(0, -1, 0);
    this.groundNormalMatrix = new THREE.Matrix3();

    await this.loadCityMap();

    this.baseSceneChildren = new Set(this.scene.children);

    this.createCity();
    this.createEnemies();
    this.createObstacles();

    this.resizeHandler = () => this.resizeRenderer();
    window.addEventListener("resize", this.resizeHandler);

    return this;
  }

  async loadCityMap() {
    if (this.mapRoot) return this.mapRoot;

    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(this.mapUrl);

    if (!gltf || !gltf.scene) {
      throw new Error(
        "CS FIRE: FPS map GLB did not contain a scene."
      );
    }

    const root = gltf.scene;
    root.name = "CS_FIRE_FPS_MAP";
    root.position.set(0, 0, 0);
    root.scale.setScalar(this.mapScale);
    root.updateMatrixWorld(true);

    const maxAnisotropy =
      this.renderer && this.renderer.capabilities
        ? Math.min(
            2,
            this.renderer.capabilities.getMaxAnisotropy()
          )
        : 1;

    root.traverse(object => {
      if (!object.isMesh) return;

      object.castShadow = false;
      object.receiveShadow = false;
      object.frustumCulled = true;

      const materials = Array.isArray(object.material)
        ? object.material
        : object.material
          ? [object.material]
          : [];

      for (const material of materials) {
        if (material.map) {
          material.map.anisotropy = maxAnisotropy;
          material.map.needsUpdate = true;
        }
      }
    });

    this.mapRoot = root;
    this.mapFloorCache.clear();
    this.scene.add(root);

    this.mapCollisionRecords =
      this.buildMapCollisionRecords(root);

    console.info("CS FIRE: FPS map loaded", {
      file: this.mapUrl,
      scale: this.mapScale,
      meshes: this.countMapMeshes(root),
      collisionRegions: this.mapCollisionRecords.length
    });

    return root;
  }

  countMapMeshes(root) {
    let count = 0;

    root.traverse(object => {
      if (object.isMesh) count++;
    });

    return count;
  }

  buildMapCollisionRecords(root) {
    const THREE = this.THREE;
    const cellSize = 0.4;
    const bandHeight = 0.6;
    const wallNormalLimit = 0.45;
    const bands = new Map();

    const addCell = (bandIndex, x, z) => {
      const cellX = Math.floor(x / cellSize);
      const cellZ = Math.floor(z / cellSize);

      let rows = bands.get(bandIndex);

      if (!rows) {
        rows = new Map();
        bands.set(bandIndex, rows);
      }

      let cells = rows.get(cellZ);

      if (!cells) {
        cells = new Set();
        rows.set(cellZ, cells);
      }

      cells.add(cellX);
    };

    const sampleSegment = (bandIndex, a, b) => {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);

      if (length < 0.025 || length > 30) return;

      const steps = Math.max(
        1,
        Math.ceil(length / (cellSize * 0.4))
      );

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;

        addCell(
          bandIndex,
          a.x + dx * t,
          a.z + dz * t
        );
      }
    };

    root.updateMatrixWorld(true);

    root.traverse(mesh => {
      if (
        !mesh.isMesh ||
        !mesh.geometry ||
        !mesh.geometry.attributes.position
      ) {
        return;
      }

      const geometry = mesh.geometry;
      const position = geometry.attributes.position;
      const index = geometry.index;
      const matrix = mesh.matrixWorld.elements;

      const triangleCount = index
        ? Math.floor(index.count / 3)
        : Math.floor(position.count / 3);

      const vertex = vertexIndex => {
        const x = position.getX(vertexIndex);
        const y = position.getY(vertexIndex);
        const z = position.getZ(vertexIndex);

        return new THREE.Vector3(
          matrix[0] * x +
            matrix[4] * y +
            matrix[8] * z +
            matrix[12],
          matrix[1] * x +
            matrix[5] * y +
            matrix[9] * z +
            matrix[13],
          matrix[2] * x +
            matrix[6] * y +
            matrix[10] * z +
            matrix[14]
        );
      };

      for (
        let triangle = 0;
        triangle < triangleCount;
        triangle++
      ) {
        const offset = triangle * 3;

        const ia = index
          ? index.getX(offset)
          : offset;

        const ib = index
          ? index.getX(offset + 1)
          : offset + 1;

        const ic = index
          ? index.getX(offset + 2)
          : offset + 2;

        const a = vertex(ia);
        const b = vertex(ib);
        const c = vertex(ic);

        const ab = new THREE.Vector3().subVectors(b, a);
        const ac = new THREE.Vector3().subVectors(c, a);
        const normal = new THREE.Vector3().crossVectors(ab, ac);

        const normalLength = normal.length();

        if (normalLength < 0.000001) continue;

        if (
          Math.abs(normal.y) / normalLength >
          wallNormalLimit
        ) {
          continue;
        }

        const minY = Math.min(a.y, b.y, c.y);
        const maxY = Math.max(a.y, b.y, c.y);

        if (maxY - minY < 0.025) continue;

        const firstBand = Math.max(
          0,
          Math.floor(minY / bandHeight)
        );

        const lastBand = Math.floor(maxY / bandHeight);

        for (
          let bandIndex = firstBand;
          bandIndex <= lastBand;
          bandIndex++
        ) {
          const sliceY =
            (bandIndex + 0.5) * bandHeight;

          const intersections = [];

          const intersectEdge = (p1, p2) => {
            const low = Math.min(p1.y, p2.y);
            const high = Math.max(p1.y, p2.y);

            if (
              sliceY < low ||
              sliceY > high ||
              Math.abs(p2.y - p1.y) < 0.000001
            ) {
              return;
            }

            const t =
              (sliceY - p1.y) / (p2.y - p1.y);

            if (t < 0 || t > 1) return;

            intersections.push({
              x: p1.x + (p2.x - p1.x) * t,
              z: p1.z + (p2.z - p1.z) * t
            });
          };

          intersectEdge(a, b);
          intersectEdge(b, c);
          intersectEdge(c, a);

          if (intersections.length < 2) continue;

          let first = intersections[0];
          let second = intersections[1];
          let longest = 0;

          for (
            let i = 0;
            i < intersections.length;
            i++
          ) {
            for (
              let j = i + 1;
              j < intersections.length;
              j++
            ) {
              const dx =
                intersections[j].x - intersections[i].x;

              const dz =
                intersections[j].z - intersections[i].z;

              const distance = dx * dx + dz * dz;

              if (distance > longest) {
                longest = distance;
                first = intersections[i];
                second = intersections[j];
              }
            }
          }

          sampleSegment(bandIndex, first, second);
        }
      }
    });
        const records = [];

    for (const [bandIndex, rows] of bands) {
      const runsByRow = new Map();

      for (const [rowZ, cells] of rows) {
        const sorted = [...cells].sort((a, b) => a - b);
        const runs = [];

        for (const cellX of sorted) {
          const last = runs[runs.length - 1];

          if (last && cellX <= last.end + 1) {
            last.end = cellX;
          } else {
            runs.push({
              start: cellX,
              end: cellX
            });
          }
        }

        runsByRow.set(rowZ, runs);
      }

      const active = new Map();
      const completed = [];

      const sortedRows = [...runsByRow.keys()]
        .sort((a, b) => a - b);

      for (const rowZ of sortedRows) {
        const next = new Map();

        for (const run of runsByRow.get(rowZ)) {
          const key = `${run.start}:${run.end}`;
          const previous = active.get(key);

          if (previous && previous.endZ === rowZ - 1) {
            previous.endZ = rowZ;
            next.set(key, previous);
          } else {
            next.set(key, {
              startX: run.start,
              endX: run.end,
              startZ: rowZ,
              endZ: rowZ
            });
          }
        }

        for (const [key, rectangle] of active) {
          if (!next.has(key)) {
            completed.push(rectangle);
          }
        }

        active.clear();

        for (const [key, rectangle] of next) {
          active.set(key, rectangle);
        }
      }

      for (const rectangle of active.values()) {
        completed.push(rectangle);
      }

      const bottom = bandIndex * bandHeight;
      const top = bottom + bandHeight;

      for (const rectangle of completed) {
        const widthCells =
          rectangle.endX - rectangle.startX + 1;

        const depthCells =
          rectangle.endZ - rectangle.startZ + 1;

        records.push({
          x: (
            rectangle.startX +
            widthCells / 2
          ) * cellSize,

          z: (
            rectangle.startZ +
            depthCells / 2
          ) * cellSize,

          width: widthCells * cellSize,
          depth: depthCells * cellSize,
          bottom,
          top,
          height: bandHeight
        });
      }
    }

    return records;
  }

  resizeRenderer() {
    if (!this.camera || !this.renderer) return;

    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
  }

  render() {
    if (!this.renderer || !this.scene || !this.camera) {
      return;
    }

    const dt = this.clock
      ? Math.min(Math.max(this.clock.getDelta(), 0), 0.05)
      : 1 / 60;

    this.frameDelta = dt;
    this.updateWorldEffects(dt);
    this.renderer.render(this.scene, this.camera);
  }

  updateWorldEffects(dt) {
    this.worldTime += dt;

    for (const item of this.animatedObjects) {
      if (!item.mesh) continue;

      const pulse =
        1 +
        Math.sin(
          this.worldTime * item.pulseSpeed + item.phase
        ) * item.pulseAmount;

      item.mesh.rotation.y += dt * item.rotationSpeed;
      item.mesh.scale.setScalar(pulse);

      item.mesh.position.y =
        item.baseY +
        Math.sin(
          this.worldTime * item.floatSpeed + item.phase
        ) * item.floatAmount;
    }

    for (const lamp of this.lamps) {
      if (!lamp || !lamp.userData.baseIntensity) continue;

      lamp.intensity =
        lamp.userData.baseIntensity *
        (
          0.94 +
          Math.sin(
            this.worldTime * 1.8 + lamp.userData.phase
          ) * 0.06
        );
    }

    for (
      let i = this.transientEffects.length - 1;
      i >= 0;
      i--
    ) {
      const effect = this.transientEffects[i];
      effect.life -= dt;

      const progress = Math.max(
        0,
        Math.min(
          1,
          1 - effect.life / effect.duration
        )
      );

      if (effect.material) {
        effect.material.opacity = 1 - progress;
      }

      if (effect.object && effect.type === "flash") {
        const scale = 1 + progress * 2.5;
        effect.object.scale.setScalar(scale);
      }

      if (effect.life <= 0) {
        this.scene.remove(effect.object);

        effect.geometry?.dispose();
        effect.material?.dispose();

        this.transientEffects.splice(i, 1);
      }
    }
  }

  addTransientEffect(
    object,
    geometry,
    material,
    duration,
    type = "line"
  ) {
    this.scene.add(object);

    this.transientEffects.push({
      object,
      geometry,
      material,
      duration,
      life: duration,
      type
    });

    return object;
  }

  showWeaponShot(
    origin,
    direction,
    range = 60,
    impactPoint = null,
    color = 0x58eaff
  ) {
    if (!this.scene || !origin || !direction) return;

    const THREE = this.THREE;
    const start = origin.clone();

    const end = impactPoint
      ? impactPoint.clone()
      : start.clone().add(
          direction
            .clone()
            .normalize()
            .multiplyScalar(range)
        );

    const lineGeometry =
      new THREE.BufferGeometry().setFromPoints([
        start,
        end
      ]);

    const lineMaterial = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false
    });

    const tracer = new THREE.Line(
      lineGeometry,
      lineMaterial
    );

    tracer.renderOrder = 15;

    this.addTransientEffect(
      tracer,
      lineGeometry,
      lineMaterial,
      0.085,
      "line"
    );

    const flashGeometry =
      new THREE.SphereGeometry(0.075, 6, 5);

    const flashMaterial = new THREE.MeshBasicMaterial({
      color: 0xffdf9a,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      toneMapped: false
    });

    const flash = new THREE.Mesh(
      flashGeometry,
      flashMaterial
    );

    flash.position.copy(start);
    flash.renderOrder = 16;

    this.addTransientEffect(
      flash,
      flashGeometry,
      flashMaterial,
      0.055,
      "flash"
    );

    if (impactPoint) {
      const impactGeometry =
        new THREE.SphereGeometry(0.11, 6, 5);

      const impactMaterial = new THREE.MeshBasicMaterial({
        color: 0xffc76b,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        toneMapped: false
      });

      const impact = new THREE.Mesh(
        impactGeometry,
        impactMaterial
      );

      impact.position.copy(impactPoint);
      impact.renderOrder = 17;

      this.addTransientEffect(
        impact,
        impactGeometry,
        impactMaterial,
        0.16,
        "flash"
      );
    }
  }

  clearTransientEffects() {
    for (const effect of this.transientEffects) {
      this.scene?.remove(effect.object);
      effect.geometry?.dispose();
      effect.material?.dispose();
    }

    this.transientEffects = [];
  }

  getGroundHeight(x, z, currentHeight = 0) {
    let bestHeight = 0;
    let bestDifference = Infinity;

    for (const floor of this.floorZones) {
      if (
        x < floor.minX ||
        x > floor.maxX ||
        z < floor.minZ ||
        z > floor.maxZ
      ) {
        continue;
      }

      let height = floor.height || 0;

      if (floor.ramp) {
        const range = floor.startZ - floor.endZ;

        const progress =
          range === 0
            ? 0
            : (floor.startZ - z) / range;

        const clamped = Math.max(
          0,
          Math.min(1, progress)
        );

        height =
          floor.startHeight +
          (floor.endHeight - floor.startHeight) *
            clamped;
      }

      if (height > currentHeight + 0.65) continue;

      const difference = Math.abs(currentHeight - height);

      if (
        height > bestHeight ||
        (
          height === bestHeight &&
          difference < bestDifference
        )
      ) {
        bestHeight = height;
        bestDifference = difference;
      }
    }

    if (!this.mapRoot || !this.groundRaycaster) {
      return bestHeight;
    }

    const cellSize = 0.4;
    const cellX = Math.round(x / cellSize);
    const cellZ = Math.round(z / cellSize);
    const levelBand = Math.round(currentHeight * 2);

    const cacheKey =
      cellX + ":" + cellZ + ":" + levelBand;

    let mapHeight = this.mapFloorCache.get(cacheKey);

    if (mapHeight === undefined) {
      this.groundRayOrigin.set(
        cellX * cellSize,
        currentHeight + 2.5,
        cellZ * cellSize
      );

      this.groundRaycaster.set(
        this.groundRayOrigin,
        this.groundRayDirection
      );

      this.groundRaycaster.near = 0;
      this.groundRaycaster.far = 7.5;

      const hits =
        this.groundRaycaster.intersectObject(
          this.mapRoot,
          true
        );

      mapHeight = null;

      for (const hit of hits) {
        if (!hit.face || !hit.object) continue;

        this.groundNormalMatrix.getNormalMatrix(
          hit.object.matrixWorld
        );

        const normal = hit.face.normal
          .clone()
          .applyMatrix3(this.groundNormalMatrix)
          .normalize();

        if (normal.y < 0.55) continue;

        const height = hit.point.y;

        if (
          height > currentHeight + 0.65 ||
          height < currentHeight - 4.5
        ) {
          continue;
        }

        if (mapHeight === null || height > mapHeight) {
          mapHeight = height;
        }
      }

      this.mapFloorCache.set(cacheKey, mapHeight);

      if (
        this.mapFloorCache.size >
        this.mapFloorCacheLimit
      ) {
        const oldestKey =
          this.mapFloorCache.keys().next().value;

        this.mapFloorCache.delete(oldestKey);
      }
    }

    if (
      Number.isFinite(mapHeight) &&
      mapHeight > bestHeight
    ) {
      bestHeight = mapHeight;
    }

    return bestHeight;
      }
    mat(color, roughness = 0.82, metalness = 0.12) {
    return new this.THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness
    });
  }

  basic(color, opacity = 1) {
    return new this.THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1
    });
  }

  addBox(
    parent,
    x,
    y,
    z,
    width,
    height,
    depth,
    material,
    solid = true
  ) {
    const THREE = this.THREE;
    const key = `${width}|${height}|${depth}`;

    let geometry = this.boxGeometries.get(key);

    if (!geometry) {
      geometry = new THREE.BoxGeometry(
        width,
        height,
        depth
      );

      this.boxGeometries.set(key, geometry);
    }

    const mesh = new THREE.Mesh(geometry, material);

    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    parent.add(mesh);

    if (solid) {
      const parentPosition = parent.position || {
        x: 0,
        y: 0,
        z: 0
      };

      const collider = {
        position: new THREE.Vector3(
          x + parentPosition.x,
          y + parentPosition.y,
          z + parentPosition.z
        ),
        geometry,
        scale: new THREE.Vector3(1, 1, 1),
        userData: {
          width,
          height,
          depth,
          bottom:
            y + parentPosition.y - height / 2,
          top:
            y + parentPosition.y + height / 2,
          solid: true
        }
      };

      mesh.userData.collider = collider;
      this.obstacles.push(collider);
    }

    return mesh;
  }

  addTrim(
    parent,
    x,
    y,
    z,
    width,
    height,
    depth,
    color = 0xffa52b
  ) {
    return this.addBox(
      parent,
      x,
      y,
      z,
      width,
      height,
      depth,
      this.mat(color, 0.45, 0.35),
      false
    );
  }

  createEnemies() {
    this.enemies = [];

    for (let i = 0; i < 4; i++) {
      this.enemies.push(
        new Enemy(
          this.THREE,
          this.scene,
          this.textureLoader,
          i,
          this.portraitPaths
        )
      );
    }
  }

  addBuildingWall(
    x,
    y,
    z,
    width,
    height,
    depth,
    material
  ) {
    const wall = this.addBox(
      this.scene,
      x,
      y,
      z,
      width,
      height,
      depth,
      material,
      false
    );

    this.buildings.push({
      position: wall.position,
      userData: {
        width,
        height,
        depth,
        bottom: y - height / 2,
        top: y + height / 2,
        solid: true
      }
    });

    return wall;
  }

  createEnterableBuilding(
    name,
    x,
    z,
    accent = 0xe6a52c
  ) {
    const group = new this.THREE.Group();

    group.position.set(x, 0, z);
    this.scene.add(group);

    const concrete = this.mat(0x626b70);
    const darkConcrete = this.mat(0x343c41);
    const steel = this.mat(0x30383d, 0.48, 0.62);
    const floorMat = this.mat(0x777d7c);

    const width = 20;
    const depth = 18;
    const wallHeight = 4.2;
    const thickness = 0.65;
    const doorway = 7;
    const sideWidth = (width - doorway) / 2;

    // Ground floor.
    this.addBox(
      group,
      0, 0.15, 0,
      width, 0.3, depth,
      floorMat,
      false
    );

    // Rear wall.
    this.addBuildingWall(
      x,
      wallHeight / 2,
      z - depth / 2,
      width,
      wallHeight,
      thickness,
      concrete
    );

    // Side walls, split to leave side openings.
    for (const side of [-1, 1]) {
      for (const entranceSide of [-1, 1]) {
        this.addBuildingWall(
          x + side * (width / 2),
          wallHeight / 2,
          z + entranceSide * (depth / 4),
          thickness,
          wallHeight,
          depth / 2 - 2.4,
          concrete
        );
      }
    }

    // Front wall segments leave a wide entrance.
    for (const side of [-1, 1]) {
      this.addBuildingWall(
        x + side * (doorway / 2 + sideWidth / 2),
        wallHeight / 2,
        z + depth / 2,
        sideWidth,
        wallHeight,
        thickness,
        concrete
      );
    }

    // Upper floor slab.
    this.addBox(
      group,
      0, 4.2, 0,
      width, 0.5, depth,
      darkConcrete,
      false
    );

    this.addBox(
      group,
      0, 4.48, 0,
      width - 1, 0.08, depth - 1,
      floorMat,
      false
    );

    // Upper-floor side walls.
    for (const side of [-1, 1]) {
      this.addBuildingWall(
        x + side * (width / 2),
        6.25,
        z,
        thickness,
        3.2,
        depth,
        darkConcrete
      );
    }

    // Upper rear wall.
    this.addBuildingWall(
      x,
      6.25,
      z - depth / 2,
      width,
      3.2,
      thickness,
      darkConcrete
    );

    // Upper front wall sections also preserve an opening.
    for (const side of [-1, 1]) {
      this.addBuildingWall(
        x + side * 8,
        6.25,
        z + depth / 2,
        4,
        3.2,
        thickness,
        darkConcrete
      );
    }

    // Roof.
    this.addBox(
      group,
      0, 8.05, 0,
      width + 1, 0.5, depth + 1,
      steel,
      false
    );

    for (const side of [-1, 1]) {
      this.addTrim(
        group,
        0,
        8.34,
        side * (depth / 2),
        width,
        0.1,
        0.22,
        accent
      );

      this.addTrim(
        group,
        side * (width / 2),
        8.34,
        0,
        0.22,
        0.1,
        depth,
        accent
      );
    }

    // Structural columns.
    for (const columnX of [-8, 8]) {
      for (const columnZ of [-6, 6]) {
        this.addBox(
          group,
          columnX,
          4.2,
          columnZ,
          0.65, 8.4, 0.65,
          steel,
          true
        );
      }
    }

    // Interior cover.
    for (const side of [-1, 1]) {
      this.addBox(
        group,
        side * 6,
        5.2,
        1,
        2.8, 1.4, 1.8,
        steel,
        true
      );
    }

    // Upper entrance fascia.
    this.addBox(
      group,
      0,
      7.45,
      depth / 2 + 0.42,
      8, 0.85, 0.2,
      steel,
      false
    );

    this.addTrim(
      group,
      0,
      7.45,
      depth / 2 + 0.54,
      5.5, 0.08, 0.04,
      accent
    );

    // Ground and upper floor landing zones.
    this.floorZones.push({
      minX: x - width / 2 + 0.8,
      maxX: x + width / 2 - 0.8,
      minZ: z - depth / 2 + 0.8,
      maxZ: z + depth / 2 - 0.8,
      height: 0
    });

    this.floorZones.push({
      minX: x - width / 2 + 0.8,
      maxX: x + width / 2 - 0.8,
      minZ: z - depth / 2 + 0.8,
      maxZ: z + depth / 2 - 0.8,
      height: 4.45
    });

    this.landmarks.push({ name, x, z });

    return group;
    }
    createBuildingRamps() {
    const deck = this.mat(0x737c7e);
    const steel = this.mat(0x343d42, 0.45, 0.6);

    for (const buildingX of [-30, 30]) {
      const startZ = -8.5;
      const endZ = -19;
      const height = 4.45;
      const horizontalRun = Math.abs(startZ - endZ);
      const length = Math.hypot(horizontalRun, height);
      const centerZ = (startZ + endZ) / 2;
      const angle = Math.atan2(height, horizontalRun);
      const rampWidth = 5;
      const thickness = 0.42;

      const centerY =
        height / 2 -
        (thickness / 2) * Math.cos(angle);

      const ramp = this.addBox(
        this.scene,
        buildingX,
        centerY,
        centerZ,
        rampWidth,
        thickness,
        length,
        deck,
        false
      );

      ramp.rotation.x = angle;

      this.floorZones.push({
        minX: buildingX - rampWidth / 2 + 0.2,
        maxX: buildingX + rampWidth / 2 - 0.2,
        minZ: Math.min(startZ, endZ),
        maxZ: Math.max(startZ, endZ),
        startZ,
        endZ,
        startHeight: 0,
        endHeight: height,
        ramp: true
      });

      for (const side of [-1, 1]) {
        const railX =
          buildingX + side * (rampWidth / 2);

        const rail = this.addBox(
          this.scene,
          railX,
          centerY + 0.58,
          centerZ,
          0.24,
          1.16,
          length,
          steel,
          true
        );

        rail.rotation.x = angle;

        const collider = rail.userData.collider;

        if (collider) {
          const rotatedDepth =
            Math.abs(Math.cos(angle)) * length +
            Math.abs(Math.sin(angle)) * 1.16;

          const rotatedHeight =
            Math.abs(Math.cos(angle)) * 1.16 +
            Math.abs(Math.sin(angle)) * length;

          collider.userData.width = 0.24;
          collider.userData.depth = rotatedDepth;
          collider.userData.height = rotatedHeight;

          collider.userData.bottom =
            rail.position.y - rotatedHeight / 2;

          collider.userData.top =
            rail.position.y + rotatedHeight / 2;

          collider.scale.set(
            1,
            rotatedHeight / 1.16,
            rotatedDepth / length
          );
        }

        this.addTrim(
          this.scene,
          railX,
          centerY + 1.18,
          centerZ,
          0.12,
          0.08,
          length,
          0xe6a52c
        );
      }

      // Top landing platform.
      this.addBox(
        this.scene,
        buildingX,
        4.48,
        -19.8,
        6.2,
        0.18,
        2.4,
        steel,
        false
      );

      this.floorZones.push({
        minX: buildingX - 3.05,
        maxX: buildingX + 3.05,
        minZ: -21.05,
        maxZ: -18.55,
        height: 4.57
      });
    }
  }

  createArenaFloor() {
    const THREE = this.THREE;

    const groundMat = this.mat(0x555e61);
    const roadMat = this.mat(0x343b3e);
    const concrete = this.mat(0x707879);
    const steel = this.mat(0x343c40, 0.48, 0.62);
    const yellow = this.mat(0xe6a52c, 0.55, 0.3);
    const white = this.mat(0xd9dedb, 0.65, 0.15);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      groundMat
    );

    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.12;
    ground.receiveShadow = false;
    this.scene.add(ground);

    for (const z of [-42, 0, 42]) {
      this.addBox(
        this.scene,
        0, 0.015, z,
        144, 0.08, 12,
        roadMat,
        false
      );

      for (const side of [-1, 1]) {
        this.addBox(
          this.scene,
          side * 71,
          0.075,
          z,
          0.22, 0.08, 12,
          yellow,
          false
        );
      }

      for (let x = -62; x <= 62; x += 16) {
        this.addBox(
          this.scene,
          x, 0.075, z,
          5, 0.025, 0.18,
          white,
          false
        );
      }
    }

    this.addBox(
      this.scene,
      0, 0.02, 0,
      30, 0.06, 30,
      concrete,
      false
    );

    for (const side of [-1, 1]) {
      this.addBox(
        this.scene,
        side * 11,
        0.065,
        0,
        0.18, 0.025, 20,
        yellow,
        false
      );
    }

    this.addBox(
      this.scene,
      0, 0.065, -11,
      20, 0.025, 0.18,
      yellow,
      false
    );

    this.addBox(
      this.scene,
      0, 0.065, 11,
      20, 0.025, 0.18,
      yellow,
      false
    );

    for (const side of [-1, 1]) {
      this.addBox(
        this.scene,
        side * 35,
        0.015,
        0,
        10, 0.08, 58,
        roadMat,
        false
      );
    }

    for (const x of [-76, 76]) {
      this.addBox(
        this.scene,
        x, 2.4, 0,
        2, 4.8, 154,
        concrete,
        true
      );
    }

    for (const z of [-76, 76]) {
      this.addBox(
        this.scene,
        0, 2.4, z,
        154, 4.8, 2,
        concrete,
        true
      );
    }

    for (const side of [-1, 1]) {
      for (const x of [28, 54]) {
        this.addBox(
          this.scene,
          side * x,
          0.65,
          -69,
          5, 1.3, 1.5,
          steel,
          true
        );

        this.addBox(
          this.scene,
          side * x,
          0.65,
          69,
          5, 1.3, 1.5,
          steel,
          true
        );
      }
    }

    this.addBox(
      this.scene,
      0, 0.07, -14.5,
      28, 0.035, 0.2,
      yellow,
      false
    );

    this.addBox(
      this.scene,
      0, 0.07, 14.5,
      28, 0.035, 0.2,
      yellow,
      false
    );

    this.floorZones.push({
      minX: -75,
      maxX: 75,
      minZ: -75,
      maxZ: 75,
      height: 0
    });
  }
  
      createFloatingPlatforms() {
    const steel = this.mat(0x343d42, 0.42, 0.65);
    const deckMat = this.mat(0x737c7d);
    const undersideMat = this.mat(0x252d31);
    const yellow = this.mat(0xe7a52d, 0.5, 0.3);
    const supportMat = this.mat(0x4a5357);
    const darkMat = this.mat(0x20282c);

    const makePlatform = (
      x,
      y,
      z,
      width,
      depth
    ) => {
      this.addBox(
        this.scene,
        x, y, z,
        width, 0.65, depth,
        deckMat,
        false
      );

      this.addBox(
        this.scene,
        x, y - 0.43, z,
        width - 0.5,
        0.25,
        depth - 0.5,
        undersideMat,
        false
      );

      for (const side of [-1, 1]) {
        this.addBox(
          this.scene,
          x + side * (width / 2 - 0.22),
          y + 0.08,
          z,
          0.38, 0.9, depth,
          steel,
          true
        );

        this.addBox(
          this.scene,
          x + side * (width / 2 - 0.5),
          y + 0.56,
          z,
          0.12, 0.07, depth - 1,
          yellow,
          false
        );
      }

      this.floorZones.push({
        minX: x - width / 2 + 0.55,
        maxX: x + width / 2 - 0.55,
        minZ: z - depth / 2 + 0.55,
        maxZ: z + depth / 2 - 0.55,
        height: y + 0.325
      });

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          this.addBox(
            this.scene,
            x + sx * (width / 2 - 1),
            y / 2,
            z + sz * (depth / 2 - 1),
            0.9, y, 0.9,
            supportMat,
            true
          );
        }
      }

      for (const side of [-1, 1]) {
        this.addBox(
          this.scene,
          x + side * (width / 2 - 1),
          y * 0.48,
          z,
          0.22, 0.22, depth - 2,
          darkMat,
          true
        );
      }

      for (
        let offset = -width / 2 + 2;
        offset < width / 2 - 1;
        offset += 4
      ) {
        this.addBox(
          this.scene,
          x + offset,
          y + 0.34,
          z,
          0.045, 0.025, depth - 1.2,
          steel,
          false
        );
      }
    };

    makePlatform(-30, 5, -2, 22, 18);
    makePlatform(30, 5, -2, 22, 18);
    makePlatform(0, 8, 34, 26, 18);
    makePlatform(0, 6, -47, 30, 16);

    this.addBox(
      this.scene,
      0, 5.05, -2,
      38, 0.55, 7,
      steel,
      false
    );

    this.floorZones.push({
      minX: -18.5,
      maxX: 18.5,
      minZ: -5.2,
      maxZ: 1.2,
      height: 5.325
    });

    this.addBox(
      this.scene,
      0, 8.05, 23,
      8, 0.55, 12,
      steel,
      false
    );

    this.floorZones.push({
      minX: -3.7,
      maxX: 3.7,
      minZ: 17.5,
      maxZ: 28.5,
      height: 8.325
    });

    const makeRamp = (
      x,
      startZ,
      endZ,
      height,
      width
    ) => {
      const horizontalRun =
        Math.abs(startZ - endZ);

      const length = Math.hypot(
        horizontalRun,
        height
      );

      const centerZ = (startZ + endZ) / 2;
      const angle = Math.atan2(height, horizontalRun);
      const thickness = 0.42;

      const centerY =
        height / 2 -
        (thickness / 2) * Math.cos(angle);

      const ramp = this.addBox(
        this.scene,
        x,
        centerY,
        centerZ,
        width,
        thickness,
        length,
        deckMat,
        false
      );

      ramp.rotation.x = angle;

      this.floorZones.push({
        minX: x - width / 2 + 0.25,
        maxX: x + width / 2 - 0.25,
        minZ: Math.min(startZ, endZ),
        maxZ: Math.max(startZ, endZ),
        startZ,
        endZ,
        startHeight: 0,
        endHeight: height,
        ramp: true
      });

      for (const side of [-1, 1]) {
        const railX = x + side * (width / 2);

        const rail = this.addBox(
          this.scene,
          railX,
          centerY + 0.62,
          centerZ,
          0.24, 1.24, length,
          steel,
          true
        );

        rail.rotation.x = angle;

        const collider = rail.userData.collider;

        if (collider) {
          const rotatedDepth =
            Math.abs(Math.cos(angle)) * length +
            Math.abs(Math.sin(angle)) * 1.24;

          const rotatedHeight =
            Math.abs(Math.cos(angle)) * 1.24 +
            Math.abs(Math.sin(angle)) * length;

          collider.userData.width = 0.24;
          collider.userData.depth = rotatedDepth;
          collider.userData.height = rotatedHeight;

          collider.userData.bottom =
            rail.position.y - rotatedHeight / 2;

          collider.userData.top =
            rail.position.y + rotatedHeight / 2;

          collider.scale.set(
            1,
            rotatedHeight / 1.24,
            rotatedDepth / length
          );
        }

        this.addTrim(
          this.scene,
          railX,
          centerY + 1.27,
          centerZ,
          0.1, 0.08, length,
          0xe7a52d
        );
      }
    };

    makeRamp(-30, 10, -4.5, 5.325, 6);
    makeRamp(30, 10, -4.5, 5.325, 6);
    makeRamp(0, 49, 27, 8.325, 6);
    makeRamp(0, -25, -41, 6.325, 7);
  }

  createArenaCover() {
    const concrete = this.mat(0x5e686b);
    const steel = this.mat(0x303a3e, 0.42, 0.65);
    const yellow = this.mat(0xe4a32b);

    for (const side of [-1, 1]) {
      for (const z of [-28, 28]) {
        this.addBox(
          this.scene,
          side * 18,
          1.1,
          z,
          7, 2.2, 2.2,
          concrete,
          true
        );

        this.addTrim(
          this.scene,
          side * 18,
          2.25,
          z,
          7.1, 0.12, 2.3,
          0xe4a32b
        );
      }
    }

    for (const z of [-14, 14]) {
      this.addBox(
        this.scene,
        0,
        1.25,
        z,
        4,
        2.5,
        2,
        steel,
        true
      );

      this.addTrim(
        this.scene,
        0,
        2.55,
        z,
        4.1,
        0.1,
        2.1,
        0xe4a32b
      );
    }

    for (const side of [-1, 1]) {
      this.addBox(
        this.scene,
        side * 48,
        2.1,
        0,
        2.5,
        4.2,
        20,
        steel,
        true
      );

      this.addBox(
        this.scene,
        side * 48,
        4.25,
        0,
        2.7,
        0.15,
        20.2,
        yellow,
        false
      );
    }
  }

  createArenaLights() {
    const THREE = this.THREE;

    const poleMat = this.mat(
      0x30383c,
      0.4,
      0.7
    );

    const lampMat = new THREE.MeshBasicMaterial({
      color: 0xffd18a
    });

    for (const x of [-58, 58]) {
      for (const z of [-58, 0, 58]) {
        this.addBox(
          this.scene,
          x,
          7,
          z,
          0.55,
          14,
          0.55,
          poleMat,
          true
        );

        const lamp = new THREE.PointLight(
          0xffc77d,
          1.1,
          34,
          2
        );

        lamp.position.set(x, 13.7, z);
        lamp.userData.baseIntensity = 1.1;
        lamp.userData.phase = (x + z) * 0.013;

        this.scene.add(lamp);
        this.lamps.push(lamp);

        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.42, 8, 6),
          lampMat
        );

        bulb.position.copy(lamp.position);
        this.scene.add(bulb);
      }
    }
        }
    createCity() {
    if (!this.mapRoot) {
      throw new Error(
        "CS FIRE: FPS map must load before createCity()."
      );
    }

    if (this.mapRoot.parent !== this.scene) {
      this.scene.add(this.mapRoot);
    }

    // The GLB map is the only active map geometry.
    // The ground zone supports the map's base level.
    this.floorZones.push({
      minX: -67,
      maxX: 67,
      minZ: -66,
      maxZ: 66,
      height: 0
    });

    // Use the generated wall collision regions.
    // Each region has its own vertical collision band.
    for (const record of this.mapCollisionRecords) {
      this.buildings.push({
        position: new this.THREE.Vector3(
          record.x,
          0,
          record.z
        ),
        userData: {
          width: record.width,
          height: record.height,
          depth: record.depth,
          bottom: record.bottom,
          top: record.top,
          solid: true
        }
      });
    }

    this.landmarks.push({
      name: "FPS MAP",
      x: 0,
      z: 0
    });

    return this.mapRoot;
  }

  createObstacles() {
    // GLB collision regions are stored in buildings.
    // addBox() colliders are stored in obstacles.
    // This method remains for controller compatibility.
    return this.obstacles;
  }

  resetWorld() {
    for (const enemy of this.enemies) {
      enemy.dispose?.();
    }

    this.enemies = [];
    this.obstacles = [];
    this.buildings = [];
    this.lamps = [];
    this.pickups = [];
    this.landmarks = [];
    this.floorZones = [];
    this.animatedObjects = [];

    this.mapFloorCache.clear();
    this.cameraInitialized = false;

    this.clearTransientEffects();

    if (this.scene) {
      const children = [...this.scene.children];

      const sharedGeometries = new Set(
        this.boxGeometries.values()
      );

      const disposedMaterials = new Set();

      for (const child of children) {
        if (this.baseSceneChildren.has(child)) {
          continue;
        }

        this.scene.remove(child);

        child.traverse?.(object => {
          if (
            object.geometry &&
            !sharedGeometries.has(object.geometry)
          ) {
            object.geometry.dispose();
          }

          if (object.material) {
            const materials = Array.isArray(object.material)
              ? object.material
              : [object.material];

            for (const material of materials) {
              if (
                material &&
                !disposedMaterials.has(material)
              ) {
                material.dispose?.();
                disposedMaterials.add(material);
              }
            }
          }
        });
      }
    }

    for (const geometry of this.boxGeometries.values()) {
      geometry.dispose();
    }

    this.boxGeometries.clear();

    this.createCity();
    this.createEnemies();
    this.createObstacles();
  }
    createFirstPersonWeapon(type = "pistol") {
    const THREE = this.THREE;

    if (!this.camera) return null;

    if (this.firstPersonWeapon) {
      this.camera.remove(this.firstPersonWeapon);

      this.firstPersonWeapon.traverse(object => {
        if (object.geometry) {
          object.geometry.dispose();
        }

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

    const group = new THREE.Group();

    const glove = this.mat(0x292d30, 0.92, 0.05);
    const sleeve = this.mat(0x303b3d, 0.95, 0.02);
    const gunMetal = this.mat(0x171c20, 0.4, 0.75);
    const gunDark = this.mat(0x080b0d, 0.35, 0.55);
    const accent = this.mat(0xe2a12b, 0.48, 0.35);

    const addPart = (
      x,
      y,
      z,
      width,
      height,
      depth,
      material
    ) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          width,
          height,
          depth
        ),
        material
      );

      mesh.position.set(x, y, z);
      mesh.castShadow = false;
      mesh.receiveShadow = false;

      group.add(mesh);

      return mesh;
    };

    // Left forearm and hand.
    addPart(
      -0.34, -0.34, -0.65,
      0.19, 0.22, 0.58,
      sleeve
    );

    addPart(
      -0.34, -0.31, -0.91,
      0.2, 0.18, 0.22,
      glove
    );

    // Right forearm and hand.
    addPart(
      0.34, -0.36, -0.62,
      0.2, 0.23, 0.62,
      sleeve
    );

    addPart(
      0.31, -0.31, -0.93,
      0.2, 0.18, 0.22,
      glove
    );

    if (type === "shotgun") {
      addPart(
        0, -0.16, -1.12,
        0.18, 0.17, 0.82,
        gunMetal
      );

      addPart(
        0, -0.19, -1.62,
        0.12, 0.12, 0.65,
        gunDark
      );

      addPart(
        0, -0.35, -1.1,
        0.16, 0.28, 0.2,
        glove
      );

      addPart(
        0, -0.06, -1.06,
        0.24, 0.08, 0.22,
        accent
      );

    } else if (type === "rifle") {
      addPart(
        0, -0.16, -1.12,
        0.17, 0.16, 0.85,
        gunMetal
      );

      addPart(
        0, -0.15, -1.66,
        0.09, 0.09, 0.78,
        gunDark
      );

      addPart(
        0, -0.34, -1.2,
        0.14, 0.34, 0.22,
        gunDark
      );

      addPart(
        0, -0.08, -1.16,
        0.23, 0.07, 0.22,
        accent
      );

      addPart(
        0, 0.01, -1.12,
        0.09, 0.08, 0.22,
        gunDark
      );

    } else {
      // Pistol.
      addPart(
        0, -0.17, -1.12,
        0.17, 0.16, 0.42,
        gunMetal
      );

      addPart(
        0, -0.3, -1.04,
        0.13, 0.28, 0.18,
        gunDark
      );

      addPart(
        0, -0.08, -1.12,
        0.2, 0.07, 0.2,
        accent
      );

      addPart(
        0, -0.12, -1.34,
        0.1, 0.07, 0.08,
        gunDark
      );
    }

    group.position.set(0, -0.22, -0.42);
    group.rotation.set(0, 0, 0);
    group.renderOrder = 10;

    this.camera.add(group);
    this.firstPersonWeapon = group;

    return group;
        }
  
    createPlayerAvatar(player, characterIndex = 0) {
    if (!this.scene || !player) return null;

    this.disposePlayerAvatar();

    this.playerCharacterIndex =
      Math.abs(Number(characterIndex) || 0) % 4;

    this.playerAvatar = new PlayerAvatar(
      this.THREE,
      this.scene,
      player
    );

    this.playerAvatar.setCharacter(
      this.playerCharacterIndex
    );

    return this.playerAvatar;
  }

  updatePlayerAvatar(dt) {
    if (!this.playerAvatar) return;

    this.playerAvatar.update(dt);
  }

  disposePlayerAvatar() {
    if (!this.playerAvatar) return;

    this.playerAvatar.dispose();
    this.playerAvatar = null;
  }

  setCamera(player, yaw, pitch) {
    if (!this.camera || !player) return;

    const dt = Math.min(
      Math.max(this.frameDelta || 1 / 60, 0),
      0.05
    );

    const angle = yaw || 0;

    const baseY =
      (
        Number.isFinite(player.y)
          ? player.y
          : (player.groundY || 0) + 1.7
      ) - 1.7;

    // Lower and slightly closer third-person camera.
    const distance = 2.8;
    const shoulder = 0.32;

    const cameraX =
      player.x +
      Math.sin(angle) * distance +
      Math.cos(angle) * shoulder;

    const cameraZ =
      player.z +
      Math.cos(angle) * distance -
      Math.sin(angle) * shoulder;

    const desiredCamera = new this.THREE.Vector3(
      cameraX,
      baseY + 1.22,
      cameraZ
    );

    const aimDistance = 6.5;

    const aimX =
      player.x - Math.sin(angle) * aimDistance;

    const aimZ =
      player.z - Math.cos(angle) * aimDistance;

    const aimY =
      baseY +
      1.02 -
      Math.tan(pitch || 0) * aimDistance * 0.72;

    const desiredLookTarget = new this.THREE.Vector3(
      aimX,
      aimY,
      aimZ
    );

    if (!this.cameraInitialized) {
      this.camera.position.copy(desiredCamera);
      this.cameraLookTarget.copy(desiredLookTarget);
      this.cameraInitialized = true;
    } else {
      this.camera.position.lerp(
        desiredCamera,
        1 - Math.exp(-14 * dt)
      );

      this.cameraLookTarget.lerp(
        desiredLookTarget,
        1 - Math.exp(-17 * dt)
      );
    }

    this.camera.lookAt(this.cameraLookTarget);
  }

  dispose() {
    if (this.resizeHandler) {
      window.removeEventListener(
        "resize",
        this.resizeHandler
      );

      this.resizeHandler = null;
    }

    for (const enemy of this.enemies) {
      enemy.dispose?.();
    }

    this.enemies = [];

    this.disposePlayerAvatar();

    this.clearTransientEffects();
    this.animatedObjects = [];

    if (this.firstPersonWeapon && this.camera) {
      this.camera.remove(this.firstPersonWeapon);

      this.firstPersonWeapon.traverse(object => {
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

      this.firstPersonWeapon = null;
    }

    if (this.scene) {
      const geometries = new Set();
      const materials = new Set();

      this.scene.traverse(object => {
        if (object.geometry) {
          geometries.add(object.geometry);
        }

        if (object.material) {
          const list = Array.isArray(object.material)
            ? object.material
            : [object.material];

          for (const material of list) {
            if (material) materials.add(material);
          }
        }
      });

      for (const geometry of geometries) {
        geometry.dispose?.();
      }

      for (const material of materials) {
        material.dispose?.();
      }
    }

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.boxGeometries.clear();

    this.obstacles = [];
    this.buildings = [];
    this.lamps = [];
    this.pickups = [];
    this.floorZones = [];
    this.landmarks = [];

    this.mapRoot = null;
    this.mapCollisionRecords = [];
    this.mapFloorCache.clear();
  }
}
