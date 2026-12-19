import { ObservabilityClient } from './ObservabilityApi';

const resolveUrls = jest.fn();

jest.mock('./ObserverUrlCache', () => ({
  ObserverUrlCache: jest.fn().mockImplementation(() => ({
    resolveUrls,
  })),
}));

const mockFetchApi = {
  fetch: jest.fn(),
};

const mockDiscoveryApi = {
  getBaseUrl: jest.fn(),
};

function createClient() {
  return new ObservabilityClient({
    discoveryApi: mockDiscoveryApi,
    fetchApi: mockFetchApi,
  });
}

function mockOkResponse(data: Record<string, unknown>) {
  return { ok: true, json: () => Promise.resolve(data) };
}

describe('ObservabilityClient.getMetrics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({ observerUrl: 'http://observer' });
  });

  it('fetches resource metrics by default', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        cpuUsage: [{ timestamp: 't1', value: 1 }],
        cpuRequests: [{ timestamp: 't2', value: 2 }],
        cpuLimits: [{ timestamp: 't3', value: 3 }],
        memoryUsage: [{ timestamp: 't4', value: 4 }],
        memoryRequests: [{ timestamp: 't5', value: 5 }],
        memoryLimits: [{ timestamp: 't6', value: 6 }],
      }),
    );

    const client = createClient();
    const result = await client.getMetrics(
      'dev',
      'component-a',
      'ns1',
      'project-a',
    );

    expect(mockFetchApi.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toBe('http://observer/api/v1/metrics/query');
    const payload = JSON.parse(options.body);
    expect(payload.metric).toBe('resource');
    expect(payload.searchScope).toEqual({
      namespace: 'ns1',
      project: 'project-a',
      component: 'component-a',
      environment: 'dev',
      allReleaseLines: true,
    });
    expect(result).toEqual({
      cpuUsage: {
        cpuUsage: [{ timestamp: 't1', value: 1 }],
        cpuRequests: [{ timestamp: 't2', value: 2 }],
        cpuLimits: [{ timestamp: 't3', value: 3 }],
      },
      memoryUsage: {
        memoryUsage: [{ timestamp: 't4', value: 4 }],
        memoryRequests: [{ timestamp: 't5', value: 5 }],
        memoryLimits: [{ timestamp: 't6', value: 6 }],
      },
    });
  });

  it('fetches http metrics when requested and defaults missing series', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        requestCount: [{ timestamp: 't1', value: 10 }],
        meanLatency: [{ timestamp: 't2', value: 0.5 }],
      }),
    );

    const client = createClient();
    const result = await client.getMetrics(
      'dev',
      'component-a',
      'ns1',
      'project-a',
      {
        type: 'http',
        step: '5m',
        startTime: '2026-03-05T10:00:00.000Z',
        endTime: '2026-03-05T11:00:00.000Z',
      },
    );

    const [, options] = mockFetchApi.fetch.mock.calls[0];
    const payload = JSON.parse(options.body);
    expect(payload.metric).toBe('http');
    expect(payload.step).toBe('5m');
    expect(payload.startTime).toBe('2026-03-05T10:00:00.000Z');
    expect(payload.endTime).toBe('2026-03-05T11:00:00.000Z');

    expect(result).toEqual({
      networkThroughput: {
        requestCount: [{ timestamp: 't1', value: 10 }],
        successfulRequestCount: [],
        unsuccessfulRequestCount: [],
      },
      networkLatency: {
        meanLatency: [{ timestamp: 't2', value: 0.5 }],
        latencyP50: [],
        latencyP90: [],
        latencyP99: [],
      },
    });
  });

  it('throws a friendly error when observability is not enabled', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      json: () =>
        Promise.resolve({
          error: 'Observability is not configured for component',
        }),
    });

    const client = createClient();
    await expect(
      client.getMetrics('dev', 'component-a', 'ns1', 'project-a'),
    ).rejects.toThrow('Observability is not enabled for this component');
  });

  it('throws for unsupported metric types', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse({}));

    const client = createClient();
    await expect(
      client.getMetrics('dev', 'component-a', 'ns1', 'project-a', {
        type: 'unknown' as 'resource',
      }),
    ).rejects.toThrow('Unsupported metric type: unknown');
  });
});

