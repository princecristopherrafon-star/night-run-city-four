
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

    this.velocity = {
      x: 0,
      z: 0
    };

    this.yaw = 0;
    this.pitch = 0;

    this.stamina = 100;
    this.jumpActive = false;
    this.walkTime = 0;
    this.cameraBob = 0;
  }

  jump(sound) {
    const feet = this.y - 1.7;

    if (
      feet <= this.groundY + 0.06 &&
      !this.jumpActive
    ) {
      this.velocityY = 7.3;
      this.jumpActive = true;

      if (sound) {
        sound(115, 0.13, 0.12);
      }

      return true;
    }

    return false;
  }

  update(
    THREE,
    dt,
    joystick,
    sprintHeld,
    config,
    getGroundHeight = null
  ) {
    dt = Math.min(Math.max(dt, 0), 0.05);

    const inputLength = Math.hypot(
      joystick.x,
      joystick.y
    );

    const moving = inputLength > 0.08;

    const sprinting =
      sprintHeld &&
      this.stamina > 0 &&
      moving;

    const speed = sprinting
      ? config.sprintSpeed
      : config.walkSpeed;

    // STAMINA
    if (sprinting) {
      this.stamina = Math.max(
        0,
        this.stamina - 24 * dt
      );
    } else {
      this.stamina = Math.min(
        100,
        this.stamina + 13 * dt
      );
    }

    // CAMERA-RELATIVE MOVEMENT
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let desiredX =
      forwardX * -joystick.y +
      rightX * joystick.x;

    let desiredZ =
      forwardZ * -joystick.y +
      rightZ * joystick.x;

    const desiredLength = Math.hypot(
      desiredX,
      desiredZ
    );

    if (desiredLength > 1) {
      desiredX /= desiredLength;
      desiredZ /= desiredLength;
    }

    // Smooth analog joystick response.
    const inputPower = Math.min(inputLength, 1);

    desiredX *= speed * inputPower;
    desiredZ *= speed * inputPower;

    // MOVEMENT RESPONSE
    const currentSpeed = Math.hypot(
      this.velocity.x,
      this.velocity.z
    );

    const targetSpeed = Math.hypot(
      desiredX,
      desiredZ
    );

    let response;

    if (targetSpeed < 0.01) {
      // Smooth braking when joystick is released.
      response = 13;
    } else if (
      currentSpeed > 0.1 &&
      desiredX * this.velocity.x +
      desiredZ * this.velocity.z < 0
    ) {
      // Slightly stronger response when changing direction.
      response = 12;
    } else {
      response = sprinting ? 9 : 11;
    }

    const blend = 1 - Math.exp(-response * dt);

    this.velocity.x +=
      (desiredX - this.velocity.x) * blend;

    this.velocity.z +=
      (desiredZ - this.velocity.z) * blend;

    // WORLD MOVEMENT
    this.x += this.velocity.x * dt;
    this.z += this.velocity.z * dt;

    // MAP BOUNDARIES
    const previousX = this.x;
    const previousZ = this.z;

    this.x = THREE.MathUtils.clamp(
      this.x,
      -55,
      55
    );

    this.z = THREE.MathUtils.clamp(
      this.z,
      -65,
      65
    );

    if (this.x !== previousX) {
      this.velocity.x = 0;
    }

    if (this.z !== previousZ) {
      this.velocity.z = 0;
    }

    // FLOOR DETECTION
    let targetGroundY = this.groundY;

    if (typeof getGroundHeight === "function") {
      const detectedHeight = getGroundHeight(
        this.x,
        this.z,
        this.groundY
      );

      if (Number.isFinite(detectedHeight)) {
        targetGroundY = detectedHeight;
      }
    }

    this.groundY = targetGroundY;

    // JUMP AND GRAVITY
    this.velocityY -= 19 * dt;
    this.y += this.velocityY * dt;

    const playerFeet = this.y - 1.7;

    if (
      this.velocityY <= 0 &&
      playerFeet <= targetGroundY
    ) {
      this.y = targetGroundY + 1.7;
      this.velocityY = 0;
      this.jumpActive = false;
    }

    // NATURAL CAMERA BOB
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
      this.walkTime +=
        dt * (sprinting ? 12 : 9);
    }

    const bobTarget =
      movementAmount > 0.04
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
