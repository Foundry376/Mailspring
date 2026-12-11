/** The snow's motion and how it piles up, with no drawing or DOM, so it can be tested. */

/** An edge that catches snow, in canvas CSS pixels. */
export interface Ledge {
  left: number;
  width: number;
  /** The edge's y at `x` pixels from its left. */
  top: (x: number) => number;
}

export interface Flake {
  x: number;
  y: number;
  radius: number;
  speed: number;
  swayWidth: number;
  swayRate: number;
  phase: number;
  spin: number;
  opacity: number;
  /** Distant flakes fall behind everything; near ones land on ledges. */
  near: boolean;
}

const FLAKE_COUNT = 110;
const MAX_DEPTH = 8;
const INITIAL_DEPTH = 0.35;
const EDGE_TAPER = 22;
// Pixels of drift one flake adds. Far more than its own area, so drifts build while someone reads.
const FLAKE_AREA = 34;
const CLUMP_RADIUS = 16;

const between = (min: number, max: number) => min + Math.random() * (max - min);

/** December and January. People keep updating into the release for long after it ships. */
export function isSnowSeason(date = new Date()) {
  return date.getMonth() === 11 || date.getMonth() === 0;
}

/** The snow lying on one ledge: a depth for each pixel along it. */
export class Drift {
  depths: Float32Array;
  _limits: Float32Array;

  constructor(width: number) {
    const size = Math.max(1, Math.round(width));
    const phase = between(0, Math.PI * 2);
    // Drifts thin out toward their ends and are slightly uneven in between.
    this._limits = Float32Array.from({ length: size }, (_, x) => {
      const fromEnd = Math.min(x, size - 1 - x) / Math.min(EDGE_TAPER, size / 2);
      const taper = Math.sin((Math.min(1, fromEnd) * Math.PI) / 2);
      const uneven = 0.82 + 0.12 * Math.sin(x / 17 + phase) + 0.06 * Math.sin(x / 6.5 + phase * 2);
      return MAX_DEPTH * taper * uneven;
    });
    this.depths = this._limits.map((limit) => limit * INITIAL_DEPTH);
  }

  depthAt(x: number) {
    return this.depths[Math.round(x)] || 0;
  }

  /** Adds a flake as a rounded clump. Snow past the drift's limit is lost, as if it slid off. */
  land(x: number) {
    const peak = FLAKE_AREA / CLUMP_RADIUS;
    const from = Math.max(0, Math.ceil(x - CLUMP_RADIUS));
    const to = Math.min(this.depths.length - 1, Math.floor(x + CLUMP_RADIUS));
    for (let i = from; i <= to; i++) {
      const clump = (peak * (1 + Math.cos(((i - x) / CLUMP_RADIUS) * Math.PI))) / 2;
      // Deep spots take less, which levels the drift instead of growing spikes.
      const room = 1 - this.depths[i] / (this._limits[i] || 1);
      this.depths[i] = Math.min(this._limits[i], this.depths[i] + clump * Math.max(0, room));
    }
  }
}

export class SnowScene {
  flakes: Flake[];

  constructor(
    public width: number,
    public height: number
  ) {
    // Starts mid-snowfall, not with an empty sky.
    this.flakes = Array.from({ length: FLAKE_COUNT }, (_, i) => ({
      ...this._newFlake(i % 5 < 3),
      y: between(0, height),
    }));
  }

  _newFlake(near: boolean): Flake {
    const size = Math.random();
    return {
      x: between(0, this.width),
      y: -8,
      radius: near ? 1.3 + size * size * 3.2 : between(0.7, 1.4),
      speed: near ? 24 + size * 22 : between(11, 19),
      swayWidth: between(3, 11),
      swayRate: between(0.4, 1.1),
      phase: between(0, Math.PI * 2),
      spin: between(-0.5, 0.5),
      opacity: near ? between(0.75, 1) : between(0.4, 0.65),
      near,
    };
  }

  step(seconds: number, ledges: { ledge: Ledge; drift: Drift }[]) {
    this.flakes = this.flakes.map((flake) => {
      const previousY = flake.y;
      flake.y += flake.speed * seconds;
      flake.phase += flake.swayRate * seconds;
      flake.x += Math.cos(flake.phase) * flake.swayWidth * flake.swayRate * seconds;

      if (flake.near) {
        for (const { ledge, drift } of ledges) {
          const x = flake.x - ledge.left;
          if (x < 0 || x > ledge.width) continue;
          const surface = ledge.top(x) - drift.depthAt(x);
          // Starting above the surface is what makes it a landing; flakes may also drift in from
          // the side, below it, and those pass behind.
          if (previousY <= surface && flake.y >= surface) {
            drift.land(x);
            return this._newFlake(true);
          }
        }
      }
      return flake.y > this.height + 8 ? this._newFlake(flake.near) : flake;
    });
  }
}