describe('ObservabilityClient.getFinOpsReports', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({
      observerUrl: 'http://observer',
      finopsAgentUrl: 'http://finops',
    });
  });

  it('fetches finops reports successfully', async () => {
    const mockReports = [
      {
        reportId: 'r1',
        namespace: 'dev',
        project: 'proj',
        timestamp: '2026-01-01T00:00:00Z',
        status: 'completed',
      },
    ];
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ reports: mockReports, totalCount: 1 }),
    );

    const client = createClient();
    const result = await client.getFinOpsReports('dev', 'proj', 'env1', {
      startTime: '2026-01-01T00:00:00Z',
      endTime: '2026-01-02T00:00:00Z',
      limit: 50,
    });

    expect(mockFetchApi.fetch).toHaveBeenCalledTimes(1);
    const [url] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toContain('/api/v1alpha1/reports');
    expect(url).toContain('namespace=dev');
    expect(url).toContain('project=proj');
    expect(url).toContain('environment=env1');
    expect(url).toContain('limit=50');
    expect(result.reports).toEqual(mockReports);
    expect(result.totalCount).toBe(1);
  });

  it('throws when finopsAgentUrl is not configured', async () => {
    resolveUrls.mockResolvedValue({
      observerUrl: 'http://observer',
      finopsAgentUrl: null,
    });

    const client = createClient();
    await expect(
      client.getFinOpsReports('dev', 'proj', 'env1'),
    ).rejects.toThrow('FinOps service is not configured');
  });

  it('throws when fetch fails with network error', async () => {
    mockFetchApi.fetch.mockRejectedValueOnce(new Error('connection refused'));

    const client = createClient();
    await expect(
      client.getFinOpsReports('dev', 'proj', 'env1'),
    ).rejects.toThrow('FinOps service is unreachable: connection refused');
  });

  it('throws friendly error when response is not ok', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Server Error',
      json: () => Promise.resolve({ error: 'internal server error' }),
    });

    const client = createClient();
    await expect(
      client.getFinOpsReports('dev', 'proj', 'env1'),
    ).rejects.toThrow('internal server error');
  });

  it('returns empty reports array when API returns no reports', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ reports: undefined, totalCount: 0 }),
    );

    const client = createClient();
    const result = await client.getFinOpsReports('dev', 'proj', 'env1');
    expect(result.reports).toEqual([]);
  });
});

describe('ObservabilityClient.getFinOpsReport', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({
      observerUrl: 'http://observer',
      finopsAgentUrl: 'http://finops',
    });
  });

  it('fetches a single finops report successfully', async () => {
    const mockReport = {
      reportId: 'r1',
      namespace: 'dev',
      project: 'proj',
      timestamp: '2026-01-01T00:00:00Z',
      status: 'completed',
      report: null,
    };
    mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse(mockReport));

    const client = createClient();
    const result = await client.getFinOpsReport('r1', 'env1', 'dev');

    expect(mockFetchApi.fetch).toHaveBeenCalledTimes(1);
    const [url] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toContain('/api/v1alpha1/reports/r1');
    expect(result).toEqual(mockReport);
  });

  it('throws when finopsAgentUrl is not configured', async () => {
    resolveUrls.mockResolvedValue({
      observerUrl: 'http://observer',
      finopsAgentUrl: null,
    });

    const client = createClient();
    await expect(client.getFinOpsReport('r1', 'env1', 'dev')).rejects.toThrow(
      'FinOps service is not configured',
    );
  });

  it('throws when fetch fails with network error', async () => {
    mockFetchApi.fetch.mockRejectedValueOnce(new Error('timeout'));

    const client = createClient();
    await expect(client.getFinOpsReport('r1', 'env1', 'dev')).rejects.toThrow(
      'FinOps service is unreachable: timeout',
    );
  });

  it('throws not found error', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      json: () => Promise.resolve({ error: 'FinOps report not found' }),
    });

    const client = createClient();
    await expect(
      client.getFinOpsReport('missing-id', 'env1', 'dev'),
    ).rejects.toThrow('FinOps report not found');
  });

  it('URL-encodes the reportId', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ reportId: 'r1/special' }),
    );

    const client = createClient();
    await client.getFinOpsReport('r1/special', 'env1', 'dev');

    const [url] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toContain('r1%2Fspecial');
  });
});

