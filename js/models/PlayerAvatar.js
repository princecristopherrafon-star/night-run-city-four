export const PLAYER_MODELS = [
  {
    name: "GHILLIE SNIPER",
    file: "./js/models/GhillieSnipper.glb",
    jumpAnimation: "special",
    specialAction: "jump"
  },
  {
    name: "ASSAULT TEAM LEADER",
    file: "./js/models/AssaultTeamLeader.glb",
    jumpAnimation: null,
    specialAction: "cheer"
  },
  {
    name: "CONVICT COMMANDO",
    file: "./js/models/ConvictCommando.glb",
    jumpAnimation: null,
    specialAction: "cheer"
  },
  {
    name: "BLACK OPS OPERATOR",
    file: "./js/models/BlackOpsOperator.glb",
    jumpAnimation: null,
    specialAction: "shield block"
  }
];

export default class PlayerAvatar {
  constructor(THREE, scene, player) {
    this.THREE = THREE;
    this.scene = scene;
    this.player = player;

    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.model = null;
    this.mixer = null;
    this.actions = {};

    this.currentAction = null;
    this.currentActionName = "";

    this.characterIndex = 0;
    this.loadToken = 0;
    this.disposed = false;

    this.movementState = "idle";
    this.lastYaw = 0;

    // Defer the default load by one microtask.
    // GameView and the lobby preview can request the selected
    // character immediately after construction. If they do,
    // skip the default load so the model is fetched only once.
    Promise.resolve().then(() => {
      if (!this.disposed && this.loadToken === 0) {
        this.setCharacter(0);
      }
    });
  }

  setCharacter(index = 0) {
    this.ready = this.loadCharacter(index);
    return this.ready;
  }

  async loadCharacter(index = 0) {
    if (this.disposed) return;

    const safeIndex =
      Math.abs(Number(index) || 0) %
      PLAYER_MODELS.length;

    this.characterIndex = safeIndex;

    const token = ++this.loadToken;
    const character = PLAYER_MODELS[safeIndex];

    try {
      const { GLTFLoader } = await import(
        "three/addons/loaders/GLTFLoader.js"
      );

      if (this.disposed || token !== this.loadToken) {
        return;
      }

      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(character.file);

      if (this.disposed || token !== this.loadToken) {
        return;
      }

      const model = gltf.scene;

      model.traverse(child => {
        if (!child.isMesh) return;

        child.castShadow = false;
        child.receiveShadow = false;
      });

      // Normalize character height to match player physics.
      model.updateMatrixWorld(true);

      const originalBox =
        new this.THREE.Box3().setFromObject(model);

      const originalSize =
        new this.THREE.Vector3();

      originalBox.getSize(originalSize);

      if (originalSize.y > 0.001) {
        const PLAYER_BODY_HEIGHT = 1.8;
        const scale = PLAYER_BODY_HEIGHT / originalSize.y;
        model.scale.setScalar(scale);
      }

      // Center the model and place its feet at ground level.
      model.updateMatrixWorld(true);

      const box =
        new this.THREE.Box3().setFromObject(model);

      const center =
        new this.THREE.Vector3();

      box.getCenter(center);

      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= box.min.y;

      // Remove previous character safely.
      this.removeCurrentModel();

      this.model = model;
      this.group.add(model);

      // Prepare the exact named GLB animations.
      this.mixer = null;
      this.actions = {};
      this.currentAction = null;
      this.currentActionName = "";

      if (gltf.animations?.length) {
        this.mixer =
          new this.THREE.AnimationMixer(model);

        for (const clip of gltf.animations) {
          const name =
            (clip.name || "animation").toLowerCase();

          this.actions[name] =
            this.mixer.clipAction(clip);
        }

        this.playAnimation("idle", 0.15);
      }

      console.info(
        "CS FIRE: Player character loaded",
        character.name,
        gltf.animations?.map(clip => clip.name) || []
      );

    } catch (error) {
      if (this.disposed || token !== this.loadToken) {
        return;
      }

      console.error(
        "CS FIRE: Player character failed to load:",
        character.file,
        error
      );
    }
  }

  removeCurrentModel() {
    if (!this.model) return;

    this.group.remove(this.model);

    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }

    this.model.traverse(object => {
      if (!object.isMesh) return;

      object.geometry?.dispose();

      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];

      for (const material of materials) {
        material?.dispose?.();
      }
    });

    this.model = null;
    this.actions = {};
    this.currentAction = null;
    this.currentActionName = "";
  }

  findAnimation(name) {
    const key = String(name || "").toLowerCase();

    if (this.actions[key]) {
      return this.actions[key];
    }

    const found = Object.keys(this.actions).find(
      actionName => actionName.includes(key)
    );

    return found ? this.actions[found] : null;
  }

  playAnimation(name, fade = 0.2, loop = true) {
    if (!this.mixer || this.disposed) {
      return false;
    }

    const action = this.findAnimation(name);

    if (!action) return false;

    if (
      this.currentAction === action &&
      action.isRunning()
    ) {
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
      loop
        ? this.THREE.LoopRepeat
        : this.THREE.LoopOnce,
      loop ? Infinity : 1
    );

    action.clampWhenFinished = !loop;
    action.fadeIn(fade);
    action.play();

    this.currentAction = action;
    this.currentActionName =
      String(name).toLowerCase();

    return true;
  }

  playSpecial() {
    const character = PLAYER_MODELS[this.characterIndex];

    if (!character) return false;

    return this.playAnimation(
      "special",
      0.15,
      false
    );
  }

  playJumpAnimation() {
    const character = PLAYER_MODELS[this.characterIndex];

    if (!character) return false;

    if (character.jumpAnimation) {
      return this.playAnimation(
        character.jumpAnimation,
        0.12,
        false
      );
    }

    return this.playAnimation(
      "jump",
      0.12,
      false
    );
  }

  update(dt) {
    if (this.disposed || !this.player) return;

    const player = this.player;

    // Follow actual player movement.
    this.group.position.set(
      player.x,
      player.y - 1.7,
      player.z
    );

    // Player movement faces -Z when yaw is zero.
    // Gobkit characters face +Z by default.
    this.group.rotation.y =
      (player.yaw || 0) + Math.PI;

    if (this.mixer) {
      this.mixer.update(dt);
    }

    const speed = Math.hypot(
      player.velocity?.x || 0,
      player.velocity?.z || 0
    );

    let nextState = "idle";

    if (player.jumpActive) {
      nextState = "jump";
    } else if (speed > 12) {
      nextState = "run";
    } else if (speed > 0.5) {
      nextState = "walk";
    }

    if (nextState !== this.movementState) {
      this.movementState = nextState;

      if (nextState === "jump") {
        const played = this.playJumpAnimation();

        if (!played) {
          this.playAnimation("idle", 0.18);
        }

      } else {
        const played = this.playAnimation(
          nextState,
          0.18
        );

        if (!played && nextState === "run") {
          this.playAnimation("walk", 0.18);
        } else if (!played && nextState === "walk") {
          this.playAnimation("run", 0.18);
        } else if (!played && nextState === "idle") {
          this.playAnimation("walk", 0.18);
        }
      }
    }
  }

  getCharacterName() {
    return PLAYER_MODELS[this.characterIndex]?.name || "";
  }

  dispose() {
    if (this.disposed) return;

    this.disposed = true;
    this.loadToken++;

    this.removeCurrentModel();

    this.scene.remove(this.group);
  }
  }
