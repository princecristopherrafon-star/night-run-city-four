
import Enemy from "../models/Enemy.js";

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
      enemyMinDistance: 2,
      fogDistance: 220
    };
  }

  init() {
    const THREE = this.THREE;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x879198);
    this.scene.fog = new THREE.Fog(0x879198, 95, this.config.fogDistance);

    this.camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.1,
      700
    );

    this.camera.position.set(0, 5, 12);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance"
    });

    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 0.85)
    );

    this.renderer.setSize(
      window.innerWidth,
      window.innerHeight
    );

    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    const container =
  document.getElementById("game") || document.body;

    container.appendChild(this.renderer.domElement);

    this.clock = new THREE.Clock();
    this.textureLoader = new THREE.TextureLoader();

    const hemisphere = new THREE.HemisphereLight(
      0xdce5e9,
      0x343a3e,
      1.9
    );

    this.scene.add(hemisphere);

    const sunlight = new THREE.DirectionalLight(
      0xffe8c7,
      2.25
    );

    sunlight.position.set(-38, 68, 32);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(2048, 2048);
    sunlight.shadow.camera.left = -100;
    sunlight.shadow.camera.right = 100;
    sunlight.shadow.camera.top = 100;
    sunlight.shadow.camera.bottom = -100;
    sunlight.shadow.bias = -0.00015;

    this.scene.add(sunlight);
    this.baseSceneChildren = new Set(this.scene.children);
    this.createCity();
    this.createEnemies();
    this.createObstacles();

    window.addEventListener(
      "resize",
      () => this.resizeRenderer()
    );

    return this;
  }

  resizeRenderer() {
    if (!this.camera || !this.renderer) return;

    this.camera.aspect =
      window.innerWidth / window.innerHeight;

    this.camera.updateProjectionMatrix();

    this.renderer.setSize(
      window.innerWidth,
      window.innerHeight
    );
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

        const progress = range === 0
          ? 0
          : (floor.startZ - z) / range;

        const clamped = Math.max(
          0,
          Math.min(1, progress)
        );

        height =
          floor.startHeight +
          (floor.endHeight - floor.startHeight) * clamped;
      }

      if (height > currentHeight + 0.65) continue;

      const difference = Math.abs(
        currentHeight - height
      );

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
      opacity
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

    // Reuse box geometry with matching dimensions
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

    const mesh = new THREE.Mesh(
      geometry,
      material
    );

    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    parent.add(mesh);

    if (solid) {
      const collider = mesh.clone();

      collider.position.set(
        x + (parent.position?.x || 0),
        y + (parent.position?.y || 0),
        z + (parent.position?.z || 0)
      );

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
      const enemy = new Enemy(
        this.THREE,
        this.scene,
        this.textureLoader,
        i,
        this.portraitPaths
      );

      this.enemies.push(enemy);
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
    const accentMat = this.mat(accent, 0.5, 0.35);

    const width = 20;
    const depth = 18;
    const wallHeight = 4.2;
    const thickness = 0.65;
    const doorway = 7;

    // Ground floor slab.
    this.addBox(
      group,
      0, 0.15, 0,
      width, 0.3, depth,
      floorMat,
      false
    );

    // Ground floor rear wall.
    this.addBuildingWall(
      x,
      wallHeight / 2,
      z - depth / 2,
      width,
      wallHeight,
      thickness,
      concrete
    );

    // Ground floor side walls.
    for (const side of [-1, 1]) {
      this.addBuildingWall(
        x + side * (width / 2),
        wallHeight / 2,
        z,
        thickness,
        wallHeight,
        depth,
        concrete
      );
    }

    // Front wall sections leave a proper entrance.
    const sideWidth = (width - doorway) / 2;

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

    // Upper floor structural slab.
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
      width - 1,
      0.08,
      depth - 1,
      floorMat,
      false
    );

    // Upper floor rear and side walls.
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

    this.addBuildingWall(
      x,
      6.25,
      z - depth / 2,
      width,
      3.2,
      thickness,
      darkConcrete
    );

    // Upper front firing opening.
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

    // Reinforced roof.
    this.addBox(
      group,
      0, 8.05, 0,
      width + 1,
      0.5,
      depth + 1,
      steel,
      false
    );

    // Roof perimeter accent strips.
    for (const side of [-1, 1]) {
      this.addTrim(
        group,
        0, 8.34,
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

    // Interior support columns.
    for (const columnX of [-8, 8]) {
      for (const columnZ of [-6, 6]) {
        this.addBox(
          group,
          columnX,
          4.2,
          columnZ,
          0.65,
          8.4,
          0.65,
          steel,
          true
        );
      }
    }

    // Matching upper-floor firing cover.
    for (const side of [-1, 1]) {
      this.addBox(
        group,
        side * 6,
        5.2,
        1,
        2.8,
        1.4,
        1.8,
        steel,
        true
      );
    }

    // Front identification panel.
    this.addBox(
      group,
      0,
      7.45,
      depth / 2 + 0.42,
      8,
      0.85,
      0.2,
      steel,
      false
    );

    this.addTrim(
      group,
      0,
      7.45,
      depth / 2 + 0.54,
      5.5,
      0.08,
      0.04,
      accent
    );

    // Upper-floor walkable zone.
    this.floorZones.push({
      minX: x - width / 2 + 0.8,
      maxX: x + width / 2 - 0.8,
      minZ: z - depth / 2 + 0.8,
      maxZ: z + depth / 2 - 0.8,
      height: 4.45
    });

    this.landmarks.push({
      name,
      x,
      z
    });

    return group;
        }
    
  createBuildingRamps() {
    const deck = this.mat(0x737c7e);
    const steel = this.mat(0x343d42, 0.45, 0.6);
    const yellow = this.mat(0xe6a52c);

    // Matching ramps lead to both checkpoint upper floors.
    for (const buildingX of [-13, 13]) {
      const startZ = -5;
      const endZ = -19;
      const height = 4.45;
      const length = startZ - endZ;
      const centerZ = (startZ + endZ) / 2;
      const angle = Math.atan2(height, length);
      const rampWidth = 5;

      const ramp = this.addBox(
        this.scene,
        buildingX,
        height / 2,
        centerZ,
        rampWidth,
        0.42,
        length,
        deck,
        false
      );

      ramp.rotation.x = angle;

      this.floorZones.push({
        minX: buildingX - rampWidth / 2 + 0.2,
        maxX: buildingX + rampWidth / 2 - 0.2,
        minZ: endZ,
        maxZ: startZ,
        startZ,
        endZ,
        startHeight: 0,
endHeight: height,
        
        ramp: true
      });

      // Reinforced side rails.
      for (const side of [-1, 1]) {
        const railX =
          buildingX + side * (rampWidth / 2);

        const rail = this.addBox(
          this.scene,
          railX,
          height / 2 + 0.58,
          centerZ,
          0.24,
          1.16,
          length,
          steel,
          true
        );

        rail.rotation.x = angle;

        this.addTrim(
          this.scene,
          railX,
          height / 2 + 1.18,
          centerZ,
          0.12,
          0.08,
          length,
          0xe6a52c
        );
      }

      // Visible landing platform at the upper entrance.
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

    // Main continuous concrete battlefield.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      groundMat
    );

    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.12;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Three parallel combat lanes.
    for (const z of [-42, 0, 42]) {
      this.addBox(
        this.scene,
        0, 0.015, z,
        144, 0.08, 12,
        roadMat,
        false
      );

      // Yellow lane borders.
      for (const side of [-1, 1]) {
        this.addBox(
          this.scene,
          side * 71,
          0.075,
          z,
          0.22,
          0.08,
          12,
          yellow,
          false
        );
      }

      // Broken white road markings.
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

    // Main central deployment pad.
    this.addBox(
      this.scene,
      0, 0.02, 0,
      30, 0.06, 30,
      concrete,
      false
    );

    // Symmetrical tactical floor markings.
    for (const side of [-1, 1]) {
      this.addBox(
        this.scene,
        side * 11,
        0.065,
        0,
        0.18,
        0.025,
        20,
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

    // Matching side service roads.
    for (const side of [-1, 1]) {
      this.addBox(
        this.scene,
        side * 35,
        0.015,
        0,
        10,
        0.08,
        58,
        roadMat,
        false
      );
    }

    // Outer perimeter walls.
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

    // Repeated perimeter reinforcement blocks.
    for (const side of [-1, 1]) {
      for (const x of [28, 54]) {
        this.addBox(
          this.scene,
          side * x,
          0.65,
          -69,
          5,
          1.3,
          1.5,
          steel,
          true
        );

        this.addBox(
          this.scene,
          side * x,
          0.65,
          69,
          5,
          1.3,
          1.5,
          steel,
          true
        );
      }
    }

    // Spawn-zone floor border.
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

    // Spawn-area ground height.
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

    const makePlatform = (x, y, z, width, depth) => {
      // Main walkable deck.
      this.addBox(
        this.scene,
        x, y, z,
        width, 0.65, depth,
        deckMat,
        false
      );

      // Reinforced underside.
      this.addBox(
        this.scene,
        x, y - 0.43, z,
        width - 0.5, 0.25, depth - 0.5,
        undersideMat,
        false
      );
// Structural steel edge beams.
for (const side of [-1, 1]) {
  // Left and right side beams.
  this.addBox(
    this.scene,
    x + side * (width / 2 - 0.22),
    y + 0.08,
    z,
    0.38, 0.9, depth,
    steel,
    true
  );

  // Safety edge strips.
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

      // Walkable surface.
      this.floorZones.push({
        minX: x - width / 2 + 0.55,
        maxX: x + width / 2 - 0.55,
        minZ: z - depth / 2 + 0.55,
        maxZ: z + depth / 2 - 0.55,
        height: y + 0.325
      });

      // Four load-bearing columns.
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          this.addBox(
            this.scene,
            x + sx * (width / 2 - 1),
            y / 2,
            z + sz * (depth / 2 - 1),
            0.9,
            y,
            0.9,
            supportMat,
            true
          );
        }
      }

      // Cross-bracing under the deck.
      for (const side of [-1, 1]) {
        this.addBox(
          this.scene,
          x + side * (width / 2 - 1),
          y * 0.48,
          z,
          0.22,
          0.22,
          depth - 2,
          darkMat,
          true
        );
      }

      // Industrial deck panels.
      for (let offset = -width / 2 + 2; offset < width / 2 - 1; offset += 4) {
        this.addBox(
          this.scene,
          x + offset,
          y + 0.34,
          z,
          0.045,
          0.025,
          depth - 1.2,
          steel,
          false
        );
      }
    };

    // Balanced left and right combat platforms.
    makePlatform(-30, 5, -2, 22, 18);
    makePlatform(30, 5, -2, 22, 18);

    // Rear elevated command platform.
    makePlatform(0, 8, 34, 26, 18);

    // Front elevated overwatch platform.
    makePlatform(0, 6, -47, 30, 16);

    // Bridge connecting the left and right platforms.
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

    // Rear bridge connecting the command platform.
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

    // Ramp system with matching floor heights.
    const makeRamp = (
      x,
      startZ,
      endZ,
      height,
      width
    ) => {
      const length = Math.abs(startZ - endZ);
      const centerZ = (startZ + endZ) / 2;
      const angle = Math.atan2(height, length);

      const ramp = this.addBox(
        this.scene,
        x,
        height / 2,
        centerZ,
        width,
        0.42,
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

      // Matching side railings.
      for (const side of [-1, 1]) {
        const railX = x + side * (width / 2);

        const rail = this.addBox(
          this.scene,
          railX,
          height / 2 + 0.62,
          centerZ,
          0.24,
          1.24,
          length,
          steel,
          true
        );

        rail.rotation.x = angle;

        this.addTrim(
          this.scene,
          railX,
          height / 2 + 1.27,
          centerZ,
          0.1,
          0.08,
          length,
          0xe7a52d
        );
      }
    };

    makeRamp(-30, 22, -11, 5.325, 6);
makeRamp(30, 22, -11, 5.325, 6);

makeRamp(0, 52, 25, 8.325, 6);

makeRamp(0, -31, -39, 6.325, 7);
    
          }
  
  
  createArenaCover() {
    const concrete = this.mat(0x555e60, 0.85);
    const darkConcrete = this.mat(0x353e42, 0.9);
    const yellow = this.mat(0xd99b32, 0.55);
    const steel = this.mat(0x424b50, 0.5, 0.65);

    const cover = (
      x,
      z,
      width,
      depth,
      height = 1.65,
      baseY = 0
    ) => {
      this.addBox(
        this.scene,
        x,
        baseY + height / 2,
        z,
        width,
        height,
        depth,
        concrete,
        true
      );

      this.addBox(
        this.scene,
        x,
        baseY + height + 0.04,
        z,
        width + 0.12,
        0.12,
        depth + 0.12,
        darkConcrete,
        true
      );

      this.addBox(
        this.scene,
        x,
        baseY + height + 0.12,
        z,
        width * 0.65,
        0.055,
        0.08,
        yellow,
        false
      );
    };

    // Central symmetrical combat cover.
    for (const side of [-1, 1]) {
      cover(side * 9, -1, 5, 2.2, 1.7);
      cover(side * 17, 13, 5.5, 2.2, 1.55);
      cover(side * 17, -17, 5.5, 2.2, 1.55);

      // Side-lane barricades.
      cover(side * 43, -18, 3, 7, 1.8);
      cover(side * 43, 18, 3, 7, 1.8);

      // Elevated side-platform cover.
      cover(side * 30, -2, 3.2, 2, 1.25, 5.325);
    }

    // Central objective cover.
    cover(0, 12, 8, 2.5, 1.8);
    cover(0, -12, 8, 2.5, 1.8);

    // Rear elevated command platform.
    cover(-7, 35, 2.2, 5, 1.35, 8.325);
    cover(7, 35, 2.2, 5, 1.35, 8.325);

    // Front elevated overwatch platform.
    cover(-10, -47, 2.2, 5, 1.3, 6.325);
    cover(10, -47, 2.2, 5, 1.3, 6.325);

    // Industrial crates.
    for (const side of [-1, 1]) {
      this.addBox(
        this.scene,
        side * 54,
        1.15,
        -24,
        3.2,
        2.3,
        3.2,
        steel,
        true
      );

      this.addBox(
        this.scene,
        side * 54,
        1.15,
        24,
        3.2,
        2.3,
        3.2,
        steel,
        true
      );
    }
  }
  
  
  
  createArenaLights() {
    const THREE = this.THREE;

    // One central light to reduce mobile GPU workload.
    const centerLight = new THREE.PointLight(
      0xe4e8e7,
      0.8,
      48
    );

    centerLight.position.set(0, 17, 0);
    this.scene.add(centerLight);
  }
  
  

  createCity() {
    this.floorZones = [];

    // Main arena.
    this.createArenaFloor();

    // Matching enterable structures.
    this.createEnterableBuilding(
      "LEFT BUILDING",
      -13,
      -28,
      0xd99b32
    );

    this.createEnterableBuilding(
      "RIGHT BUILDING",
      13,
      -28,
      0xd99b32
    );

    // Building access.
    this.createBuildingRamps();

    // Connected elevated combat routes.
    this.createFloatingPlatforms();

    // Tactical environment.
    this.createArenaCover();

    // Lighting.
    this.createArenaLights();
  }

  createObstacles() {
    const steel = this.mat(0x465156, 0.45, 0.7);
    const concrete = this.mat(0x626a6b, 0.9);

    const addObstacle = (
      x, z, width, depth, height, material
    ) => {
      this.addBox(
        this.scene,
        x,
        height / 2,
        z,
        width,
        height,
        depth,
        material,
        true
      );
    };

    for (const side of [-1, 1]) {
      addObstacle(side * 25, 0, 4, 4, 2.2, steel);
      addObstacle(side * 49, 0, 5, 3, 1.8, concrete);
      addObstacle(side * 36, 39, 4, 4, 2.2, steel);
      addObstacle(side * 36, -43, 4, 4, 2.2, steel);
    }

    addObstacle(0, 27, 7, 3, 1.8, concrete);
    addObstacle(0, -27, 7, 3, 1.8, concrete);
  }
  
  
  
resetWorld() {
  if (!this.scene) return;

  // Properly dispose old enemies.
  for (const enemy of this.enemies || []) {
    if (enemy && typeof enemy.dispose === "function") {
      enemy.dispose();
    }
  }

  // Preserve the camera and original lights.
  const permanentObjects = this.baseSceneChildren || new Set();

  const geometries = new Set();
  const materials = new Set();

  // Remove old world objects and collect GPU resources.
  for (const object of [...this.scene.children]) {
    if (permanentObjects.has(object)) continue;

    object.traverse(child => {
      if (child.geometry) {
        geometries.add(child.geometry);
      }

      if (child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach(material => materials.add(material));
        } else {
          materials.add(child.material);
        }
      }
    });

    this.scene.remove(object);
  }

  // Release old GPU resources.
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());

  this.boxGeometries.clear();

  // Clear old world references.
  this.enemies = [];
  this.obstacles = [];
  this.buildings = [];
  this.lamps = [];
  this.pickups = [];
  this.landmarks = [];
  this.floorZones = [];

  // Rebuild the arena.
  this.createCity();
  this.createEnemies();
  this.createObstacles();
}
  
  
createFirstPersonWeapon(type) {
  const THREE = this.THREE;

  // Remove the previous weapon model.
  if (this.firstPersonWeapon) {
    this.camera.remove(this.firstPersonWeapon);

    this.firstPersonWeapon.traverse(object => {
      if (object.geometry) object.geometry.dispose();

      if (object.material) {
        if (Array.isArray(object.material)) {
          object.material.forEach(material => material.dispose());
        } else {
          object.material.dispose();
        }
      }
    });

    this.firstPersonWeapon = null;
  }

  if (!type) return;

  const group = new THREE.Group();

  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x303b35,
    roughness: 0.9
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0x171b1b,
    roughness: 0.85
  });

  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x252a2e,
    metalness: 0.7,
    roughness: 0.35
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x697177,
    metalness: 0.85,
    roughness: 0.25
  });

  const addPart = (
    x, y, z,
    width, height, depth,
    material
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      material
    );

    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    group.add(mesh);
    return mesh;
  };

  const addBarrel = (x, y, z, length, radius) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(
        radius,
        radius,
        length,
        10
      ),
      metalMat
    );

    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    group.add(mesh);

    return mesh;
  };

  // Left and right sleeves.
  addPart(-0.23, -0.13, 0.18, 0.19, 0.19, 0.48, sleeveMat);
  addPart(0.22, -0.16, 0.22, 0.19, 0.19, 0.48, sleeveMat);

  // Gloves holding the weapon.
  addPart(-0.10, -0.055, -0.12, 0.18, 0.14, 0.22, gloveMat);
  addPart(0.12, -0.09, -0.06, 0.17, 0.14, 0.22, gloveMat);

  // Weapon receiver.
  addPart(0.02, 0.015, -0.30, 0.25, 0.19, 0.48, gunMat);

  if (type === "pistol") {
    // Short pistol barrel.
    addBarrel(0.02, 0.045, -0.65, 0.32, 0.045);

    addPart(
      0.02, -0.13, -0.22,
      0.13, 0.27, 0.16,
      gunMat
    );

    addPart(
      0.02, 0.13, -0.28,
      0.12, 0.045, 0.19,
      metalMat
    );

  } else if (type === "rifle") {
    // Long rifle barrel.
    addBarrel(0.02, 0.035, -0.85, 0.85, 0.035);

    // Rifle handguard.
    addPart(
      0.02, 0.015, -0.69,
      0.20, 0.14, 0.45,
      gunMat
    );

    // Rifle stock.
    addPart(
      0.02, 0.015, 0.05,
      0.18, 0.16, 0.32,
      gunMat
    );

    // Magazine.
    addPart(
      0.02, -0.15, -0.30,
      0.12, 0.24, 0.17,
      gunMat
    );

    // Top sight.
    addPart(
      0.02, 0.14, -0.36,
      0.07, 0.08, 0.12,
      metalMat
    );

  } else if (type === "shotgun") {
    // Thick shotgun barrel.
    addBarrel(0.02, 0.045, -0.82, 0.78, 0.055);

    // Pump section.
    addPart(
      0.02, -0.005, -0.67,
      0.25, 0.13, 0.35,
      sleeveMat
    );

    // Stock.
    addPart(
      0.02, 0.015, 0.05,
      0.19, 0.17, 0.35,
      gunMat
    );

    // Magazine tube.
    addBarrel(0.02, -0.09, -0.73, 0.65, 0.035);

  } else {
    this.camera.add(group);
    this.firstPersonWeapon = group;
    group.position.set(0.34, -0.34, -0.85);
    return;
  }

  group.position.set(0.34, -0.34, -0.85);

  this.camera.add(group);
  this.firstPersonWeapon = group;
  }  
setCamera(player, bob = 0) {
  if (!this.camera || !player) return;

  this.camera.position.set(
    player.x,
    player.y + bob,
    player.z
  );

  this.camera.rotation.order = "YXZ";

  this.camera.rotation.set(
    player.pitch || 0,
    player.yaw || 0,
    0,
    "YXZ"
  );
}
  render() {
  if (!this.renderer || !this.scene || !this.camera) return;

  this.renderer.render(this.scene, this.camera);
  }
  
      }
      
  
