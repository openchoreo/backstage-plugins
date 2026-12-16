import '@testing-library/jest-dom';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';
import { CellDiagramThemeProvider } from '../theme';
import { ComponentType, Organization, Project } from '../types';
import { COMPONENT_NODE, MAIN_CELL, PROJECT_NODE } from '../resources';
import { shop12 } from '../stories/ProjectDiagram/Large/data/large-models';
import { RevealClass } from '../utils/animations';
import { ProjectDiagram } from './ProjectDiagram';
import { elkLayoutProject } from '../resources/Elk/ElkLayout';
import { OrgDiagram } from './OrgDiagram';

// the real ELK layout, wrapped so a test can make it fail
jest.mock('../resources/Elk/ElkLayout', () => {
  const actual = jest.requireActual('../resources/Elk/ElkLayout');
  return { ...actual, elkLayoutProject: jest.fn(actual.elkLayoutProject) };
});

// react-diagrams observes node size on mount; jsdom has no ResizeObserver and
// the polyfill's CommonJS build has no `default` export for the bundle to use
jest.mock('resize-observer-polyfill', () => ({
  __esModule: true,
  default: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
}));

const project: Project = {
  id: 'A',
  name: 'A',
  components: [
    {
      id: 'User Service',
      version: '0.2.0',
      type: ComponentType.SERVICE,
      services: {},
      connections: [],
    },
  ],
  modelVersion: '0.4.0',
};

const organization: Organization = {
  id: 'A',
  name: 'A',
  projects: [{ id: '1234', name: 'Project A', components: [] }],
  modelVersion: '0.4.0',
};

function Wrapper({ children }: { children: ReactNode }) {
  return <CellDiagramThemeProvider>{children}</CellDiagramThemeProvider>;
}

/** Advances past the diagram's load timer so the reveal effect runs. */
function finishLoading() {
  act(() => {
    jest.advanceTimersByTime(1100);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ProjectDiagram', () => {
  it('reveals the main cell once the diagram has loaded', () => {
    const { container } = render(
      <ProjectDiagram project={project} layout="classic" />,
      { wrapper: Wrapper },
    );
    finishLoading();

    const cell = container.querySelector(`div[data-nodeid="${MAIN_CELL}"]`);
    expect(cell).toHaveClass(RevealClass.SCALE);
  });

  it('does not add reveal classes when animation is off', () => {
    const { container } = render(
      <ProjectDiagram project={project} layout="classic" animation={false} />,
      { wrapper: Wrapper },
    );
    finishLoading();

    expect(
      container.querySelector(`div[data-nodeid="${MAIN_CELL}"]`),
    ).not.toHaveClass(RevealClass.SCALE);
  });
});

describe('ProjectDiagram with the ELK layout', () => {
  beforeEach(() => {
    // the ELK layout is async; let it run on real timers
    jest.useRealTimers();
  });

  it('draws the cell once the layout has finished', async () => {
    const { container } = render(
      <ProjectDiagram project={shop12} animation={false} />,
      { wrapper: Wrapper },
    );

    await waitFor(
      () =>
        expect(
          container.querySelector(`div[data-nodeid="${MAIN_CELL}"]`),
        ).toBeInTheDocument(),
      { timeout: 10000 },
    );
    expect(
      container.querySelectorAll(`.node[data-nodeid^="${COMPONENT_NODE}|"]`),
    ).toHaveLength(shop12.components.length);
  }, 15000);

  it('lays the diagram out again from the reset button', async () => {
    const { container, getByLabelText } = render(
      <ProjectDiagram project={shop12} animation={false} />,
      { wrapper: Wrapper },
    );
    await waitFor(() => getByLabelText('Reset layout'), { timeout: 10000 });
    const calls = jest.mocked(elkLayoutProject).mock.calls.length;

    fireEvent.click(getByLabelText('Reset layout'));

    await waitFor(
      () =>
        expect(jest.mocked(elkLayoutProject).mock.calls.length).toBe(calls + 1),
      { timeout: 10000 },
    );
    await waitFor(
      () =>
        expect(
          container.querySelectorAll(
            `.node[data-nodeid^="${COMPONENT_NODE}|"]`,
          ),
        ).toHaveLength(shop12.components.length),
      { timeout: 10000 },
    );
  }, 30000);
});

describe('ProjectDiagram when the ELK layout fails', () => {
  beforeEach(() => {
    jest.useRealTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('draws the classic layout instead', async () => {
    jest
      .mocked(elkLayoutProject)
      .mockRejectedValueOnce(new Error('chunk failed'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(
      <ProjectDiagram project={shop12} animation={false} />,
      { wrapper: Wrapper },
    );

    await waitFor(
      () =>
        expect(
          container.querySelector(`div[data-nodeid="${MAIN_CELL}"]`),
        ).toBeInTheDocument(),
      { timeout: 10000 },
    );
    expect(warn).toHaveBeenCalled();
  }, 15000);
});

describe('OrgDiagram', () => {
  it('reveals the project nodes once the diagram has loaded', () => {
    const { container } = render(<OrgDiagram organization={organization} />, {
      wrapper: Wrapper,
    });
    finishLoading();

    const node = container.querySelector(
      `div[data-nodeid^="${PROJECT_NODE}|"]`,
    );
    expect(node).toHaveClass(RevealClass.SCALE_HALF);
  });

  it('does not add reveal classes when animation is off', () => {
    const { container } = render(
      <OrgDiagram organization={organization} animation={false} />,
      { wrapper: Wrapper },
    );
    finishLoading();

    expect(
      container.querySelector(`div[data-nodeid^="${PROJECT_NODE}|"]`),
    ).not.toHaveClass(RevealClass.SCALE_HALF);
  });
});
