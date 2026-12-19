import { Circle } from '../../resources/Elk/nodeGeometry';

// SVG path builders for links laid out by ELK. All points are in model units.

export interface XY {
  x: number;
  y: number;
}

const CORNER_RADIUS = 14;

/** Orthogonal route through `points`, with rounded corners. */
export function roundedPolylinePath(
  points: XY[],
  radius = CORNER_RADIUS,
): string {
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 1) {
      d += ` L ${b.x} ${b.y}`;
      continue;
    }
    const p1 = {
      x: b.x + ((a.x - b.x) * r) / l1,
      y: b.y + ((a.y - b.y) * r) / l1,
    };
    const p2 = {
      x: b.x + ((c.x - b.x) * r) / l2,
      y: b.y + ((c.y - b.y) * r) / l2,
    };
    d += ` L ${p1.x} ${p1.y} Q ${b.x} ${b.y} ${p2.x} ${p2.y}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

/**
 * Moves the end of a route that leaves or enters a circle sideways along its
 * horizontal segment until it sits on the circle border. `side` is 1 for the
 * right side, -1 for the left side. Ends spread above and below the centre
 * meet the border closer to the middle of the circle.
 */
export function snapToCircle(point: XY, circle: Circle, side: 1 | -1): XY {
  const limit = circle.r * 0.95;
  const dy = Math.max(-limit, Math.min(limit, point.y - circle.y));
  return {
    x: circle.x + side * Math.sqrt(circle.r * circle.r - dy * dy),
    y: circle.y + dy,
  };
}

/**
 * Curve from an ingress gateway into a component. North lines leave the
 * gateway downwards and end at the top centre of the circle; west lines leave
 * to the right and end at the left centre. When another component sits right
 * above the target, a north line ends on the side of the circle that faces
 * it instead, so it neither passes through that component nor hooks around
 * the target.
 */
export function gatewayCurvePath(
  gateway: XY,
  circle: Circle,
  fromTop: boolean,
  blockedFromAbove: boolean,
): string {
  const a = gateway;
  const c = circle;
  const out = Math.max(
    80,
    (fromTop ? Math.abs(c.y - a.y) : Math.abs(c.x - a.x)) * 0.5,
  );
  const c1 = fromTop ? { x: a.x, y: a.y + out } : { x: a.x + out, y: a.y };
  let b: XY;
  let c2: XY;
  if (!fromTop) {
    b = { x: c.x - c.r, y: c.y };
    c2 = { x: b.x - Math.max(60, Math.min(220, (b.x - a.x) * 0.4)), y: b.y };
  } else if (!blockedFromAbove) {
    b = { x: c.x, y: c.y - c.r };
    c2 = { x: b.x, y: b.y - Math.max(60, Math.min(220, (b.y - a.y) * 0.4)) };
  } else {
    const vx = c1.x - c.x;
    const vy = c1.y - c.y;
    const len = Math.hypot(vx, vy) || 1;
    const pull = Math.min(160, Math.hypot(c.x - a.x, c.y - a.y) * 0.35);
    b = { x: c.x + (vx / len) * c.r, y: c.y + (vy / len) * c.r };
    c2 = {
      x: c.x + (vx / len) * (c.r + pull),
      y: c.y + (vy / len) * (c.r + pull),
    };
  }
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`;
}

/**
 * Curve from a component to a cell boundary dot. East dots (calls to other
 * projects) are reached from the left, leaving the circle at its right
 * centre. South dots (connectors) are reached from above, leaving the node
 * below its label.
 */
export function outboundCurvePath(
  circle: Circle,
  nodeBottom: number,
  dot: XY,
  toEast: boolean,
): string {
  const b = dot;
  if (toEast) {
    const a = { x: circle.x + circle.r, y: circle.y };
    const pull = Math.max(60, Math.abs(b.x - a.x) * 0.45);
    return `M ${a.x} ${a.y} C ${a.x + pull} ${a.y} ${b.x - pull} ${b.y} ${
      b.x
    } ${b.y}`;
  }
  const a = { x: circle.x, y: nodeBottom };
  const pull = Math.max(60, Math.abs(b.y - a.y) * 0.45);
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + pull} ${b.x} ${b.y - pull} ${b.x} ${
    b.y
  }`;
}
