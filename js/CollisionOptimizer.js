import Enemy from "./models/Enemy.js";
import GameView from "./views/GameView.js";

const CELL_SIZE = 8;
const MAX_QUERY_ID = 1000000000;

// ======================================================
// HEIGHT-AWARE MAP COLLISION BUILDER
// Installed before GameView.init() loads the map.
// ======================================================

function installHeightAwareMapCollisionBuilder() {
  if (GameView.prototype.__csFireHeightAwareBuilder) {
    return;
  }

  GameView.prototype.buildMapCollisionRecords = function (root) {
    const cellSize = 0.35;
    const wallHeight = 2.35;
    const verticalPrecision = 20;
    const cells = new Map();

    const addCellInterval = (x, z, bottom, top) => {
      const cellX = Math.floor(x / cellSize);
      const cellZ = Math.floor(z / cellSize);
      const key = `${cellX},${cellZ}`;

      let cell = cells.get(key);

      if (!cell) {
        cell = {
          x: cellX,
          z: cellZ,
          intervals: []
        };

        cells.set(key, cell);
      }

      cell.intervals.push({ bottom, top });
    };

    const sampleEdge = (a, b, bottom, top) => {
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);

      if (length < 0.08 || length > 24) return;

      const steps = Math.max(
        1,
        Math.ceil(length / (cellSize * 0.45))
      );

      for (let step = 0; step <= steps; step++) {
        const t = step / steps;

        addCellInterval(
          a[0] + dx * t,
          a[2] + dz * t,
          bottom,
          top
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
      const indices = index ? index.array : null;
      const triangleCount = index
        ? Math.floor(index.count / 3)
        : Math.floor(position.count / 3);

      const values = position.array;
      const stride = position.itemSize || 3;
      const matrix = mesh.matrixWorld.elements;

      // Reuse vertex buffers instead of allocating arrays
      // for every triangle vertex.
      const a = [0, 0, 0];
      const b = [0, 0, 0];
      const c = [0, 0, 0];

      const readVertex = (vertexIndex, target) => {
        const offset = vertexIndex * stride;

        const x = values[offset];
        const y = values[offset + 1];
        const z = values[offset + 2];

        target[0] =
          matrix[0] * x +
          matrix[4] * y +
          matrix[8] * z +
          matrix[12];

        target[1] =
          matrix[1] * x +
          matrix[5] * y +
          matrix[9] * z +
          matrix[13];

        target[2] =
          matrix[2] * x +
          matrix[6] * y +
          matrix[10] * z +
          matrix[14];
      };

      for (
        let triangle = 0;
        triangle < triangleCount;
        triangle++
      ) {
        const offset = triangle * 3;

        readVertex(
          indices ? indices[offset] : offset,
          a
        );

        readVertex(
          indices ? indices[offset + 1] : offset + 1,
          b
        );

        readVertex(
          indices ? indices[offset + 2] : offset + 2,
          c
        );

        const minY = Math.min(a[1], b[1], c[1]);
        const maxY = Math.max(a[1], b[1], c[1]);

        if (maxY < 0.08 || minY > wallHeight) {
          continue;
        }

        const bottom = Math.max(0, minY);
        const top = Math.min(wallHeight, maxY);

        if (top - bottom < 0.035) continue;

        const abx = b[0] - a[0];
        const aby = b[1] - a[1];
        const abz = b[2] - a[2];

        const acx = c[0] - a[0];
        const acy = c[1] - a[1];
        const acz = c[2] - a[2];

        const nx = aby * acz - abz * acy;
        const ny = abz * acx - abx * acz;
        const nz = abx * acy - aby * acx;

        const normalLength = Math.hypot(nx, ny, nz);

        if (
          normalLength < 0.000001 ||
          Math.abs(ny) / normalLength > 0.38
        ) {
          continue;
        }

        // Keep the triangle's actual vertical interval.
        sampleEdge(a, b, bottom, top);
        sampleEdge(b, c, bottom, top);
        sampleEdge(c, a, bottom, top);
      }
    });

    // Merge overlapping vertical intervals per map cell.
    const bands = new Map();

    for (const cell of cells.values()) {
      const intervals = cell.intervals;

      intervals.sort(
        (left, right) => left.bottom - right.bottom
      );

      const merged = [];

      for (const interval of intervals) {
        const last = merged[merged.length - 1];

        if (
          last &&
          interval.bottom <= last.top + 0.08
        ) {
          last.top = Math.max(
            last.top,
            interval.top
          );
        } else {
          merged.push({
            bottom: interval.bottom,
            top: interval.top
          });
        }
      }

      for (const interval of merged) {
        const bottomBin = Math.max(
          0,
          Math.floor(interval.bottom * verticalPrecision)
        );

        const topBin = Math.min(
          Math.ceil(wallHeight * verticalPrecision),
          Math.ceil(interval.top * verticalPrecision)
        );

        if (topBin <= bottomBin) continue;

        const key = `${bottomBin}:${topBin}`;

        let band = bands.get(key);

        if (!band) {
          band = {
            bottom: bottomBin / verticalPrecision,
            top: Math.min(
              wallHeight,
              topBin / verticalPrecision
            ),
            rows: new Map()
          };

          bands.set(key, band);
        }

        let row = band.rows.get(cell.z);

        if (!row) {
          row = new Set();
          band.rows.set(cell.z, row);
        }

        row.add(cell.x);
      }
    }

    // Merge adjacent cells into rectangles, but only
    // when their vertical collision intervals match.
    const completedRecords = [];

    for (const band of bands.values()) {
      const active = new Map();

      const sortedRows = [...band.rows.keys()].sort(
        (left, right) => left - right
      );

      for (const rowZ of sortedRows) {
        const sortedX = [...band.rows.get(rowZ)].sort(
          (left, right) => left - right
        );

        const runs = [];

        for (const cellX of sortedX) {
          const last = runs[runs.length - 1];

          if (last && cellX <= last.end + 1) {
            last.end = Math.max(last.end, cellX);
          } else {
            runs.push({
              start: cellX,
              end: cellX
            });
          }
        }

        const next = new Map();

        for (const run of runs) {
          const key = `${run.start}:${run.end}`;
          const previous = active.get(key);

          if (
            previous &&
            previous.endZ === rowZ - 1
          ) {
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
            completedRecords.push({
              rectangle,
              bottom: band.bottom,
              top: band.top
            });
          }
        }

        active.clear();

        for (const [key, rectangle] of next) {
          active.set(key, rectangle);
        }
      }

      for (const rectangle of active.values()) {
        completedRecords.push({
          rectangle,
          bottom: band.bottom,
          top: band.top
        });
      }
    }

    const records = completedRecords.map(item => {
      const rectangle = item.rectangle;

      const widthCells =
        rectangle.endX - rectangle.startX + 1;

      const depthCells =
        rectangle.endZ - rectangle.startZ + 1;

      const width = widthCells * cellSize;
      const depth = depthCells * cellSize;
      const height = item.top - item.bottom;

      return {
        x: (
          rectangle.startX + widthCells / 2
        ) * cellSize,        z: (
          rectangle.startZ + depthCells / 2
        ) * cellSize,

        width,
        depth,
        bottom: item.bottom,
        top: item.top,
        height
      };
    });

    console.info(
      "CS FIRE: Height-aware map collision generated",
      {
        sourceCells: cells.size,
        collisionRegions: records.length,
        cellSize,
        verticalPrecision
      }
    );

    return records;
  };

  Object.defineProperty(
    GameView.prototype,
    "__csFireHeightAwareBuilder",
    { value: true }
  );
}

