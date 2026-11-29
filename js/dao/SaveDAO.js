
export default class SaveDAO {
  constructor() {
    this.key = "yudipartment-save-v1";
    this.legacyKey = "night-run-best-time";
  }

  getData() {
    try {
      const raw = localStorage.getItem(this.key);

      if (raw) {
        const data = JSON.parse(raw);

        return {
          version: 1,
          bestTime: Math.max(0, Number(data.bestTime) || 0)
        };
      }

      // Migrate the previous best-time save.
      const legacyBest = Math.max(
        0,
        Number(localStorage.getItem(this.legacyKey)) || 0
      );

      return {
        version: 1,
        bestTime: legacyBest
      };
    } catch (error) {
      console.warn("Save data unavailable:", error);

      return {
        version: 1,
        bestTime: 0
      };
    }
  }

  getBest() {
    return this.getData().bestTime;
  }

  saveBest(seconds) {
    const safeSeconds = Math.max(0, Number(seconds) || 0);
    const best = Math.max(this.getBest(), safeSeconds);

    try {
      localStorage.setItem(
        this.key,
        JSON.stringify({
          version: 1,
          bestTime: best,
          updatedAt: Date.now()
        })
      );
    } catch (error) {
      console.warn("Could not save game data:", error);
    }

    return best;
  }

  clear() {
    try {
      localStorage.removeItem(this.key);
      localStorage.removeItem(this.legacyKey);
    } catch (error) {
      console.warn("Could not clear save data:", error);
    }
  }
}
