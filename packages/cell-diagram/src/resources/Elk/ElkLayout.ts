import type {
  ELK,
  ElkExtendedEdge,
  ElkNode,
  ElkPort,
  LayoutOptions,
} from 'elkjs/lib/elk.bundled.js';
import { Point } from '@projectstorm/geometry';
import { NodeModel } from '@projectstorm/react-diagrams';
import { LinkStyle, ProjectDiagramData } from '../../types';
import { COMPONENT_NODE, EMPTY_NODE } from '../constants';
import { EmptyModel } from '../../components/Cell/EmptyNode/EmptyModel';
import { CellBounds } from '../../components/Cell/CellNode/CellModel';
import { isRenderInsideCell } from '../../utils/projectUtils';
import { SharedLinkModel } from '../../components/SharedLink/SharedLink';
import {
  COMPONENT_BOX,
  COMPONENT_RADIUS,
  DATASTORE_BOX,
  DATASTORE_RADIUS,
  nodeBox,
} from './nodeGeometry';

// Lays out the inside of a project cell with the ELK "layered" algorithm.
// The cell is an ELK node whose ports are the cell gateways (north, west) and
// boundary dots (east, south), so ELK knows where lines enter and leave.
// ELK places the nodes and routes the lines between components; the lines to
// and from the cell boundary are drawn as curves by SharedLinkModel.

export interface ElkLayoutOptions {
  linkStyle?: LinkStyle;
}

export interface ElkLayoutResult {
  /** Width of the octagon cell that holds the content. */
  cellWidth: number;
  /** Centre of that octagon cell, in model coordinates. */
  cellCenter: { x: number; y: number };
  /** Routed points per link id, in model coordinates. */
  routes: Map<string, Point[]>;
}

const NODE_PADDING = 2;
const BASE_SPACING: LayoutOptions = {
  'elk.spacing.nodeNode': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': '90',
  'elk.spacing.labelNode': '4',
  'elk.spacing.edgeNode': '24',
  'elk.spacing.edgeEdge': '14',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
};
const CELL_MARGIN = 70;

let elkInstance: Promise<ELK> | undefined;

// elkjs is large, so it is loaded on first use instead of with the package.
// A failed load is not kept, so the next draw tries again.
export function getElk(
  load: () => Promise<{ default: new () => ELK }> = () =>
    import('elkjs/lib/elk.bundled.js'),
): Promise<ELK> {
  if (!elkInstance) {
    elkInstance = load()
      .then(({ default: ElkConstructor }) => new ElkConstructor())
      .catch(error => {
        elkInstance = undefined;
        throw error;
      });
  }
  return elkInstance;
}

function radius(node: NodeModel) {
  return node.getType() === COMPONENT_NODE
    ? COMPONENT_RADIUS
    : DATASTORE_RADIUS;
}

function defaultBox(node: NodeModel) {
  return node.getType() === COMPONENT_NODE ? COMPONENT_BOX : DATASTORE_BOX;
}

/** Line width the traffic overlay draws for a link, or 0 for a plain line. */
function trafficWidth(link: SharedLinkModel, maxCount: number): number {
  const count = (link.observations ?? []).reduce(
    (sum, o) => sum + o.requestCount,
    0,
  );
  return count > 0 && maxCount > 0
    ? link.scaleValueToLinkWidth(count, 0, maxCount)
    : 0;
}

