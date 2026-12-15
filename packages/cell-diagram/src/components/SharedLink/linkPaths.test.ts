import {
  gatewayCurvePath,
  outboundCurvePath,
  roundedPolylinePath,
  snapToCircle,
} from './linkPaths';

const numbers = (path: string) =>
  path.replace(/[A-Z]/g, ' ').trim().split(/\s+/).map(Number);

describe('roundedPolylinePath', () => {
  it('draws straight segments with a rounded corner at each bend', () => {
    const path = roundedPolylinePath([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    expect(path).toBe('M 0 0 L 86 0 Q 100 0 100 14 L 100 100');
  });

  it('uses smaller corners on short segments', () => {
    const path = roundedPolylinePath([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 100 },
    ]);
    expect(path).toBe('M 0 0 L 5 0 Q 10 0 10 5 L 10 100');
  });

  it('keeps sharp corners when a segment is too short to round', () => {
    const path = roundedPolylinePath([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 50 },
    ]);
    expect(path).toBe('M 0 0 L 1 0 L 1 50');
  });
});

describe('snapToCircle', () => {
  const circle = { x: 100, y: 100, r: 40 };

  it('moves a centred end onto the left or right border', () => {
    expect(snapToCircle({ x: 0, y: 100 }, circle, -1)).toEqual({
      x: 60,
      y: 100,
    });
    expect(snapToCircle({ x: 300, y: 100 }, circle, 1)).toEqual({
      x: 140,
      y: 100,
    });
  });

  it('keeps the height of an end above or below the centre', () => {
    const p = snapToCircle({ x: 300, y: 124 }, circle, 1);
    expect(p.y).toBe(124);
    expect(Math.hypot(p.x - circle.x, p.y - circle.y)).toBeCloseTo(40);
  });

  it('clamps ends that are outside the circle height', () => {
    const p = snapToCircle({ x: 300, y: 500 }, circle, 1);
    expect(p.y).toBe(138);
    expect(p.x).toBeGreaterThan(circle.x);
  });
});

describe('gatewayCurvePath', () => {
  const circle = { x: 300, y: 400, r: 40 };

  it('brings a north line into the top centre of the circle', () => {
    const [ax, ay, c1x, , , , bx, by] = numbers(
      gatewayCurvePath({ x: 500, y: 0 }, circle, true, false),
    );
    expect([ax, ay]).toEqual([500, 0]);
    expect(c1x).toBe(500); // leaves the gateway straight down
    expect([bx, by]).toEqual([300, 360]);
  });

  it('brings a west line into the left centre of the circle', () => {
    const [, , , c1y, , c2y, bx, by] = numbers(
      gatewayCurvePath({ x: 0, y: 200 }, circle, false, false),
    );
    expect(c1y).toBe(200); // leaves the gateway to the right
    expect(c2y).toBe(400); // enters from the left
    expect([bx, by]).toEqual([260, 400]);
  });

  it('ends a blocked north line on the side facing the gateway', () => {
    const [, , , , , , bx, by] = numbers(
      gatewayCurvePath({ x: 500, y: 0 }, circle, true, true),
    );
    expect(Math.hypot(bx - circle.x, by - circle.y)).toBeCloseTo(40);
    expect(bx).toBeGreaterThan(circle.x);
    expect(by).toBeLessThan(circle.y);
  });
});

describe('outboundCurvePath', () => {
  const circle = { x: 100, y: 100, r: 40 };

  it('leaves at the right centre towards an east dot', () => {
    const [ax, ay, , , , , bx, by] = numbers(
      outboundCurvePath(circle, 180, { x: 600, y: 300 }, true),
    );
    expect([ax, ay]).toEqual([140, 100]);
    expect([bx, by]).toEqual([600, 300]);
  });

  it('leaves below the label towards a south dot', () => {
    const [ax, ay, , , , , bx, by] = numbers(
      outboundCurvePath(circle, 180, { x: 300, y: 700 }, false),
    );
    expect([ax, ay]).toEqual([100, 180]);
    expect([bx, by]).toEqual([300, 700]);
  });
});
