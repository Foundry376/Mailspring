import { Drift, Flake, SnowScene, isSnowSeason } from '../lib/snow';

describe('WhatsNew snow', function () {
  it('only snows in December and January', function () {
    expect(isSnowSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isSnowSeason(new Date(2027, 0, 31))).toBe(true);
    expect(isSnowSeason(new Date(2027, 1, 1))).toBe(false);
    expect(isSnowSeason(new Date(2027, 6, 1))).toBe(false);
  });

  describe('Drift', function () {
    it('grows where a flake lands', function () {
      const drift = new Drift(150);
      const [before, beforeFar] = [drift.depthAt(75), drift.depthAt(120)];
      drift.land(75);
      expect(drift.depthAt(75)).toBeGreaterThan(before);
      expect(drift.depthAt(120)).toBe(beforeFar);
    });

    it('stops growing, and stays thin at its ends', function () {
      const drift = new Drift(150);
      for (let i = 0; i < 5000; i++) drift.land(i % 150);
      expect(Math.max(...drift.depths)).not.toBeGreaterThan(8);
      expect(drift.depthAt(75)).toBeGreaterThan(5);
      expect(drift.depthAt(0)).toBe(0);
      expect(drift.depthAt(149)).toBe(0);
    });
  });

  describe('SnowScene', function () {
    const flakeAbove = (near: boolean): Flake => ({
      x: 100,
      y: 90,
      radius: 2,
      speed: 100,
      swayWidth: 0,
      swayRate: 0,
      phase: 0,
      spin: 0,
      opacity: 1,
      near,
    });
    const ledges = () => [
      { ledge: { left: 50, width: 100, top: () => 100 }, drift: new Drift(100) },
    ];

    it('lands near flakes on a ledge and sends them back to the top', function () {
      const scene = new SnowScene(200, 200);
      scene.flakes = [flakeAbove(true)];
      const on = ledges();
      const before = on[0].drift.depthAt(50);
      scene.step(0.2, on);
      expect(on[0].drift.depthAt(50)).toBeGreaterThan(before);
      expect(scene.flakes[0].y).toBeLessThan(0);
    });

    it('lets distant flakes fall behind a ledge', function () {
      const scene = new SnowScene(200, 200);
      scene.flakes = [flakeAbove(false)];
      scene.step(0.2, ledges());
      expect(scene.flakes[0].y).toBe(110);
    });
  });
});