// Important: patch the GameView prototype before
// main.js creates the GameView and calls view.init().
installHeightAwareMapCollisionBuilder();

// ======================================================
// SPATIAL COLLISION OPTIMIZER
// ======================================================

function cellKey(x, z) {
  return `${x},${z}`;
}

function rebuildSpatialGrid(state, view) {
  state.grid.clear();
  state.entries.length = 0;
  state.queryId = 0;

  const insert = (object, isBuilding) => {
    if (!object?.position || !object.userData) return;

    const data = object.userData;

    if (data.solid === false) return;

    const width = Number(data.width) || 0;
    const depth = Number(data.depth) || 0;

    if (width <= 0 || depth <= 0) return;

    const x = object.position.x;
    const z = object.position.z;

    const entry = {
      object,
      isBuilding,
      x,
      z,
      halfW: width * 0.5,
      halfD: depth * 0.5,
      bottom: data.bottom ?? -Infinity,
      top: data.top ?? Infinity,
      lastQueryId: 0
    };

    state.entries.push(entry);

    const minCellX = Math.floor(
      (x - entry.halfW) / CELL_SIZE
    );

    const maxCellX = Math.floor(
      (x + entry.halfW) / CELL_SIZE
    );

    const minCellZ = Math.floor(
      (z - entry.halfD) / CELL_SIZE
    );

    const maxCellZ = Math.floor(
      (z + entry.halfD) / CELL_SIZE
    );

    for (
      let cellX = minCellX;
      cellX <= maxCellX;
      cellX++
    ) {
      for (
        let cellZ = minCellZ;
        cellZ <= maxCellZ;
        cellZ++
      ) {
        const key = cellKey(cellX, cellZ);

        let bucket = state.grid.get(key);

        if (!bucket) {
          bucket = [];
          state.grid.set(key, bucket);
        }

        bucket.push(entry);
      }
    }
  };

  for (const obstacle of view.obstacles || []) {
    insert(obstacle, false);
  }

  for (const building of view.buildings || []) {
    insert(building, true);
  }
}

