
import Enemy from "./models/Enemy.js";

const CELL_SIZE = 8;
const MAX_QUERY_ID = 1000000000;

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

      // Reduce GPU pixel workload below 48 FPS.
      if (averageDelta > 1 / 48) {
        nextScale = Math.max(
          minimumScale,
          renderScale - 0.1
        );
      }

      // Restore quality only after stable performance.
      else if (averageDelta < 1 / 58) {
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
              (1 / Math.max(averageDelta, 0.001)).toFixed(1)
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
  installAdaptiveResolution(view);

  controller._csFireSpatialState = state;
  controller._csFireCollisionScratch = [];

  const originalResolveCollision =
    controller.resolveCollision;

  controller.resolveCollision = function () {
    if (!state.entries.length) {
      return originalResolveCollision.call(this);
    }

    const candidates =
      this._csFireCollisionScratch;

    queryNearbyEntries(
      state,
      this.player.x,
      this.player.z,
      1.5,
      candidates
    );

    const radius = 0.45;

    const playerFeet = this.player.y - 1.7;
    const playerHead = this.player.y + 0.1;

    for (const entry of candidates) {
      if (
        playerFeet >= entry.top ||
        playerHead <= entry.bottom
      ) {
        continue;
      }

      const dx = this.player.x - entry.x;
      const dz = this.player.z - entry.z;

      if (
        Math.abs(dx) >= entry.halfW + radius ||
        Math.abs(dz) >= entry.halfD + radius
      ) {
        continue;
      }

      const overlapX =
        entry.halfW + radius - Math.abs(dx);

      const overlapZ =
        entry.halfD + radius - Math.abs(dz);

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
          
