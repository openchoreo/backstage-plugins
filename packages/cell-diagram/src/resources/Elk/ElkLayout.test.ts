import { NodeModel } from '@projectstorm/react-diagrams';
import { getDiagramDataFromProject } from '../../utils/projectUtils';
import { SharedLinkModel } from '../../components/SharedLink/SharedLink';
import {
  shop12,
  withTraffic,
} from '../../stories/ProjectDiagram/Large/data/large-models';
import { elkLayoutProject, octagonWidthForContent } from './ElkLayout';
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
