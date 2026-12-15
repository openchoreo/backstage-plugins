import { Meta, StoryObj } from '@storybook/react';
import { CellDiagram } from '../../../Diagram';
import { DiagramLayer } from '../../../types';
import {
  Container,
  componentMenu,
  handleComponentDoubleClick,
} from '../../utils';
import { bank16, platform20, shop12, withTraffic } from './data/large-models';

// Projects with 12 to 20 components. Switch `layout` and `linkStyle` in the
// controls to compare the ELK layout with the classic one.
const meta: Meta<typeof CellDiagram> = {
  title: 'Project Diagram/Large',
  component: CellDiagram,
  decorators: [
    Story => (
      <Container>
        <Story />
      </Container>
    ),
  ],
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    layout: { control: 'inline-radio', options: ['elk', 'classic'] },
    linkStyle: { control: 'inline-radio', options: ['separate', 'shared'] },
  },
  args: {
    layout: 'elk',
    linkStyle: 'separate',
    componentMenu,
    onComponentDoubleClick: handleComponentDoubleClick,
  },
};

export default meta;

type Story = StoryObj<typeof meta>;

export const TwelveComponents: Story = {
  args: {
    project: shop12,
  },
};

export const SixteenComponents: Story = {
  args: {
    project: bank16,
  },
};

export const TwentyComponents: Story = {
  args: {
    project: platform20,
  },
};

export const TwentyComponentsWithTraffic: Story = {
  args: {
    project: withTraffic(platform20),
    defaultDiagramLayer: DiagramLayer.OBSERVABILITY,
  },
};

export const TwentyComponentsClassicLayout: Story = {
  args: {
    project: platform20,
    layout: 'classic',
  },
};
