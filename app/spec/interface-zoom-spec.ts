import { nextInterfaceZoom } from '../src/window-event-handler';

describe('nextInterfaceZoom', function () {
  it('steps up and down from the default scale', function () {
    expect(nextInterfaceZoom(1, 0.1)).toBe(1.1);
    expect(nextInterfaceZoom(1, -0.1)).toBe(0.9);
  });

  it("stops at the Scaling slider's limits", function () {
    expect(nextInterfaceZoom(1.4, 0.1)).toBe(1.4);
    expect(nextInterfaceZoom(1.35, 0.1)).toBe(1.4);
    expect(nextInterfaceZoom(0.8, -0.1)).toBe(0.8);
    expect(nextInterfaceZoom(0.85, -0.1)).toBe(0.8);
  });

  it('avoids floating point drift', function () {
    let zoom = 1;
    for (let i = 0; i < 3; i++) zoom = nextInterfaceZoom(zoom, 0.1);
    expect(zoom).toBe(1.3);
  });

  it('never pushes a hand-set value further out of range, nor snaps it back', function () {
    expect(nextInterfaceZoom(2, 0.1)).toBe(2);
    expect(nextInterfaceZoom(2, -0.1)).toBe(1.9);
    expect(nextInterfaceZoom(0.5, -0.1)).toBe(0.5);
    expect(nextInterfaceZoom(0.5, 0.1)).toBe(0.6);
  });

  it('treats a missing value as the default scale', function () {
    expect(nextInterfaceZoom(NaN, 0.1)).toBe(1.1);
  });
});