export async function elkLayoutProject(
  data: ProjectDiagramData,
  { linkStyle = 'separate' }: ElkLayoutOptions = {},
): Promise<ElkLayoutResult> {
  const separate = linkStyle === 'separate';
  const inside = new Map<string, NodeModel>();
  [
    ...data.nodes.componentNodes.values(),
    ...data.nodes.connectionNodes.values(),
  ]
    .filter(n => isRenderInsideCell(n))
    .forEach(n => inside.set(n.getID(), n as NodeModel));

  // Separate lines: the ELK node is only the circle, so ports spread along
  // its sides, and the label below is an ELK label that lines keep clear of.
  // Shared lines: the ELK node is the whole widget with one fixed input and
  // one fixed output port at the height of the circle centre.
  const offsets = new Map<string, { dx: number; dy: number }>();
  const children: ElkNode[] = [...inside.values()].map((n): ElkNode => {
    const box = defaultBox(n);
    const r = radius(n);
    const cy = NODE_PADDING + r;
    if (separate) {
      offsets.set(n.getID(), { dx: box.width / 2 - r, dy: NODE_PADDING });
      return {
        id: n.getID(),
        width: r * 2,
        height: r * 2,
        labels: [
          {
            text: n.getID(),
            width: box.width - 4,
            height: box.height - cy - r,
          },
        ],
        layoutOptions: {
          'elk.portConstraints': 'FIXED_SIDE',
          'elk.nodeLabels.placement': 'OUTSIDE V_BOTTOM H_CENTER',
        },
        ports: [],
      };
    }
    offsets.set(n.getID(), { dx: 0, dy: 0 });
    return {
      id: n.getID(),
      width: box.width,
      height: box.height,
      layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
      ports: [
        {
          id: `${n.getID()}#in`,
          x: 0,
          y: cy,
          width: 0,
          height: 0,
          layoutOptions: { 'elk.port.side': 'WEST' },
        },
        {
          id: `${n.getID()}#out`,
          x: box.width,
          y: cy,
          width: 0,
          height: 0,
          layoutOptions: { 'elk.port.side': 'EAST' },
        },
      ],
    };
  });
  const childById = new Map(children.map(c => [c.id, c]));
  let portCount = 0;
  const nodePort = (nodeId: string, role: 'in' | 'out', thick: number) => {
    if (!separate) return `${nodeId}#${role}`;
    const id = `${nodeId}#${role}${portCount++}`;
    // a port as tall as its line keeps thick traffic lines apart at the node
    childById.get(nodeId)!.ports!.push({
      id,
      width: 0,
      height: thick,
      layoutOptions: { 'elk.port.side': role === 'in' ? 'WEST' : 'EAST' },
    });
    return id;
  };

  // cell gateways and boundary dots, in the order the cell widget shows them
  const cellPorts: ElkPort[] = [];
  const portForEmpty = new Map<string, string>();
  const sideIndex = { NORTH: 0, WEST: 0, EAST: 0, SOUTH: 0 };
  const sides: Record<string, keyof typeof sideIndex> = {
    [CellBounds.NorthBound]: 'NORTH',
    [CellBounds.WestBound]: 'WEST',
    [CellBounds.EastBound]: 'EAST',
    [CellBounds.SouthBound]: 'SOUTH',
  };
  data.nodes.emptyNodes.forEach(n => {
    const empty = n as EmptyModel;
    const side = sides[empty.bound];
    if (!side || empty.getID().includes('borderNode')) return;
    const id = `cell#${empty.getID()}`;
    portForEmpty.set(empty.getID(), id);
    cellPorts.push({
      id,
      width: 0,
      height: 0,
      layoutOptions: {
        'elk.port.side': side,
        'elk.port.index': `${sideIndex[side]++}`,
      },
    });
  });

  const maxCount = data.observationSummary?.requestCount.max ?? 0;
  let maxThick = 0;
  const edges: ElkExtendedEdge[] = [];
  [
    ...data.links.componentLinks.values(),
    ...data.links.cellLinks.values(),
  ].forEach(l => {
    const link = l as unknown as SharedLinkModel;
    const source = link.getSourcePort()?.getNode();
    const target = link.getTargetPort()?.getNode();
    if (!source || !target) return;
    const thick = trafficWidth(link, maxCount);
    const end = (n: NodeModel, role: 'in' | 'out') => {
      if (inside.has(n.getID())) return nodePort(n.getID(), role, thick);
      if (n.getType() === EMPTY_NODE) return portForEmpty.get(n.getID());
      return undefined;
    };
    const from = end(source, 'out');
    const to = end(target, 'in');
    if (!from || !to) return;
    maxThick = Math.max(maxThick, thick);
    edges.push({ id: link.getID(), sources: [from], targets: [to] });
  });

  const cellOptions: LayoutOptions = {
    'elk.algorithm': 'layered',
    'elk.direction': 'RIGHT',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.portConstraints': 'FIXED_ORDER',
    'elk.padding': '[top=60,left=60,bottom=60,right=60]',
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    'elk.layered.layering.strategy': 'NETWORK_SIMPLEX',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
    'elk.layered.thoroughness': '30',
    'elk.layered.unnecessaryBendpoints': 'true',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.separateConnectedComponents': 'false',
    ...BASE_SPACING,
  };
  // ELK ignores elk.edge.thickness when it spaces orthogonal lanes, so widen
  // every lane gap by the widest traffic line instead
  if (maxThick > 0) {
    const widen = (key: string, add: number) => {
      cellOptions[key] = `${Number(cellOptions[key]) + add}`;
    };
    widen('elk.spacing.edgeEdge', maxThick);
    widen('elk.layered.spacing.edgeEdgeBetweenLayers', maxThick);
    widen('elk.spacing.edgeNode', maxThick / 2);
    widen('elk.layered.spacing.edgeNodeBetweenLayers', maxThick / 2);
  }

  // ELK cannot hold ports on the top-level graph, so the cell is a child
  const graph = (): ElkNode =>
    JSON.parse(
      JSON.stringify({
        id: 'root',
        layoutOptions: { 'elk.algorithm': 'layered' },
        children: [
          {
            id: 'cell',
            layoutOptions: cellOptions,
            ports: cellPorts,
            children,
            edges,
          },
        ],
      }),
    );

  const elk = await getElk();
  let cell = (await elk.layout(graph())).children![0];
  // The cell is as tall as it is wide, and layered layouts come out wide and
  // flat. Re-run with more room between nodes until the layout is roughly
  // square, so the components spread over the height of the cell.
  for (let pass = 0; pass < 2; pass++) {
    const w = cell.width!;
    const h = cell.height!;
    if (Math.abs(w - h) < 0.1 * Math.max(w, h)) break;
    const columns = new Map<number, number>();
    (cell.children ?? []).forEach(c => {
      const key = Math.round(c.x! / 40);
      columns.set(key, (columns.get(key) ?? 0) + 1);
    });
    if (w > h) {
      const perColumn = Math.max(...columns.values());
      const current = Number(cellOptions['elk.spacing.nodeNode']);
      cellOptions['elk.spacing.nodeNode'] = `${Math.min(
        260,
        current + (w - h) / Math.max(1, perColumn - 1),
      )}`;
    } else {
      const key = 'elk.layered.spacing.nodeNodeBetweenLayers';
      cellOptions[key] = `${Math.min(
        320,
        Number(cellOptions[key]) + (h - w) / Math.max(1, columns.size - 1),
      )}`;
    }
    cell = (await elk.layout(graph())).children![0];
  }

  (cell.children ?? []).forEach(c => {
    const offset = offsets.get(c.id)!;
    inside.get(c.id)?.setPosition(c.x! - offset.dx, c.y! - offset.dy);
  });
  const routes = new Map<string, Point[]>();
  (cell.edges ?? []).forEach(e => {
    const section = e.sections?.[0];
    if (!section) return;
    routes.set(
      e.id,
      [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(
        p => new Point(p.x, p.y),
      ),
    );
  });

  // Only lines between components follow their route; lines to the cell
  // gateways and dots are curves, so their routes do not size the cell.
  const bends: Point[] = [];
  routes.forEach((points, id) => {
    if (data.links.componentLinks.has(id)) bends.push(...points.slice(1, -1));
  });
  const fit = fitOctagonToContent([...inside.values()], bends);
  return { cellWidth: fit.width, cellCenter: fit.center, routes };
}

export interface OctagonFit {
  /** Width of the octagon cell (flat side to flat side). */
  width: number;
  /** Centre of the octagon, in model coordinates. */
  center: { x: number; y: number };
}

/**
 * Smallest flat-top octagon cell that holds the given nodes (circle and
 * label) and line bend points. The octagon only has to hold the content
 * itself, not the rectangle around it, and its centre is moved to where the
 * octagon is smallest. A layout that is taller on one side then gets a
 * smaller cell than one centred on the middle of the nodes.
 */
export function fitOctagonToContent(
  nodes: NodeModel[],
  points: { x: number; y: number }[] = [],
  margin = CELL_MARGIN,
): OctagonFit {
  if (nodes.length === 0) return { width: 0, center: { x: 0, y: 0 } };
  const boxes = nodes.map(n => {
    const { width, height } = nodeBox(n);
    return {
      x1: n.getX(),
      y1: n.getY(),
      x2: n.getX() + width,
      y2: n.getY() + height,
    };
  });
  const corners = boxes.flatMap(b => [
    { x: b.x1, y: b.y1 },
    { x: b.x2, y: b.y1 },
    { x: b.x1, y: b.y2 },
    { x: b.x2, y: b.y2 },
  ]);
  const all = [...corners, ...points];
  // a point fits a flat-top octagon of apothem a when |dx|, |dy| and
  // (|dx| + |dy|) / sqrt(2) are all at most a
  const apothem = (cx: number, cy: number) =>
    all.reduce((a, p) => {
      const dx = Math.abs(p.x - cx);
      const dy = Math.abs(p.y - cy);
      return Math.max(a, dx, dy, (dx + dy) / Math.SQRT2);
    }, 0);

  // start in the middle of the nodes, then search for the centre with the
  // smallest octagon; the apothem is convex in the centre, so a shrinking
  // step search finds the minimum
  let cx =
    (Math.min(...boxes.map(b => b.x1)) + Math.max(...boxes.map(b => b.x2))) / 2;
  let cy =
    (Math.min(...boxes.map(b => b.y1)) + Math.max(...boxes.map(b => b.y2))) / 2;
  let best = apothem(cx, cy);
  for (let step = best / 4; step > 1; step /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dx, dy] of [
        [step, 0],
        [-step, 0],
        [0, step],
        [0, -step],
        [step, step],
        [step, -step],
        [-step, step],
        [-step, -step],
      ]) {
        const a = apothem(cx + dx, cy + dy);
        if (a < best - 0.01) {
          best = a;
          cx += dx;
          cy += dy;
          moved = true;
        }
      }
    }
  }
  return { width: 2 * (best + margin), center: { x: cx, y: cy } };
}

/** Width of the smallest octagon cell around the content (see fitOctagonToContent). */
export function octagonWidthForContent(
  nodes: NodeModel[],
  points: { x: number; y: number }[] = [],
  margin = CELL_MARGIN,
): number {
  return fitOctagonToContent(nodes, points, margin).width;
}
