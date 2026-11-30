
const PLAYER_MODELS = [
  {
    name: "GHILLIE SNIPER",
    file: "./js/models/GhillieSniper.glb"
  },
  {
    name: "ASSAULT TEAM LEADER",
    file: "./js/models/AssaultTeamLeader.glb"
  },
  {
    name: "CONVICT COMMANDO",
    file: "./js/models/ConvictCommando.glb"
  },
  {
    name: "BLACK OPS OPERATOR",
    file: "./js/models/BlackOpsOperator.glb"
  }
];

export default class PlayerAvatar {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;

    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.currentAction = null;
    this.currentActionName = "";

    this.selectedIndex = 0;
    this.loadToken = 0;
    this.disposed = false;

    this.moving = false;
    this.running = false;
    this.airborne = false;

    this.loadCharacter(0);
  }

  getCharacters() {
    return PLAYER_MODELS.map(character => ({
      name: character.name,
      file: character.file
    }));
  }

  getSelectedCharacter() {
    return PLAYER_MODELS[this.selectedIndex];
  }

  async loadCharacter(index = 0) {
    if (this.disposed) return;

    const safeIndex =
      (index + PLAYER_MODELS.length) %
      PLAYER_MODELS.length;

    const token = ++this.loadToken;
    const character = PLAYER_MODELS[safeIndex];

    this.selectedIndex = safeIndex;

    try {
      const { GLTFLoader } = await import(
        "three/addons/loaders/GLTFLoader.js"
      );

      if (
        this.disposed ||
        token !== this.loadToken
      ) {
        return;
      }

      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(
        character.file
      );

      if (
        this.disposed ||
        token !== this.loadToken
      ) {
        return;
      }

      const model = gltf.scene;

      model.traverse(child => {
        if (!child.isMesh) return;

        child.castShadow = false;
        child.receiveShadow = false;

        if (child.material) {
          const materials = Array.isArray(
            child.material
          )
            ? child.material
            : [child.material];

          for (const material of materials) {
            material.side = this.THREE.FrontSide;
          }
        }
      });

      model.updateMatrixWorld(true);

      const bounds = new this.THREE.Box3()
        .setFromObject(model);

      const size = new this.THREE.Vector3();

      bounds.getSize(size);

      if (size.y > 0.001) {
        const scale = 2.7 / size.y;
        model.scale.setScalar(scale);
      }

      model.updateMatrixWorld(true);

      const normalizedBounds =
        new this.THREE.Box3()
          .setFromObject(model);

      const center =
        new this.THREE.Vector3();

      normalizedBounds.getCenter(center);

      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= normalizedBounds.min.y;

      this.removeCurrentModel();

      this.model = model;
      this.group.add(model);

      this.mixer = null;
      this.actions = {};
      this.currentAction = null;
      this.currentActionName = "";

      if (gltf.animations?.length) {
        this.mixer =
          new this.THREE.AnimationMixer(model);

        for (const clip of gltf.animations) {
          const name = (
            clip.name || "animation"
          ).toLowerCase();

          this.actions[name] =
            this.mixer.clipAction(clip);
        }

        this.playAnimation("idle");
      }

      console.info(
        "CS FIRE: Player character loaded",
        character.name,
        gltf.animations?.map(
          clip => clip.name
        ) || []
      );

    } catch (error) {
      if (
        this.disposed ||
        token !== this.loadToken
      ) {
        return;
      }

      console.error(
        "CS FIRE: Player model failed to load:",
        character.file,
        error
      );
    }
  }

  findAnimation(type) {
    const keys = Object.keys(this.actions);

    const aliases = {
      idle: ["idle", "stand", "breath"],
      walk: ["walk", "walking"],
      run: ["run", "running", "sprint"],
      jump: ["jump", "fall", "air"],
      shoot: ["shoot", "fire", "attack"],
      reload: ["reload"]
    };

    const matches = aliases[type] || [type];

    for (const match of matches) {
      const found = keys.find(key =>
        key.includes(match)
      );

      if (found) return this.actions[found];
    }

    return null;
  }

  playAnimation(type, fade = 0.18) {
    if (!this.mixer) return false;

    const action = this.findAnimation(type);

    if (!action) return false;

    if (this.currentAction === action) {
      return true;
    }

    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    action.setEffectiveTimeScale(1);
    action.fadeIn(fade);
    action.play();

    if (this.currentAction) {
      this.currentAction.fadeOut(fade);
    }

    this.currentAction = action;
    this.currentActionName = type;

    return true;
  }

  update(player, dt) {
    if (!player || this.disposed) return;

    this.group.position.set(
      player.x,
      player.groundY || 0,
      player.z
    );

    this.group.rotation.y =
      (player.yaw || 0) + Math.PI;

    const horizontalSpeed = Math.hypot(
      player.velocity?.x || 0,
      player.velocity?.z || 0
    );

    this.moving = horizontalSpeed > 0.35;
    this.running = this.moving &&
      horizontalSpeed > 11;

    this.airborne = Boolean(
      player.jumpActive
    );

    if (this.airborne) {
      this.playAnimation("jump");
    } else if (this.running) {
      this.playAnimation("run");
    } else if (this.moving) {
      this.playAnimation("walk");
    } else {
      this.playAnimation("idle");
    }

    if (this.mixer) {
      this.mixer.update(dt);
    }
  }

  removeCurrentModel() {
    if (!this.model) return;

    this.group.remove(this.model);

    this.model.traverse(object => {
      if (object.geometry) {
        object.geometry.dispose();
      }

      if (object.material) {
        const materials = Array.isArray(
          object.material
        )
          ? object.material
          : [object.material];

        for (const material of materials) {
          material.dispose?.();
        }
      }
    });

    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.currentAction = null;
  }

  dispose() {
    if (this.disposed) return;

    this.disposed = true;
    this.loadToken++;

    this.removeCurrentModel();

    if (this.group && this.scene) {
      this.scene.remove(this.group);
    }
  }
        }

