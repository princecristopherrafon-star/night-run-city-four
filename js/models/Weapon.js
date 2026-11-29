const WEAPON_DEFINITIONS = Object.freeze({
  pistol: Object.freeze({
    name: "PISTOL",
    magazine: 10,
    reserve: 30,
    maxReserve: 120,
    damage: 42,
    fireRate: 0.32,
    range: 48,
    pellets: 1,
    spread: 0
  }),

  rifle: Object.freeze({
    name: "RIFLE",
    magazine: 30,
    reserve: 90,
    maxReserve: 240,
    damage: 24,
    fireRate: 0.12,
    range: 65,
    pellets: 1,
    spread: 0
  }),

  shotgun: Object.freeze({
    name: "SHOTGUN",
    magazine: 6,
    reserve: 24,
    maxReserve: 72,
    damage: 19,
    fireRate: 0.78,
    range: 32,
    pellets: 6,
    spread: 0.075
  })
});

export default class Weapon {
  constructor(type) {
    const definition = WEAPON_DEFINITIONS[type];

    if (!definition) {
      throw new Error(`Unknown weapon type: ${type}`);
    }

    this.type = type;
    this.name = definition.name;

    this.magazine = definition.magazine;
    this.ammo = definition.magazine;

    this.reserveAmmo = definition.reserve;
    this.maxReserve = definition.maxReserve;

    this.damage = definition.damage;
    this.fireRate = definition.fireRate;
    this.range = definition.range;
    this.pellets = definition.pellets;
    this.spread = definition.spread;

    this.reloading = false;
  }

  consume(amount = 1) {
    const count = Math.max(
      1,
      Math.floor(Number(amount) || 1)
    );

    if (this.ammo < count) {
      return false;
    }

    this.ammo -= count;

    return true;
  }

  addAmmo(amount) {
    const count = Math.max(
      0,
      Math.floor(Number(amount) || 0)
    );

    const previous = this.reserveAmmo;

    this.reserveAmmo = Math.min(
      this.maxReserve,
      this.reserveAmmo + count
    );

    return this.reserveAmmo - previous;
  }

  reload() {
    if (this.reloading) {
      return 0;
    }

    if (
      this.ammo >= this.magazine ||
      this.reserveAmmo <= 0
    ) {
      return 0;
    }

    const needed = this.magazine - this.ammo;

    const transferred = Math.min(
      needed,
      this.reserveAmmo
    );

    this.ammo += transferred;
    this.reserveAmmo -= transferred;

    return transferred;
  }

  refill() {
    return this.reload();
  }

  get empty() {
    return this.ammo <= 0;
  }

  get reserveEmpty() {
    return this.reserveAmmo <= 0;
  }

  get totalAmmo() {
    return this.ammo + this.reserveAmmo;
  }

  get full() {
    return this.ammo >= this.magazine;
  }

  get canReload() {
    return (
      !this.full &&
      this.reserveAmmo > 0 &&
      !this.reloading
    );
  }

  static getDefinitions() {
    return WEAPON_DEFINITIONS;
  }

  static isValidType(type) {
    return Object.prototype.hasOwnProperty.call(
      WEAPON_DEFINITIONS,
      type
    );
  }
  }
