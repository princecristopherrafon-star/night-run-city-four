
export default class Player {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = 0;
    this.z = 8;
    this.y = 1.7;
    this.groundY = 0;
    this.velocityY = 0;

    this.velocity = { x: 0, z: 0 };

    this.yaw = 0;
    this.pitch = 0;

    this.stamina = 100;
    this.jumpActive = false;
    this.walkTime = 0;
    this.cameraBob = 0;
  }

  jump(playSound) {
    const feet = this.y - 1.7;

    if (feet > this.groundY + 0.06 || this.jumpActive) {
      return false;
    }

    this.velocityY = 7.3;
    this.jumpActive = true;

    if (typeof playSound === "function") {
      playSound(115, 0.13, 0.12);
    }

    return true;
  }

  update(
    THREE,
    dt,
    joystick,
    sprintHeld,
    config,
    getGroundHeight = null
  ) {
    dt = THREE.MathUtils.clamp(dt, 0, 0.05);

    const inputX = joystick?.x || 0;
    const inputY = joystick?.y || 0;

    const inputLength = Math.hypot(inputX, inputY);
    const moving = inputLength > 0.08;

    const sprinting =
      Boolean(sprintHeld) &&
      this.stamina > 0 &&
      moving;

    const speed = sprinting
      ? config.sprintSpeed
      : config.walkSpeed;

    // Stamina.
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - 24 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + 13 * dt);
    }

    // Camera-relative movement.
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let desiredX =
      forwardX * -inputY +
      rightX * inputX;

    let desiredZ =
      forwardZ * -inputY +
      rightZ * inputX;

    const desiredLength = Math.hypot(desiredX, desiredZ);

    if (desiredLength > 1) {
      desiredX /= desiredLength;
      desiredZ /= desiredLength;
    }

    const inputPower = Math.min(inputLength, 1);

    desiredX *= speed * inputPower;
    desiredZ *= speed * inputPower;

    // Smooth movement response.
    const currentSpeed = Math.hypot(
      this.velocity.x,
      this.velocity.z
    );

    const targetSpeed = Math.hypot(desiredX, desiredZ);

    let response = 11;

    if (targetSpeed < 0.01) {
      response = 13;
    } else if (
      currentSpeed > 0.1 &&
      desiredX * this.velocity.x +
      desiredZ * this.velocity.z < 0
    ) {
      response = 12;
    } else if (sprinting) {
      response = 9;
    }

    const blend = 1 - Math.exp(-response * dt);

    this.velocity.x += (desiredX - this.velocity.x) * blend;
    this.velocity.z += (desiredZ - this.velocity.z) * blend;

    // Apply movement.
    this.x += this.velocity.x * dt;
    this.z += this.velocity.z * dt;

    // Arena boundaries.
    const oldX = this.x;
    const oldZ = this.z;

    this.x = THREE.MathUtils.clamp(this.x, -74, 74);
    this.z = THREE.MathUtils.clamp(this.z, -74, 74);

    if (this.x !== oldX) this.velocity.x = 0;
    if (this.z !== oldZ) this.velocity.z = 0;

    // Ground and ramp detection.
    let targetGroundY = this.groundY;

    if (typeof getGroundHeight === "function") {
      const detected = getGroundHeight(
        this.x,
        this.z,
        this.groundY
      );

      if (Number.isFinite(detected)) {
        targetGroundY = detected;
      }
    }

    this.groundY = targetGroundY;

    // Jump and gravity.
    this.velocityY -= 19 * dt;
    this.y += this.velocityY * dt;

    const feet = this.y - 1.7;

    if (this.velocityY <= 0 && feet <= targetGroundY) {
      this.y = targetGroundY + 1.7;
      this.velocityY = 0;
      this.jumpActive = false;
    }

    // Camera movement bob.
    const actualSpeed = Math.hypot(
      this.velocity.x,
      this.velocity.z
    );

    const movementAmount = THREE.MathUtils.clamp(
      actualSpeed / Math.max(speed, 0.01),
      0,
      1
    );

    if (movementAmount > 0.04) {
      this.walkTime += dt * (sprinting ? 12 : 9);
    }

    const bobTarget = movementAmount > 0.04
      ? Math.sin(this.walkTime) *
        (sprinting ? 0.065 : 0.04) *
        movementAmount
      : 0;

    const bobBlend = 1 - Math.exp(-9 * dt);

    this.cameraBob +=
      (bobTarget - this.cameraBob) * bobBlend;

    return this.cameraBob;
  }
      }