function queryNearbyEntries(
  state,
  x,
  z,
  radius,
  target
) {
  target.length = 0;

  if (!state.entries.length) return target;

  state.queryId++;

  if (state.queryId >= MAX_QUERY_ID) {
    state.queryId = 1;

    for (const entry of state.entries) {
      entry.lastQueryId = 0;
    }
  }

  const queryId = state.queryId;

  const minCellX = Math.floor(
    (x - radius) / CELL_SIZE
  );

  const maxCellX = Math.floor(
    (x + radius) / CELL_SIZE
  );

  const minCellZ = Math.floor(
    (z - radius) / CELL_SIZE
  );

  const maxCellZ = Math.floor(
    (z + radius) / CELL_SIZE
  );

  for (
    let cellX = minCellX;
    cellX <= maxCellX;
    cellX++
  ) {
    for (
      let cellZ = minCellZ;
      cellZ <= maxCellZ;
      cellZ++
    ) {
      const bucket = state.grid.get(
        cellKey(cellX, cellZ)
      );

      if (!bucket) continue;

      for (const entry of bucket) {
        if (entry.lastQueryId === queryId) {
          continue;
        }

        entry.lastQueryId = queryId;
        target.push(entry);
      }
    }
  }

  return target;
}

function attachEnemyGrid(state, view) {
  for (const enemy of view.enemies || []) {
    if (!enemy) continue;

    enemy._csFireSpatialState = state;
    enemy._csFireSpatialEntries = [];
    enemy._csFireSpatialObstacles = [];
    enemy._csFireSpatialBuildings = [];
  }
}

function patchEnemyUpdates() {
  if (Enemy.prototype.__csFireSpatialPatched) {
    return;
  }

  const originalUpdate = Enemy.prototype.update;

  Object.defineProperty(
    Enemy.prototype,
    "__csFireSpatialPatched",
    { value: true }
  );

  Enemy.prototype.update = function (
    player,
    dt,
    time,
    index,
    enemySpeed,
    obstacles = [],
    buildings = []
  ) {
    const state = this._csFireSpatialState;

    if (
      !state ||
      !state.entries.length ||
      !this.active ||
      !this.group
    ) {
      return originalUpdate.call(
        this,
        player,
        dt,
        time,
        index,
        enemySpeed,
        obstacles,
        buildings
      );
    }

    const entries = this._csFireSpatialEntries;
    const nearbyObstacles =
      this._csFireSpatialObstacles;
    const nearbyBuildings =
      this._csFireSpatialBuildings;

    queryNearbyEntries(
      state,
      this.group.position.x,
      this.group.position.z,
      12,
      entries
    );

    nearbyObstacles.length = 0;
    nearbyBuildings.length = 0;

    for (const entry of entries) {
      if (entry.isBuilding) {
        nearbyBuildings.push(entry.object);
      } else {
        nearbyObstacles.push(entry.object);
      }
    }

    return originalUpdate.call(
      this,
      player,
      dt,
      time,
      index,
      enemySpeed,
      nearbyObstacles,
      nearbyBuildings
    );
  };
}

// ======================================================
// ADAPTIVE RENDER RESOLUTION
// ======================================================

function installAdaptiveResolution(view) {
  if (
    !view ||
    view.__csFireAdaptiveResolutionInstalled ||
    typeof view.render !== "function"
  ) {
    return;
  }

  const originalRender = view.render;

  let sampleFrames = 0;
  let deltaTotal = 0;
  let renderScale = 1;

  const minimumScale = 0.7;
  const maximumScale = 1;

  view.render = function (...args) {
    const result = originalRender.apply(this, args);

    const delta = Number(this.frameDelta);

    if (Number.isFinite(delta) && delta > 0) {
      sampleFrames++;
      deltaTotal += Math.min(delta, 0.05);
    }

    if (sampleFrames >= 60) {
      const averageDelta =
        deltaTotal / sampleFrames;

      let nextScale = renderScale;

      if (averageDelta > 1 / 48) {
        nextScale = Math.max(
          minimumScale,
          renderScale - 0.1
        );
      } else if (averageDelta < 1 / 58) {
        nextScale = Math.min(
          maximumScale,
          renderScale + 0.05
        );
      }

      if (
        Math.abs(nextScale - renderScale) > 0.001 &&
        this.renderer
      ) {
        renderScale = Number(
          nextScale.toFixed(2)
        );

        const deviceRatio =
          typeof window !== "undefined"
            ? window.devicePixelRatio || 1
            : 1;

        const appliedRatio = Math.min(
          deviceRatio,
          renderScale
        );

        this.renderer.setPixelRatio(appliedRatio);

        console.info(
          "CS FIRE: Adaptive render quality",
          {
            averageFPS: Number(
              (
                1 / Math.max(averageDelta, 0.001)
              ).toFixed(1)
            ),
            renderScale,
            pixelRatio: appliedRatio
          }
        );
      }

      sampleFrames = 0;
      deltaTotal = 0;
    }

    return result;
  };

  Object.defineProperty(
    view,
    "__csFireAdaptiveResolutionInstalled",
    { value: true }
  );

  console.info(
    "CS FIRE: Adaptive render resolution enabled"
  );
}