describe('ObservabilityClient.getRuntimeEvents', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({ observerUrl: 'http://observer' });
  });

  it('POSTs to the events query endpoint with the search scope and options', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        events: [{ timestamp: 't1', message: 'm1' }],
        total: 1,
      }),
    );

    const client = createClient();
    const result = await client.getRuntimeEvents(
      'ns1',
      'project-a',
      'dev',
      'component-a',
      { limit: 25, sortOrder: 'asc', startTime: 's', endTime: 'e' },
    );

    expect(mockFetchApi.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toBe('http://observer/api/v1/events/query');
    const payload = JSON.parse(options.body);
    expect(payload.limit).toBe(25);
    expect(payload.sortOrder).toBe('asc');
    expect(payload.startTime).toBe('s');
    expect(payload.endTime).toBe('e');
    expect(payload.searchScope).toEqual({
      namespace: 'ns1',
      project: 'project-a',
      component: 'component-a',
      environment: 'dev',
      allReleaseLines: true,
    });
    expect(result).toEqual({
      events: [{ timestamp: 't1', message: 'm1' }],
      total: 1,
    });
  });

  it('sends a chosen release line instead of every line', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse({ events: [] }));

    const client = createClient();
    await client.getRuntimeEvents('ns1', 'project-a', 'dev', 'component-a', {
      releaseLine: 'next',
    });

    const payload = JSON.parse(mockFetchApi.fetch.mock.calls[0][1].body);
    expect(payload.searchScope.releaseLine).toBe('next');
    expect(payload.searchScope.allReleaseLines).toBeUndefined();
  });

  it('omits the component from scope when not provided and defaults options', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse({ events: [] }));

    const client = createClient();
    await client.getRuntimeEvents('ns1', 'project-a', 'dev');

    const payload = JSON.parse(mockFetchApi.fetch.mock.calls[0][1].body);
    expect(payload.searchScope.component).toBeUndefined();
    expect(payload.searchScope.allReleaseLines).toBeUndefined();
    expect(payload.limit).toBe(100);
    expect(payload.sortOrder).toBe('desc');
  });

  it('maps the not-configured error to an observability-disabled message', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce({
      ok: false,
      json: () =>
        Promise.resolve({
          error: 'Observability is not configured for component foo',
        }),
    });

    const client = createClient();
    await expect(
      client.getRuntimeEvents('ns1', 'project-a', 'dev', 'c'),
    ).rejects.toThrow('Observability is not enabled for this component');
  });

  it('throws the parsed error for other failures', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Server Error',
      json: () => Promise.resolve({ error: 'kaboom' }),
    });

    const client = createClient();
    await expect(
      client.getRuntimeEvents('ns1', 'project-a', 'dev', 'c'),
    ).rejects.toThrow('kaboom');
  });
});

describe('ObservabilityClient.getTraceSpans', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({ observerUrl: 'http://observer' });
  });

  it('passes the OTel status object through unchanged', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        spans: [
          {
            spanId: 'span-1',
            spanName: 'root',
            startTime: 's',
            endTime: 'e',
            durationNs: 100,
            status: { code: 'error', message: 'boom' },
          },
        ],
        total: 1,
        tookMs: 3,
      }),
    );

    const client = createClient();
    const result = await client.getTraceSpans(
      'trace-1',
      'ns1',
      'project-a',
      'dev',
      'component-a',
    );

    const [url] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toBe('http://observer/api/v1alpha1/traces/trace-1/spans/query');
    expect(result.spans[0].status).toEqual({
      code: 'error',
      message: 'boom',
    });
  });
});

describe('ObservabilityClient.getSpanDetails', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({ observerUrl: 'http://observer' });
  });

  it('maps the status object into the span details', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        spanId: 'span-1',
        spanName: 'GET /api',
        startTime: 's',
        endTime: 'e',
        durationNs: 100,
        status: { code: 'ok' },
        attributes: [{ key: 'http.method', value: 'GET' }],
      }),
    );

    const client = createClient();
    const result = await client.getSpanDetails(
      'trace-1',
      'span-1',
      'ns1',
      'dev',
    );

    const [url] = mockFetchApi.fetch.mock.calls[0];
    expect(url).toBe(
      'http://observer/api/v1alpha1/traces/trace-1/spans/span-1',
    );
    expect(result.status).toEqual({ code: 'ok' });
  });
});

