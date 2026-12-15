import { renderHook, act } from '@testing-library/react';
import { useAwaitEndpointRollout } from './useAwaitEndpointRollout';

type Props = { endpointReleases?: Record<string, string>; loaded?: boolean };

describe('useAwaitEndpointRollout', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  const setup = (initialProps: Props) => {
    const refetchEnvironments = jest.fn();
    const hook = renderHook(
      (props: Props) =>
        useAwaitEndpointRollout({
          endpointReleases: props.endpointReleases,
          loaded: props.loaded ?? true,
          refetchEnvironments,
        }),
      { initialProps },
    );
    return { ...hook, refetchEnvironments };
  };

  it('does not poll until a save begins the wait', () => {
    const { result, refetchEnvironments } = setup({
      endpointReleases: { 'tp-grpc-grpc': 'g1' },
    });
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(result.current.awaitingEndpointRollout).toBe(false);
    expect(refetchEnvironments).not.toHaveBeenCalled();
  });

  it('polls the environments until the first environment binds a new Endpoint release', () => {
    const { result, rerender, refetchEnvironments } = setup({
      endpointReleases: { 'tp-grpc-grpc': 'g1' },
    });

    act(() => result.current.beginAwaitingEndpointRollout());
    expect(result.current.awaitingEndpointRollout).toBe(true);
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(refetchEnvironments).toHaveBeenCalledTimes(2);

    // The controller binds the new release in the first environment.
    rerender({ endpointReleases: { 'tp-grpc-grpc': 'g2' } });
    expect(result.current.awaitingEndpointRollout).toBe(false);

    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(refetchEnvironments).toHaveBeenCalledTimes(2);
  });

  it('stops when a new Endpoint is bound for the first time', () => {
    const { result, rerender } = setup({ endpointReleases: undefined });

    act(() => result.current.beginAwaitingEndpointRollout());
    rerender({ endpointReleases: { 'tp-grpc-grpc': 'g1' } });
    expect(result.current.awaitingEndpointRollout).toBe(false);
  });

  it('gives up after 30s when nothing changes', () => {
    const { result, refetchEnvironments } = setup({
      endpointReleases: { 'tp-grpc-grpc': 'g1' },
    });

    act(() => result.current.beginAwaitingEndpointRollout());
    act(() => {
      jest.advanceTimersByTime(30000);
    });
    expect(result.current.awaitingEndpointRollout).toBe(false);
    const calls = refetchEnvironments.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(refetchEnvironments).toHaveBeenCalledTimes(calls);
  });

  it('gives up 30s after the wait began even when the refetch callback changes on every render', () => {
    // As the query's refetch wrapper does: each poll re-renders the caller
    // with a new function.
    type Changing = Props & { refetchEnvironments: () => void };
    const calls: number[] = [];
    let next = 0;
    const fresh = () => {
      const id = next++;
      return () => {
        calls.push(id);
      };
    };
    const { result, rerender } = renderHook(
      (props: Changing) =>
        useAwaitEndpointRollout({
          endpointReleases: props.endpointReleases,
          loaded: true,
          refetchEnvironments: props.refetchEnvironments,
        }),
      {
        initialProps: {
          endpointReleases: { 'tp-grpc-grpc': 'g1' },
          refetchEnvironments: fresh(),
        },
      },
    );

    act(() => result.current.beginAwaitingEndpointRollout());
    for (let elapsed = 0; elapsed < 30000; elapsed += 2000) {
      act(() => {
        jest.advanceTimersByTime(2000);
      });
      rerender({
        endpointReleases: { 'tp-grpc-grpc': 'g1' },
        refetchEnvironments: fresh(),
      });
    }

    expect(result.current.awaitingEndpointRollout).toBe(false);
    // Each poll called the callback of the latest render.
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1]).toBeGreaterThan(calls[0]);
    const polled = calls.length;
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(calls).toHaveLength(polled);
  });

  it('keeps polling until every Endpoint the save changed has a new release', () => {
    const { result, rerender } = setup({
      endpointReleases: { a: 'a1', b: 'b1', gone: 'x1' },
    });

    act(() => result.current.beginAwaitingEndpointRollout(['a', 'b']));
    // The removed Endpoint leaves at once, and a rolls out before b.
    rerender({ endpointReleases: { a: 'a2', b: 'b1' } });
    expect(result.current.awaitingEndpointRollout).toBe(true);

    rerender({ endpointReleases: { a: 'a2', b: 'b2' } });
    expect(result.current.awaitingEndpointRollout).toBe(false);
  });

  it('waits for an Endpoint the save created to be bound', () => {
    const { result, rerender } = setup({ endpointReleases: { a: 'a1' } });

    act(() => result.current.beginAwaitingEndpointRollout(['new']));
    rerender({ endpointReleases: { a: 'a1' } });
    expect(result.current.awaitingEndpointRollout).toBe(true);

    rerender({ endpointReleases: { a: 'a1', new: 'n1' } });
    expect(result.current.awaitingEndpointRollout).toBe(false);
  });

  it('takes the first releases to load as the baseline when the save came first', () => {
    const { result, rerender } = setup({
      endpointReleases: undefined,
      loaded: false,
    });

    act(() => result.current.beginAwaitingEndpointRollout(['a']));
    // The old bindings load: that's the baseline, not a rollout.
    rerender({ endpointReleases: { a: 'a1' }, loaded: true });
    expect(result.current.awaitingEndpointRollout).toBe(true);

    rerender({ endpointReleases: { a: 'a2' }, loaded: true });
    expect(result.current.awaitingEndpointRollout).toBe(false);
  });

  it('does not wait when the save changed no Endpoint that gets a release', () => {
    const { result, refetchEnvironments } = setup({
      endpointReleases: { a: 'a1' },
    });

    act(() => result.current.beginAwaitingEndpointRollout([]));
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(result.current.awaitingEndpointRollout).toBe(false);
    expect(refetchEnvironments).not.toHaveBeenCalled();
  });
});