// ======================================================
// MAIN INSTALLER
// ======================================================

export function installCollisionOptimization(
  controller,
  view
) {
  if (!controller || !view) return false;

  if (controller.__csFireSpatialInstalled) {
    return true;
  }

  const state = {
    grid: new Map(),
    entries: [],
    queryId: 0
  };

  rebuildSpatialGrid(state, view);
  patchEnemyUpdates();
  attachEnemyGrid(state, view);


  controller._csFireSpatialState = state;
  controller._csFireCollisionScratch = [];

  const originalResolveCollision =
    controller.resolveCollision;

  controller.resolveCollision = function () {
    if (!state.entries.length) {
      return originalResolveCollision.call(this);
    }

    const player = this.player;
    if (!player || !player.velocity) {
      return originalResolveCollision.call(this);
    }

    const candidates = this._csFireCollisionScratch;

    queryNearbyEntries(
      state,
      player.x,
      player.z,
      1.5,
      candidates
    );

    const radius = 0.42;
    const playerFeet = player.y - 1.7;
    const playerHead = playerFeet + 1.8;

    // Resolve the deepest overlap first. A second pass handles
    // corners where two walls meet without adding jitter.
    for (let pass = 0; pass < 2; pass++) {
      let bestDepth = 0;
      let bestNormalX = 0;
      let bestNormalZ = 0;

      for (const entry of candidates) {
        if (
          playerFeet >= entry.top ||
          playerHead <= entry.bottom
        ) {
          continue;
        }

        const minX = entry.x - entry.halfW;
        const maxX = entry.x + entry.halfW;
        const minZ = entry.z - entry.halfD;
        const maxZ = entry.z + entry.halfD;

        const closestX = Math.max(
          minX,
          Math.min(maxX, player.x)
        );

        const closestZ = Math.max(
          minZ,
          Math.min(maxZ, player.z)
        );

        let normalX = player.x - closestX;
        let normalZ = player.z - closestZ;
        let distance = Math.hypot(normalX, normalZ);
        let penetration = radius - distance;

        if (distance < 0.000001) {
          // Player center is inside the rectangle. Push toward
          // the nearest face, plus the player's collision radius.
          const toLeft = player.x - minX;
          const toRight = maxX - player.x;
          const toNear = player.z - minZ;
          const toFar = maxZ - player.z;

          const nearest = Math.min(
            toLeft,
            toRight,
            toNear,
            toFar
          );

          if (nearest === toLeft) {
            normalX = -1;
            normalZ = 0;
          } else if (nearest === toRight) {
            normalX = 1;
            normalZ = 0;
          } else if (nearest === toNear) {
            normalX = 0;
            normalZ = -1;
          } else {
            normalX = 0;
            normalZ = 1;
          }

          penetration = radius + nearest;
        } else {
          if (penetration <= 0) continue;

          normalX /= distance;
          normalZ /= distance;
        }

        if (penetration > bestDepth) {
          bestDepth = penetration;
          bestNormalX = normalX;
          bestNormalZ = normalZ;
        }
      }

      if (bestDepth <= 0) break;

      // Small skin prevents the player from resting exactly
      // on a floating-point boundary and repeatedly re-colliding.
      const correction = bestDepth + 0.001;

      player.x += bestNormalX * correction;
      player.z += bestNormalZ * correction;

      // Remove only velocity directed into the collision face.
      const intoSurface =
        player.velocity.x * bestNormalX +
        player.velocity.z * bestNormalZ;

      if (intoSurface < 0) {
        player.velocity.x -= intoSurface * bestNormalX;
        player.velocity.z -= intoSurface * bestNormalZ;
      }
    }
  };

  const originalResetGame = controller.resetGame;

  controller.resetGame = function (...args) {
    const result = originalResetGame.apply(
      this,
      args
    );

    rebuildSpatialGrid(state, view);
    attachEnemyGrid(state, view);

    return result;
  };

  Object.defineProperty(
    controller,
    "__csFireSpatialInstalled",
    { value: true }
  );

  console.info(
    "CS FIRE: Spatial collision optimization enabled",
    {
      collisionRecords: state.entries.length,
      gridCells: state.grid.size
    }
  );

  return true;
}