describe('ObservabilityClient release line scoping', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({ observerUrl: 'http://observer' });
  });

  const lastBody = () =>
    JSON.parse(mockFetchApi.fetch.mock.calls[0][1].body as string);

  it('sends the release line on an alerts query and maps it back', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        alerts: [
          {
            alertId: 'a1',
            metadata: {
              labels: { componentName: 'comp', releaseLineName: 'next' },
            },
          },
        ],
        total: 1,
      }),
    );

    const result = await createClient().getAlerts('ns', 'proj', 'dev', 'comp', {
      releaseLine: 'next',
    });

    expect(lastBody().searchScope).toEqual({
      namespace: 'ns',
      project: 'proj',
      component: 'comp',
      releaseLine: 'next',
      environment: 'dev',
    });
    expect(result.alerts[0].releaseLineName).toBe('next');
  });

  it('omits the release line on an alerts query without one', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ alerts: [], total: 0 }),
    );

    await createClient().getAlerts('ns', 'proj', 'dev', 'comp');

    expect(lastBody().searchScope).not.toHaveProperty('releaseLine');
  });

  it('sends the release line on an incidents query and maps it back', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({
        incidents: [
          {
            incidentId: 'i1',
            status: 'active',
            labels: { componentName: 'comp', releaseLineName: 'next' },
          },
        ],
        total: 1,
      }),
    );

    const result = await createClient().getIncidents(
      'ns',
      'proj',
      'dev',
      'comp',
      { releaseLine: 'next' },
    );

    expect(lastBody().searchScope.releaseLine).toBe('next');
    expect(result.incidents[0].releaseLineName).toBe('next');
  });

  it('drops the release line on an incidents query without a component', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ incidents: [], total: 0 }),
    );

    await createClient().getIncidents('ns', 'proj', 'dev', undefined, {
      releaseLine: 'next',
    });

    expect(lastBody().searchScope).not.toHaveProperty('releaseLine');
  });

  it.each(['getDoraMetrics', 'getDoraDeployments'] as const)(
    '%s sends the release line with a component',
    async method => {
      mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse({}));

      await createClient()[method](
        {
          namespace: 'ns',
          project: 'proj',
          component: 'comp',
          releaseLine: 'next',
        },
        { startTime: 's', endTime: 'e' },
      );

      expect(lastBody().searchScope).toEqual({
        namespace: 'ns',
        project: 'proj',
        component: 'comp',
        releaseLine: 'next',
      });
    },
  );

  it.each(['getDoraMetrics', 'getDoraDeployments'] as const)(
    '%s drops the release line without a component',
    async method => {
      mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse({}));

      await createClient()[method](
        { namespace: 'ns', project: 'proj', releaseLine: 'next' },
        { startTime: 's', endTime: 'e' },
      );

      expect(lastBody().searchScope).toEqual({
        namespace: 'ns',
        project: 'proj',
      });
    },
  );
});

describe('ObservabilityClient Resource scoping', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveUrls.mockResolvedValue({ observerUrl: 'http://observer' });
  });

  const lastBody = () =>
    JSON.parse(mockFetchApi.fetch.mock.calls[0][1].body as string);

  const resourceScope = {
    namespace: 'ns',
    project: 'proj',
    resource: 'cache',
    environment: 'dev',
  };

  function mockNotImplemented(message: string) {
    return {
      ok: false,
      status: 501,
      statusText: 'Not Implemented',
      json: () => Promise.resolve({ title: 'notImplemented', message }),
    };
  }

  it('scopes a logs query to the Resource, with no release line', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ logs: [], total: 0 }),
    );

    await createClient().getRuntimeLogs('ns', 'proj', 'dev', undefined, {
      resource: 'cache',
      releaseLine: 'next',
    });

    expect(mockFetchApi.fetch.mock.calls[0][0]).toBe(
      'http://observer/api/v1/logs/query',
    );
    expect(lastBody().searchScope).toEqual(resourceScope);
  });

  it('scopes an events query to the Resource', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockOkResponse({ events: [], total: 0 }),
    );

    await createClient().getRuntimeEvents('ns', 'proj', 'dev', undefined, {
      resource: 'cache',
    });

    expect(lastBody().searchScope).toEqual(resourceScope);
  });

  it('scopes a resource metrics query to the Resource', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(mockOkResponse({}));

    await createClient().getMetrics('dev', undefined, 'ns', 'proj', {
      resource: 'cache',
    });

    const body = lastBody();
    expect(body.metric).toBe('resource');
    expect(body.searchScope).toEqual(resourceScope);
  });

  it.each([
    ['getRuntimeLogs', 'logs'],
    ['getRuntimeEvents', 'events'],
  ] as const)(
    '%s explains a 501 to a Resource scope',
    async (method, signal) => {
      mockFetchApi.fetch.mockResolvedValueOnce(
        mockNotImplemented('the adapter does not support resource scopes'),
      );

      await expect(
        createClient()[method]('ns', 'proj', 'dev', undefined, {
          resource: 'cache',
        }),
      ).rejects.toThrow(
        `The installed observability module does not support ${signal} for Resources`,
      );
    },
  );

  it('explains a 501 to a Resource metrics query', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockNotImplemented('the adapter does not support resource scopes'),
    );

    await expect(
      createClient().getMetrics('dev', undefined, 'ns', 'proj', {
        resource: 'cache',
      }),
    ).rejects.toThrow(
      'The installed observability module does not support metrics for Resources',
    );
  });

  it('keeps the observer message for a 501 to a component scope', async () => {
    mockFetchApi.fetch.mockResolvedValueOnce(
      mockNotImplemented(
        'the adapter does not support filtering by release line',
      ),
    );

    await expect(
      createClient().getRuntimeLogs('ns', 'proj', 'dev', 'comp', {
        releaseLine: 'next',
      }),
    ).rejects.toThrow('the adapter does not support filtering by release line');
  });
});
