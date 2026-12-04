import { mockServices } from '@backstage/backend-test-utils';
import { createOkResponse, createErrorResponse } from '@openchoreo/test-utils';
import { ComponentInfoService } from './ComponentInfoService';

// ---------------------------------------------------------------------------
// Mock the client-node module
// ---------------------------------------------------------------------------

const mockGET = jest.fn();
const mockPUT = jest.fn();
const mockDELETE = jest.fn();

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({
    GET: mockGET,
    PUT: mockPUT,
    DELETE: mockDELETE,
  })),
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const baseMeta = {
  name: 'api-service',
  namespace: 'test-ns',
  uid: '550e8400-e29b-41d4-a716-446655440000',
  creationTimestamp: '2025-01-06T10:00:00Z',
  labels: {},
  annotations: {
    'openchoreo.dev/display-name': 'API Service',
    'openchoreo.dev/description': 'A test component',
  },
};

const readyCondition = {
  type: 'Ready',
  status: 'True',
  lastTransitionTime: '2025-01-06T10:00:05Z',
  reason: 'Reconciled',
  message: 'Resource is ready',
};

const k8sComponent = {
  metadata: baseMeta,
  spec: {
    owner: { projectName: 'my-project' },
    type: 'Service',
    componentType: 'deployment/go-service',
    autoDeploy: true,
    workflow: {
      name: 'docker-build',
      parameters: {
        repository: {
          url: 'https://github.com/org/repo.git',
          revision: { branch: 'main', commit: 'abc1234' },
          appPath: './services/api',
        },
        dockerfile: 'Dockerfile',
      },
    },
  },
  status: { conditions: [readyCondition] },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mockLogger = mockServices.logger.mock();

function createService() {
  return new ComponentInfoService(mockLogger, 'http://test:8080');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ComponentInfoService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('fetchComponentDetails', () => {
    it('calls new API endpoint and transforms response', async () => {
      mockGET.mockResolvedValueOnce(createOkResponse(k8sComponent));

      const service = createService();
      const result = await service.fetchComponentDetails(
        'test-ns',
        'my-project',
        'api-service',
        'token-123',
      );

      expect(result.name).toBe('api-service');
      expect(result.namespaceName).toBe('test-ns');
      expect(result.projectName).toBe('my-project');
      expect(result.type).toBe('deployment/go-service');
      expect(result.autoDeploy).toBe(true);
      expect(result.uid).toBe('550e8400-e29b-41d4-a716-446655440000');
    });

    it('throws on API error', async () => {
      mockGET.mockResolvedValueOnce(createErrorResponse());

      const service = createService();
      await expect(
        service.fetchComponentDetails(
          'test-ns',
          'my-project',
          'api-service',
          'token-123',
        ),
      ).rejects.toThrow();
    });
  });

  describe('patchComponent', () => {
    it('GETs existing component then PUTs with updated autoDeploy', async () => {
      // First GET returns existing component
      mockGET.mockResolvedValueOnce(createOkResponse(k8sComponent));
      // Then PUT returns updated component
      const updatedComponent = {
        ...k8sComponent,
        spec: { ...k8sComponent.spec, autoDeploy: false },
      };
      mockPUT.mockResolvedValueOnce(createOkResponse(updatedComponent));

      const service = createService();
      const result = await service.patchComponent(
        'test-ns',
        'my-project',
        'api-service',
        false,
        'token-123',
      );

      expect(result.autoDeploy).toBe(false);
      expect(mockGET).toHaveBeenCalledTimes(1);
      expect(mockPUT).toHaveBeenCalledTimes(1);
    });

    it('throws when GET fails', async () => {
      mockGET.mockResolvedValueOnce(createErrorResponse());

      const service = createService();
      await expect(
        service.patchComponent(
          'test-ns',
          'my-project',
          'api-service',
          false,
          'token-123',
        ),
      ).rejects.toThrow();
    });

    it('throws when PUT fails', async () => {
      mockGET.mockResolvedValueOnce(createOkResponse(k8sComponent));
      mockPUT.mockResolvedValueOnce(createErrorResponse());

      const service = createService();
      await expect(
        service.patchComponent(
          'test-ns',
          'my-project',
          'api-service',
          false,
          'token-123',
        ),
      ).rejects.toThrow();
    });
  });

  describe('updateComponentConfig', () => {
    const traits = [
      { kind: 'Trait' as const, name: 'hpa', instanceName: 'my-trait' },
    ];

    it('GETs the component then PUTs it with the new traits', async () => {
      mockGET.mockResolvedValueOnce(createOkResponse(k8sComponent));
      mockPUT.mockResolvedValueOnce(createOkResponse(k8sComponent));

      const service = createService();
      await service.updateComponentConfig(
        'test-ns',
        'api-service',
        traits,
        undefined,
        'token-123',
      );

      expect(mockPUT.mock.calls[0][1].body.spec).toEqual({
        ...k8sComponent.spec,
        traits,
      });
    });

    it('surfaces the API validation message when the PUT is rejected', async () => {
      const message =
        'spec.traits[0].instanceName: Invalid value: "My Trait": ' +
        "spec.traits[0].instanceName in body should match '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$'";
      mockGET.mockResolvedValueOnce(createOkResponse(k8sComponent));
      mockPUT.mockResolvedValueOnce({
        data: undefined,
        error: { code: 'UNPROCESSABLE_CONTENT', error: message },
        response: {
          ok: false,
          status: 422,
          statusText: 'Unprocessable Entity',
        },
      });

      const service = createService();
      await expect(
        service.updateComponentConfig(
          'test-ns',
          'api-service',
          [{ kind: 'Trait', name: 'hpa', instanceName: 'My Trait' }],
          undefined,
          'token-123',
        ),
      ).rejects.toThrow(message);
    });

    it('surfaces the API message when the GET fails', async () => {
      mockGET.mockResolvedValueOnce(
        createErrorResponse(404, 'component "api-service" not found'),
      );

      const service = createService();
      await expect(
        service.updateComponentConfig(
          'test-ns',
          'api-service',
          traits,
          undefined,
          'token-123',
        ),
      ).rejects.toThrow('component "api-service" not found');
      expect(mockPUT).not.toHaveBeenCalled();
    });
  });

  describe('deleteComponent', () => {
    it('calls new API DELETE endpoint', async () => {
      mockDELETE.mockResolvedValueOnce({
        error: undefined,
        response: { ok: true, status: 200 },
      });

      const service = createService();
      await service.deleteComponent(
        'test-ns',
        'my-project',
        'api-service',
        'token-123',
      );

      expect(mockDELETE).toHaveBeenCalledTimes(1);
    });

    it('throws on API error', async () => {
      mockDELETE.mockResolvedValueOnce({
        error: { message: 'fail' },
        response: { ok: false, status: 404, statusText: 'Not Found' },
      });

      const service = createService();
      await expect(
        service.deleteComponent(
          'test-ns',
          'my-project',
          'api-service',
          'token-123',
        ),
      ).rejects.toThrow();
    });
  });
});
