
const WEAPON_DEFINITIONS = Object.freeze({
  pistol: Object.freeze({
    name: "PISTOL",
    magazine: 12,
    damage: 42,
    fireRate: 0.32,
    range: 48,
    pellets: 1,
    spread: 0
  }),

  rifle: Object.freeze({
    name: "RIFLE",
    magazine: 30,
    damage: 24,
    fireRate: 0.12,
    range: 65,
    pellets: 1,
    spread: 0
  }),

  shotgun: Object.freeze({
    name: "SHOTGUN",
    magazine: 6,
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
    this.damage = definition.damage;
    this.fireRate = definition.fireRate;
    this.range = definition.range;
    this.pellets = definition.pellets;
    this.spread = definition.spread;
  }

  consume(amount = 1) {
    const count = Math.max(1, Math.floor(Number(amount) || 1));

    if (this.ammo < count) {
      return false;
    }

    this.ammo -= count;
    return true;
  }

  addAmmo(amount) {
    const count = Math.max(0, Math.floor(Number(amount) || 0));

    this.ammo += count;
    return this.ammo;
  }

  refill() {
    this.ammo = this.magazine;
    return this.ammo;
  }

  get empty() {
    return this.ammo <= 0;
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
