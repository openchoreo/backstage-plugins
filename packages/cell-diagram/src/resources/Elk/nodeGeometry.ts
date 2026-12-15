import { NodeModel } from '@projectstorm/react-diagrams';
import {
  CIRCLE_WIDTH,
  COMPONENT_CIRCLE_WIDTH,
  COMPONENT_HEAD_BORDER_WIDTH,
  COMPONENT_LINE_MIN_WIDTH,
  COMPONENT_NODE,
  CONNECTION_NODE,
} from '../constants';

// Geometry of the rendered component and datastore widgets, in model units.
// Both widgets are a padded column: a bordered circle with the label below.
const NODE_PADDING = 2;
const LABEL_BLOCK = 44; // gap between circle and label + label line height

export const COMPONENT_RADIUS =
  COMPONENT_CIRCLE_WIDTH / 2 + COMPONENT_HEAD_BORDER_WIDTH;
export const DATASTORE_RADIUS = CIRCLE_WIDTH / 2 + COMPONENT_LINE_MIN_WIDTH;

/** Node box (circle + label) before the widget is rendered and measured. */
export const COMPONENT_BOX = {
  width: COMPONENT_CIRCLE_WIDTH * 2 + NODE_PADDING * 2,
  height: COMPONENT_RADIUS * 2 + LABEL_BLOCK + NODE_PADDING * 2,
};
export const DATASTORE_BOX = {
  width: 116,
  height: DATASTORE_RADIUS * 2 + LABEL_BLOCK + NODE_PADDING * 2,
};

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export function isCircleNode(node?: NodeModel): node is NodeModel {
  const type = node?.getType();
  return type === COMPONENT_NODE || type === CONNECTION_NODE;
}

/** Box of a component or datastore node: measured if rendered, else expected. */
export function nodeBox(node: NodeModel): { width: number; height: number } {
  const fallback =
    node.getType() === COMPONENT_NODE ? COMPONENT_BOX : DATASTORE_BOX;
  return {
    width: node.width || fallback.width,
    height: node.height || fallback.height,
  };
}

/** The circle of a component or datastore node, border included. */
export function nodeCircle(node: NodeModel): Circle {
  const r =
    node.getType() === COMPONENT_NODE ? COMPONENT_RADIUS : DATASTORE_RADIUS;
  return {
    x: node.getX() + nodeBox(node).width / 2,
    y: node.getY() + NODE_PADDING + r,
    r,
  };
}
