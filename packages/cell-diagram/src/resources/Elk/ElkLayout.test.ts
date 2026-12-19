import { NodeModel } from '@projectstorm/react-diagrams';
import { getDiagramDataFromProject } from '../../utils/projectUtils';
import { SharedLinkModel } from '../../components/SharedLink/SharedLink';
import {
  shop12,
  withTraffic,
} from '../../stories/ProjectDiagram/Large/data/large-models';
import {
  elkLayoutProject,
  fitOctagonToContent,
  octagonWidthForContent,
} from './ElkLayout';
import { COMPONENT_BOX } from './nodeGeometry';

function nodeAt(x: number, y: number) {
  const node = new NodeModel({ type: 'componentNode' });
  node.setPosition(x, y);
  return node;
}

describe('octagonWidthForContent', () => {
  it('fits a single node with the margin around it', () => {
    const width = octagonWidthForContent([nodeAt(0, 0)], [], 0);
    // the corners of the box reach into the diagonal sides
    expect(width).toBeCloseTo(
      (COMPONENT_BOX.width + COMPONENT_BOX.height) / Math.SQRT2,
    );
  });

  it('does not grow for empty corners of the bounding rectangle', () => {
    // four nodes in a diamond: the corners of the rectangle around them are
    // empty, so the octagon can be smaller than one that holds the rectangle
    const nodes = [
      nodeAt(0, 300),
      nodeAt(400, 0),
      nodeAt(800, 300),
      nodeAt(400, 600),
    ];
    const width = octagonWidthForContent(nodes, [], 0);
    const w = 800 + COMPONENT_BOX.width;
    const h = 600 + COMPONENT_BOX.height;
    expect(width).toBeLessThan(Math.max(w, h, (w + h) / Math.SQRT2));
  });

  it('grows for route points far from the centre', () => {
    const nodes = [nodeAt(0, 0)];
    expect(
      octagonWidthForContent(nodes, [{ x: 1000, y: 0 }], 0),
    ).toBeGreaterThan(octagonWidthForContent(nodes, [], 0));
  });

  it('is zero without nodes', () => {
    expect(octagonWidthForContent([])).toBe(0);
  });
});

describe('fitOctagonToContent', () => {
  it('keeps the centre in the middle of a balanced layout', () => {
    const nodes = [nodeAt(0, 0), nodeAt(400, 0)];
    const { center } = fitOctagonToContent(nodes, [], 0);
    expect(center.x).toBeCloseTo(200 + COMPONENT_BOX.width / 2, 0);
    expect(center.y).toBeCloseTo(COMPONENT_BOX.height / 2, 0);
  });

  it('moves the centre towards the tall side of a lopsided layout', () => {
    // one node on the left, a tall column of nodes on the right
    const nodes = [
      nodeAt(0, 400),
      nodeAt(600, 0),
      nodeAt(600, 200),
      nodeAt(600, 400),
      nodeAt(600, 600),
      nodeAt(600, 800),
    ];
    const middle = (600 + COMPONENT_BOX.width) / 2;
    const fit = fitOctagonToContent(nodes, [], 0);
    expect(fit.center.x).toBeGreaterThan(middle);

    // smaller than an octagon centred on the middle of the nodes
    const top = 0;
    const bottom = 800 + COMPONENT_BOX.height;
    const cy = (top + bottom) / 2;
    const centred = Math.max(
      ...nodes
        .flatMap(n => [
          [n.getX(), n.getY()],
          [n.getX() + COMPONENT_BOX.width, n.getY()],
          [n.getX(), n.getY() + COMPONENT_BOX.height],
          [n.getX() + COMPONENT_BOX.width, n.getY() + COMPONENT_BOX.height],
        ])
        .map(([x, y]) => {
          const dx = Math.abs(x - middle);
          const dy = Math.abs(y - cy);
          return Math.max(dx, dy, (dx + dy) / Math.SQRT2);
        }),
    );
    expect(fit.width).toBeLessThan(2 * centred);
  });

  it('returns an empty fit without nodes', () => {
    expect(fitOctagonToContent([])).toEqual({
      width: 0,
      center: { x: 0, y: 0 },
    });
  });
});

describe('elkLayoutProject', () => {
  it('places every component and routes the links between them', async () => {
    const data = getDiagramDataFromProject(shop12);
    const { cellWidth, routes } = await elkLayoutProject(data);

    const positions = [...data.nodes.componentNodes.values()].map(
      n => `${n.getX()},${n.getY()}`,
    );
    expect(new Set(positions).size).toBe(positions.length);
    data.links.componentLinks.forEach((_, id) => {
      expect(routes.get(id)?.length).toBeGreaterThanOrEqual(2);
    });
    expect(cellWidth).toBeGreaterThan(0);
  });

  it('gives every link its own line with separate links', async () => {
    const data = getDiagramDataFromProject(shop12);
    const { routes } = await elkLayoutProject(data, { linkStyle: 'separate' });
    // bff calls five components: their lines leave bff at different heights
    const starts = [...data.links.componentLinks.values()]
      .filter(l => l.getSourcePort().getNode().getID().endsWith('|bff'))
      .map(l => routes.get(l.getID())![0].y);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it('starts all lines of a component at one point with shared links', async () => {
    const data = getDiagramDataFromProject(shop12);
    const { routes } = await elkLayoutProject(data, { linkStyle: 'shared' });
    const starts = [...data.links.componentLinks.values()]
      .filter(l => l.getSourcePort().getNode().getID().endsWith('|bff'))
      .map(l => routes.get(l.getID())![0].y);
    expect(new Set(starts).size).toBe(1);
  });

  it('leaves more room between lines when traffic is shown', async () => {
    const plain = await elkLayoutProject(getDiagramDataFromProject(shop12));
    const traffic = await elkLayoutProject(
      getDiagramDataFromProject(withTraffic(shop12)),
    );
    expect(traffic.cellWidth).toBeGreaterThan(plain.cellWidth);
  });

  it('draws routed links between components on the circle borders', async () => {
    const data = getDiagramDataFromProject(shop12);
    const { routes } = await elkLayoutProject(data);
    const link = [
      ...data.links.componentLinks.values(),
    ][0] as unknown as SharedLinkModel;
    link.route = routes.get(link.getID());
    const path = link.getCurvePath();
    expect(path.startsWith('M ')).toBe(true);
    expect(path).toContain(' L ');
  });

  it('draws gateway and boundary links as curves', async () => {
    const data = getDiagramDataFromProject(shop12);
    const { routes } = await elkLayoutProject(data);
    const paths = [...data.links.cellLinks.values()]
      .map(l => l as unknown as SharedLinkModel)
      .filter(link => {
        link.route = routes.get(link.getID());
        return Boolean(link.route);
      })
      .map(link => link.getCurvePath());
    expect(paths.length).toBeGreaterThan(0);
    paths.forEach(path => expect(path).toMatch(/^M [-\d.]+ [-\d.]+ C /));
  });
});

describe('getElk', () => {
  it('tries again after a failed load', async () => {
    // a fresh module, so no earlier test has loaded elkjs yet
    let getFreshElk!: typeof import('./ElkLayout').getElk;
    jest.isolateModules(() => {
      getFreshElk = require('./ElkLayout').getElk;
    });
    const failing = () => Promise.reject(new Error('chunk failed'));
    await expect(getFreshElk(failing)).rejects.toThrow('chunk failed');

    class FakeElk {}
    const working = () =>
      Promise.resolve({ default: FakeElk as unknown as new () => any });
    await expect(getFreshElk(working)).resolves.toBeInstanceOf(FakeElk);
  });
});
