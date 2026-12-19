import { ConflictError, NotFoundError } from '@backstage/errors';
import { mockErrorHandler } from '@backstage/backend-test-utils';
import express from 'express';
import request from 'supertest';
import { createRouter } from './router';
import type { OpenChoreoTokenService } from '@openchoreo/openchoreo-auth';

jest.mock('@openchoreo/openchoreo-auth', () => ({
  createUserTokenMiddleware: jest.fn(
    () => (_req: any, _res: any, next: any) => next(),
  ),
  getUserTokenFromRequest: jest.fn().mockReturnValue('mock-user-token'),
  createRequireAuthMiddleware: jest.fn(
    () => (_req: any, _res: any, next: any) => next(),
  ),
}));

function createMockServices() {
  return {
    environmentInfoService: {
      fetchDeploymentInfo: jest.fn(),
      deleteReleaseBinding: jest.fn(),
      updateReleaseBinding: jest.fn(),
      updateComponentBinding: jest.fn(),
      rolloutRestartReleaseBinding: jest.fn(),
      createComponentRelease: jest.fn(),
      deployRelease: jest.fn(),
      fetchComponentReleaseSchema: jest.fn(),
      fetchComponentRelease: jest.fn(),
      fetchReleaseBindings: jest.fn(),
      applyReleaseBinding: jest.fn(),
      fetchResourceReleaseBindings: jest.fn(),
      fetchResourceEnvironmentInfo: jest.fn(),
      updateResourceReleaseBinding: jest.fn(),
      deleteResourceReleaseBinding: jest.fn(),
      fetchEndpointEnvironmentInfo: jest.fn(),
      updateEndpointReleaseBinding: jest.fn(),
      deleteEndpointReleaseBinding: jest.fn(),
      fetchEndpointResourceTree: jest.fn(),
      fetchEndpointResourceEvents: jest.fn(),
      fetchProjectEnvironmentInfo: jest.fn(),
      fetchProjectReleaseBindings: jest.fn(),
      updateProjectReleaseBinding: jest.fn(),
    },
    cellDiagramInfoService: {
      fetchProjectInfo: jest.fn(),
    },
    buildInfoService: {
      fetchBuilds: jest.fn(),
      triggerBuild: jest.fn(),
    },
    componentInfoService: {
      fetchComponentDetails: jest.fn(),
      patchComponent: jest.fn(),
      fetchComponentTypeSchema: jest.fn(),
      updateComponentConfig: jest.fn(),
      createComponent: jest.fn(),
      deleteComponent: jest.fn(),
      updateReleaseLine: jest.fn(),
    },
    projectInfoService: {
      fetchProjectDetails: jest.fn(),
      fetchProjectDeploymentPipeline: jest.fn(),
      createProject: jest.fn(),
    },
    workloadInfoService: {
      fetchWorkloadInfo: jest.fn(),
      applyWorkload: jest.fn(),
    },
    dashboardInfoService: {
      fetchComponentsBindingsCount: jest.fn(),
    },
    traitInfoService: {
      fetchTraits: jest.fn(),
      fetchTraitSchema: jest.fn(),
      fetchComponentTraits: jest.fn(),
      updateComponentTraits: jest.fn(),
    },
    clusterTraitInfoService: {
      fetchClusterTraits: jest.fn(),
      fetchClusterTraitSchema: jest.fn(),
    },
    clusterComponentTypeInfoService: {
      fetchClusterComponentTypes: jest.fn(),
      fetchClusterComponentTypeSchema: jest.fn(),
    },
    resourceTypeInfoService: {
      fetchResourceTypeSchema: jest.fn(),
    },
    clusterResourceTypeInfoService: {
      fetchClusterResourceTypeSchema: jest.fn(),
    },
    resourceReleaseInfoService: {
      fetchResourceRelease: jest.fn(),
      fetchResourceReleaseSchema: jest.fn(),
    },
    endpointInfoService: {
      fetchEndpointRelease: jest.fn(),
      fetchEndpointReleaseSchema: jest.fn(),
      addEndpointBackend: jest.fn(),
      updateEndpointBackendWeight: jest.fn(),
      removeEndpointBackend: jest.fn(),
      fetchEndpointTypeSchema: jest.fn(),
      fetchClusterEndpointTypeSchema: jest.fn(),
      fetchComponentEndpoints: jest.fn(),
      fetchReleaseLineEndpointDrafts: jest.fn(),
      createComponentEndpoint: jest.fn(),
      updateComponentEndpoint: jest.fn(),
      deleteComponentEndpoint: jest.fn(),
    },
    componentEndpointFollowService: {
      checkPromotion: jest.fn(),
      follow: jest.fn(),
      remove: jest.fn(),
    },
    projectReleaseInfoService: {
      fetchProjectRelease: jest.fn(),
      fetchProjectReleaseSchema: jest.fn(),
    },
    releaseBindingRevisionService: {
      listRevisions: jest.fn(),
      rollback: jest.fn(),
      listResourceRevisions: jest.fn(),
      rollbackResource: jest.fn(),
      deleteRevision: jest.fn(),
      deleteResourceRevision: jest.fn(),
      listProjectRevisions: jest.fn(),
      rollbackProject: jest.fn(),
      deleteProjectRevision: jest.fn(),
      getProjectHistoryLimit: jest.fn(),
      setProjectHistoryLimit: jest.fn(),
      getHistoryLimit: jest.fn(),
      setHistoryLimit: jest.fn(),
      getResourceHistoryLimit: jest.fn(),
      setResourceHistoryLimit: jest.fn(),
    },
    secretReferencesInfoService: {
      fetchSecretReferences: jest.fn(),
    },
    secretsService: {
      listSecrets: jest.fn(),
      getSecret: jest.fn(),
      createSecret: jest.fn(),
      updateSecret: jest.fn(),
      deleteSecret: jest.fn(),
    },
    authzService: {
      checkAccess: jest.fn(),
    },
    dataPlaneInfoService: {
      fetchDataPlanes: jest.fn(),
    },
    clusterDataPlaneInfoService: {
      fetchClusterDataPlanes: jest.fn(),
    },
    platformResourceService: {
      fetchResources: jest.fn(),
      fetchResource: jest.fn(),
      createResource: jest.fn(),
      updateResource: jest.fn(),
      deleteResource: jest.fn(),
    },
    wirelogsInfoService: {
      openStream: jest.fn(),
    },
    versionService: {
      fetchPlatformVersion: jest.fn(),
    },
    annotationStore: {
      getAnnotations: jest.fn(),
      setAnnotations: jest.fn(),
    },
    catalogService: {
      getEntities: jest.fn(),
      getEntityByRef: jest.fn(),
    },
    immediateCatalog: {
      insertEntity: jest.fn(),
    },
    auth: {
      getPluginRequestToken: jest.fn(),
      isPrincipal: jest.fn(),
      authenticate: jest.fn(),
      getLimitedUserToken: jest.fn(),
      getNoneCredentials: jest.fn(),
      getOwnServiceCredentials: jest.fn(),
      listPublicServiceKeys: jest.fn(),
    },
    tokenService: {
      getUserToken: jest.fn().mockReturnValue(undefined),
      getUserTokenRequired: jest.fn(),
      getServiceToken: jest.fn().mockResolvedValue('service-token'),
      hasServiceCredentials: jest.fn().mockReturnValue(false),
    } as jest.Mocked<OpenChoreoTokenService>,
    authEnabled: true,
    wirelogsStreamTimeoutMs: 900_000,
    logger: {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
      child: jest.fn().mockReturnThis(),
    },
  };
}

describe('createRouter', () => {
  let app: express.Express;
  let services: ReturnType<typeof createMockServices>;

  beforeEach(async () => {
    services = createMockServices();
    const router = await createRouter(services as any);
    app = express();
    app.use(router);
    app.use(mockErrorHandler());
  });

  describe('GET /endpoint-resourcetree', () => {
    it("returns an endpoint release binding's resource tree", async () => {
      const tree = { renderedReleases: [{ name: 'rr-1', nodes: [] }] };
      services.environmentInfoService.fetchEndpointResourceTree.mockResolvedValue(
        tree,
      );

      const response = await request(app)
        .get('/endpoint-resourcetree')
        .query({ namespaceName: 'ns', endpointReleaseBindingName: 'erb-1' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(tree);
      expect(
        services.environmentInfoService.fetchEndpointResourceTree,
      ).toHaveBeenCalledWith(
        { namespaceName: 'ns', endpointReleaseBindingName: 'erb-1' },
        'mock-user-token',
      );
    });

    it('returns 400 without the binding name', async () => {
      const response = await request(app)
        .get('/endpoint-resourcetree')
        .query({ namespaceName: 'ns' });

      expect(response.status).toBe(400);
      expect(
        services.environmentInfoService.fetchEndpointResourceTree,
      ).not.toHaveBeenCalled();
    });
  });

  describe('GET /endpoint-resource-events', () => {
    const query = {
      namespaceName: 'ns',
      endpointReleaseBindingName: 'erb-1',
      group: 'gateway.networking.k8s.io',
      version: 'v1',
      kind: 'HTTPRoute',
      name: 'orders-route',
    };

    it("returns the events of a resource in an endpoint release binding's tree", async () => {
      const events = { events: [{ reason: 'Accepted' }] };
      services.environmentInfoService.fetchEndpointResourceEvents.mockResolvedValue(
        events,
      );

      const response = await request(app)
        .get('/endpoint-resource-events')
        .query(query);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(events);
      expect(
        services.environmentInfoService.fetchEndpointResourceEvents,
      ).toHaveBeenCalledWith(query, 'mock-user-token');
    });

    it('returns 400 when a resource coordinate is missing', async () => {
      const { kind: _kind, ...withoutKind } = query;
      const response = await request(app)
        .get('/endpoint-resource-events')
        .query(withoutKind);

      expect(response.status).toBe(400);
      expect(
        services.environmentInfoService.fetchEndpointResourceEvents,
      ).not.toHaveBeenCalled();
    });
  });

  describe('GET /platform-version', () => {
    it('should return the platform version on success', async () => {
      const mockVersion = {
        name: 'openchoreo-api',
        version: 'v1.2.0',
        gitRevision: 'abc12345',
        buildTime: '2025-01-06T10:00:00Z',
        goOS: 'linux',
        goArch: 'amd64',
        goVersion: 'go1.24.2',
      };
      services.versionService.fetchPlatformVersion.mockResolvedValue(
        mockVersion,
      );

      const response = await request(app).get('/platform-version');

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockVersion);
    });

    it('should return 500 when the upstream call fails', async () => {
      services.versionService.fetchPlatformVersion.mockRejectedValue(
        new Error('upstream unavailable'),
      );

      const response = await request(app).get('/platform-version');

      expect(response.status).toBe(500);
    });
  });

  describe('GET /deploy', () => {
    it('should return deployment info on success', async () => {
      const mockDeployment = {
        environments: [
          { name: 'dev', status: 'active' },
          { name: 'prod', status: 'pending' },
        ],
      };
      services.environmentInfoService.fetchDeploymentInfo.mockResolvedValue(
        mockDeployment,
      );

      const response = await request(app).get('/deploy').query({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockDeployment);
      expect(
        services.environmentInfoService.fetchDeploymentInfo,
      ).toHaveBeenCalledWith(
        {
          componentName: 'my-component',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        },
        'mock-user-token',
      );
    });

    it('should return 400 when required query parameters are missing', async () => {
      const response = await request(app).get('/deploy').query({
        componentName: 'my-component',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'componentName, projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('GET /builds', () => {
    it('should return builds on success', async () => {
      const mockBuilds = {
        builds: [
          { id: 'build-1', status: 'success' },
          { id: 'build-2', status: 'running' },
        ],
      };
      services.buildInfoService.fetchBuilds.mockResolvedValue(mockBuilds);

      const response = await request(app).get('/builds').query({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockBuilds);
      expect(services.buildInfoService.fetchBuilds).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        undefined,
        'mock-user-token',
      );
    });

    it('passes the release line of the request', async () => {
      services.buildInfoService.fetchBuilds.mockResolvedValue([]);

      await request(app).get('/builds').query({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
        releaseLine: 'next',
      });

      expect(services.buildInfoService.fetchBuilds).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        'next',
        'mock-user-token',
      );
    });

    it('leaves the main line out of the request', async () => {
      services.buildInfoService.fetchBuilds.mockResolvedValue([]);

      await request(app).get('/builds').query({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
        releaseLine: 'main',
      });

      expect(services.buildInfoService.fetchBuilds).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        undefined,
        'mock-user-token',
      );
    });

    it('should return 400 when required query parameters are missing', async () => {
      const response = await request(app).get('/builds').query({
        componentName: 'my-component',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'componentName, projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('POST /builds', () => {
    it('should trigger a build on success', async () => {
      const mockResult = { buildId: 'build-3', status: 'queued' };
      services.buildInfoService.triggerBuild.mockResolvedValue(mockResult);

      const response = await request(app).post('/builds').send({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
        commit: 'abc123',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
      expect(services.buildInfoService.triggerBuild).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        'abc123',
        'mock-user-token',
      );
    });

    it('should return 400 when required body fields are missing', async () => {
      const response = await request(app).post('/builds').send({
        componentName: 'my-component',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'componentName, projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('POST /release-lines', () => {
    it.each([
      ['main', 'main is the implicit line of every component'],
      ['default', "default is reserved, the component's implicit line is main"],
    ])('rejects a line named %s', async (name, message) => {
      const response = await request(app)
        .post('/release-lines')
        .send({
          componentName: 'my-component',
          namespaceName: 'my-namespace',
          releaseLine: { metadata: { name } },
        });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({ message }),
      });
    });
  });

  describe('PUT /release-line', () => {
    it("adds the line to the catalog with its component's repository and its own branch", async () => {
      services.componentInfoService.updateReleaseLine.mockResolvedValue({
        metadata: { name: 'next' },
        spec: {
          owner: { projectName: 'my-project', componentName: 'my-component' },
          workflow: {
            parameters: {
              repository: { revision: { branch: 'release-next' } },
            },
          },
        },
      });
      services.componentInfoService.fetchComponentDetails.mockResolvedValue({
        name: 'my-component',
        componentWorkflow: {
          name: 'dockerfile-builder',
          parameters: {
            repository: {
              url: 'https://github.com/org/repo',
              revision: { branch: 'main' },
            },
          },
        },
      });
      services.catalogService.getEntityByRef.mockResolvedValue({
        spec: { owner: 'group:default/team' },
      });

      const response = await request(app)
        .put('/release-line')
        .send({
          componentName: 'my-component',
          namespaceName: 'my-namespace',
          releaseLineName: 'next',
          releaseLine: { spec: {} },
        });

      expect(response.status).toBe(200);
      expect(
        services.componentInfoService.fetchComponentDetails,
      ).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        'mock-user-token',
      );
      const [entity] = services.immediateCatalog.insertEntity.mock.calls[0];
      expect(entity.metadata.annotations).toEqual(
        expect.objectContaining({
          'backstage.io/source-location':
            'url:https://github.com/org/repo/tree/release-next/',
          'openchoreo.io/branch': 'release-next',
        }),
      );
    });
  });

  describe('GET /component', () => {
    it('should return component details on success', async () => {
      const mockComponent = {
        name: 'my-component',
        type: 'service',
        autoDeploy: true,
      };
      services.componentInfoService.fetchComponentDetails.mockResolvedValue(
        mockComponent,
      );

      const response = await request(app).get('/component').query({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockComponent);
      expect(
        services.componentInfoService.fetchComponentDetails,
      ).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        'mock-user-token',
      );
    });

    it('should return 400 when required query parameters are missing', async () => {
      const response = await request(app).get('/component').query({
        componentName: 'my-component',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'componentName, projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('PATCH /component', () => {
    it('should patch component on success', async () => {
      const mockResult = { success: true, autoDeploy: false };
      services.componentInfoService.patchComponent.mockResolvedValue(
        mockResult,
      );

      const response = await request(app).patch('/component').send({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
        autoDeploy: false,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
      expect(services.componentInfoService.patchComponent).toHaveBeenCalledWith(
        'my-namespace',
        'my-project',
        'my-component',
        false,
        'mock-user-token',
      );
    });

    it('should return 400 when required body fields are missing', async () => {
      const response = await request(app).patch('/component').send({
        componentName: 'my-component',
        autoDeploy: true,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'componentName, projectName and namespaceName are required',
          ),
        }),
      });
    });

    it('should return 400 when autoDeploy is not a boolean', async () => {
      const response = await request(app).patch('/component').send({
        componentName: 'my-component',
        projectName: 'my-project',
        namespaceName: 'my-namespace',
        autoDeploy: 'yes',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'autoDeploy must be a boolean value',
          ),
        }),
      });
    });
  });

  describe('GET /project', () => {
    it('should return project details on success', async () => {
      const mockProject = {
        name: 'my-project',
        namespace: 'my-namespace',
        components: [],
      };
      services.projectInfoService.fetchProjectDetails.mockResolvedValue(
        mockProject,
      );

      const response = await request(app).get('/project').query({
        projectName: 'my-project',
        namespaceName: 'my-namespace',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockProject);
      expect(
        services.projectInfoService.fetchProjectDetails,
      ).toHaveBeenCalledWith('my-namespace', 'my-project', 'mock-user-token');
    });

    it('should return 400 when required query parameters are missing', async () => {
      const response = await request(app).get('/project').query({
        projectName: 'my-project',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('GET /secrets', () => {
    it('returns secrets for the namespace', async () => {
      const list = {
        items: [{ name: 's1' }],
        totalCount: 1,
        page: 1,
        pageSize: 100,
      };
      services.secretsService.listSecrets.mockResolvedValue(list);

      const response = await request(app)
        .get('/secrets')
        .query({ namespaceName: 'ns' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(list);
      expect(services.secretsService.listSecrets).toHaveBeenCalledWith(
        'ns',
        'mock-user-token',
      );
    });

    it('returns 400 when namespaceName is missing', async () => {
      const response = await request(app).get('/secrets');
      expect(response.status).toBe(400);
      expect(services.secretsService.listSecrets).not.toHaveBeenCalled();
    });
  });

  describe('GET /secrets/:secretName', () => {
    it('returns a single secret', async () => {
      const secret = { name: 's1', namespace: 'ns', keys: ['k1'] };
      services.secretsService.getSecret.mockResolvedValue(secret);

      const response = await request(app)
        .get('/secrets/s1')
        .query({ namespaceName: 'ns' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(secret);
      expect(services.secretsService.getSecret).toHaveBeenCalledWith(
        'ns',
        's1',
        'mock-user-token',
      );
    });

    it('returns 400 when namespaceName is missing', async () => {
      const response = await request(app).get('/secrets/s1');
      expect(response.status).toBe(400);
    });
  });

  describe('POST /secrets', () => {
    const validBody = {
      secretName: 's1',
      secretType: 'Opaque',
      targetPlane: { kind: 'DataPlane', name: 'dp' },
      data: { k: 'v' },
    };

    it('creates a secret on valid request', async () => {
      const created = { name: 's1', namespace: 'ns', keys: ['k'] };
      services.secretsService.createSecret.mockResolvedValue(created);

      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send(validBody);

      expect(response.status).toBe(201);
      expect(response.body).toEqual(created);
      expect(services.secretsService.createSecret).toHaveBeenCalledWith(
        'ns',
        validBody,
        'mock-user-token',
      );
    });

    it('rejects when namespaceName is missing', async () => {
      const response = await request(app).post('/secrets').send(validBody);
      expect(response.status).toBe(400);
    });

    it('rejects when required body fields are missing', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ secretName: 's1' });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain('are required');
    });

    it('rejects unsupported secretType', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, secretType: 'NotARealType' });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'secretType must be one of',
      );
    });

    it('rejects when targetPlane.kind/name are missing', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, targetPlane: { kind: 'DataPlane' } });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'targetPlane.kind and targetPlane.name are required',
      );
    });

    it('rejects unsupported targetPlane.kind', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({
          ...validBody,
          targetPlane: { kind: 'NotAPlane', name: 'dp' },
        });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'targetPlane.kind must be one of',
      );
    });

    it.each(['ObservabilityPlane', 'ClusterObservabilityPlane'])(
      'accepts %s as targetPlane.kind',
      async kind => {
        services.secretsService.createSecret.mockResolvedValue({
          name: 's1',
          namespace: 'ns',
          keys: ['k'],
        });

        const response = await request(app)
          .post('/secrets')
          .query({ namespaceName: 'ns' })
          .send({ ...validBody, targetPlane: { kind, name: 'default' } });

        expect(response.status).toBe(201);
      },
    );

    it('rejects when data is not an object', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, data: ['k', 'v'] });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain('data must be an object');
    });

    it('rejects when a data value is not a string', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, data: { good: 'v', bad: 42 } });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'data.bad must be a string',
      );
    });

    it('rejects when a data value is null', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, data: { good: 'v', bad: null } });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'data.bad must be a string',
      );
    });

    it('rejects when labels is not an object', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, labels: ['a', 'b'] });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain('labels must be an object');
    });

    it('rejects when a label value is not a string', async () => {
      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, labels: { team: 1 } });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'labels.team must be a string',
      );
    });

    it('forwards labels to the service when provided', async () => {
      const created = { name: 's1', namespace: 'ns', keys: ['k'] };
      services.secretsService.createSecret.mockResolvedValue(created);
      const labels = { 'openriti.dev/secret-type': 'git-credentials' };

      const response = await request(app)
        .post('/secrets')
        .query({ namespaceName: 'ns' })
        .send({ ...validBody, labels });

      expect(response.status).toBe(201);
      expect(services.secretsService.createSecret).toHaveBeenCalledWith(
        'ns',
        { ...validBody, labels },
        'mock-user-token',
      );
    });
  });

  describe('PUT /secrets/:secretName', () => {
    it('updates a secret on a valid request', async () => {
      const updated = { name: 's1', namespace: 'ns', keys: ['k'] };
      services.secretsService.updateSecret.mockResolvedValue(updated);

      const response = await request(app)
        .put('/secrets/s1')
        .query({ namespaceName: 'ns' })
        .send({ data: { k: 'v' } });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(updated);
      expect(services.secretsService.updateSecret).toHaveBeenCalledWith(
        'ns',
        's1',
        { data: { k: 'v' } },
        'mock-user-token',
      );
    });

    it('rejects when namespaceName is missing', async () => {
      const response = await request(app)
        .put('/secrets/s1')
        .send({ data: { k: 'v' } });
      expect(response.status).toBe(400);
      expect(services.secretsService.updateSecret).not.toHaveBeenCalled();
    });

    it('rejects when data is not an object', async () => {
      const response = await request(app)
        .put('/secrets/s1')
        .query({ namespaceName: 'ns' })
        .send({ data: ['k', 'v'] });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain('data must be an object');
    });

    it('rejects when a label value is not a string', async () => {
      const response = await request(app)
        .put('/secrets/s1')
        .query({ namespaceName: 'ns' })
        .send({ data: { k: 'v' }, labels: { team: 1 } });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(
        'labels.team must be a string',
      );
    });

    it('forwards labels to the service when provided', async () => {
      const updated = { name: 's1', namespace: 'ns', keys: ['k'] };
      services.secretsService.updateSecret.mockResolvedValue(updated);
      const labels = { 'openriti.dev/secret-type': 'git-credentials' };

      const response = await request(app)
        .put('/secrets/s1')
        .query({ namespaceName: 'ns' })
        .send({ data: { k: 'v' }, labels });

      expect(response.status).toBe(200);
      expect(services.secretsService.updateSecret).toHaveBeenCalledWith(
        'ns',
        's1',
        { data: { k: 'v' }, labels },
        'mock-user-token',
      );
    });
  });

  describe('DELETE /secrets/:secretName', () => {
    it('deletes a secret and returns 204', async () => {
      services.secretsService.deleteSecret.mockResolvedValue(undefined);

      const response = await request(app)
        .delete('/secrets/s1')
        .query({ namespaceName: 'ns' });

      expect(response.status).toBe(204);
      expect(services.secretsService.deleteSecret).toHaveBeenCalledWith(
        'ns',
        's1',
        'mock-user-token',
      );
    });

    it('returns 400 when namespaceName is missing', async () => {
      const response = await request(app).delete('/secrets/s1');
      expect(response.status).toBe(400);
      expect(services.secretsService.deleteSecret).not.toHaveBeenCalled();
    });
  });

  describe('POST /rollout-restart-binding', () => {
    it('restarts a binding and returns the result', async () => {
      const mockResult = { status: 'restarted' };
      services.environmentInfoService.rolloutRestartReleaseBinding.mockResolvedValue(
        mockResult,
      );

      const response = await request(app)
        .post('/rollout-restart-binding')
        .send({
          componentName: 'my-component',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          bindingName: 'my-binding',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockResult);
      expect(
        services.environmentInfoService.rolloutRestartReleaseBinding,
      ).toHaveBeenCalledWith(
        {
          componentName: 'my-component',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          bindingName: 'my-binding',
        },
        'mock-user-token',
      );
    });

    it('returns 400 when required body fields are missing', async () => {
      const response = await request(app)
        .post('/rollout-restart-binding')
        .send({ componentName: 'my-component' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'componentName, projectName, namespaceName and bindingName are required',
          ),
        }),
      });
    });
  });

  describe('GET /release-binding-revisions', () => {
    it('lists the revisions of a binding', async () => {
      const revisions = [{ metadata: { name: 'api-dev-r1' } }];
      services.releaseBindingRevisionService.listRevisions.mockResolvedValue(
        revisions,
      );

      const response = await request(app)
        .get('/release-binding-revisions')
        .query({
          namespaceName: 'my-namespace',
          componentName: 'api',
          environment: 'development',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(revisions);
      expect(
        services.releaseBindingRevisionService.listRevisions,
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'my-namespace',
          componentName: 'api',
          environment: 'development',
        },
        'mock-user-token',
      );
    });

    it('passes the binding name through', async () => {
      services.releaseBindingRevisionService.listRevisions.mockResolvedValue(
        [],
      );

      const response = await request(app)
        .get('/release-binding-revisions')
        .query({
          namespaceName: 'my-namespace',
          componentName: 'api',
          environment: 'development',
          bindingName: 'api-next-development',
        });

      expect(response.status).toBe(200);
      expect(
        services.releaseBindingRevisionService.listRevisions,
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'my-namespace',
          componentName: 'api',
          environment: 'development',
          bindingName: 'api-next-development',
        },
        'mock-user-token',
      );
    });

    it('returns 400 without an environment', async () => {
      const response = await request(app)
        .get('/release-binding-revisions')
        .query({ namespaceName: 'my-namespace', componentName: 'api' });

      expect(response.status).toBe(400);
    });
  });

  describe('/binding-revision-history-limit', () => {
    const limit = { bindingLimit: 5, environmentLimit: 10 };

    it.each([
      [undefined, 'getHistoryLimit'],
      ['component', 'getHistoryLimit'],
      ['resource', 'getResourceHistoryLimit'],
    ] as const)('GET with kind %s reads through %s', async (kind, method) => {
      services.releaseBindingRevisionService[method].mockResolvedValue(limit);

      const response = await request(app)
        .get('/binding-revision-history-limit')
        .query({
          namespaceName: 'ns',
          bindingName: 'api-dev',
          ...(kind ? { kind } : {}),
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(limit);
      expect(
        services.releaseBindingRevisionService[method],
      ).toHaveBeenCalledWith(
        { namespaceName: 'ns', bindingName: 'api-dev' },
        'mock-user-token',
      );
    });

    it('GET returns 400 without a binding name or with an unknown kind', async () => {
      const missing = await request(app)
        .get('/binding-revision-history-limit')
        .query({ namespaceName: 'ns' });
      expect(missing.status).toBe(400);

      const unknown = await request(app)
        .get('/binding-revision-history-limit')
        .query({ namespaceName: 'ns', bindingName: 'b', kind: 'endpoint' });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.message).toContain('kind');
    });

    it.each([
      ['component', 'setHistoryLimit', 7],
      ['resource', 'setResourceHistoryLimit', 0],
      ['component', 'setHistoryLimit', null],
    ] as const)(
      'PUT with kind %s through %s sets the limit to %s',
      async (kind, method, value) => {
        const saved = { bindingLimit: value, environmentLimit: 10 };
        services.releaseBindingRevisionService[method].mockResolvedValue(saved);

        const response = await request(app)
          .put('/binding-revision-history-limit')
          .send({
            namespaceName: 'ns',
            bindingName: 'api-dev',
            kind,
            limit: value,
          });

        expect(response.status).toBe(200);
        expect(response.body).toEqual(saved);
        expect(
          services.releaseBindingRevisionService[method],
        ).toHaveBeenCalledWith(
          { namespaceName: 'ns', bindingName: 'api-dev', limit: value },
          'mock-user-token',
        );
      },
    );

    it.each([
      [{ namespaceName: 'ns', limit: 5 }, 'bindingName'],
      [{ namespaceName: 'ns', bindingName: 'b' }, 'limit is required'],
      [{ namespaceName: 'ns', bindingName: 'b', limit: -1 }, 'limit must be'],
      [{ namespaceName: 'ns', bindingName: 'b', limit: 1.5 }, 'limit must be'],
      [{ namespaceName: 'ns', bindingName: 'b', limit: '5' }, 'limit must be'],
      [{ namespaceName: 'ns', bindingName: 'b', limit: 1001 }, 'limit must be'],
      [{ namespaceName: 'ns', bindingName: 'b', limit: 5, kind: 'x' }, 'kind'],
    ])('PUT returns 400 for %j', async (body, message) => {
      const response = await request(app)
        .put('/binding-revision-history-limit')
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(message);
      expect(
        services.releaseBindingRevisionService.setHistoryLimit,
      ).not.toHaveBeenCalled();
      expect(
        services.releaseBindingRevisionService.setResourceHistoryLimit,
      ).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['/delete-release-binding-revision', 'deleteRevision'],
    ['/delete-resource-release-binding-revision', 'deleteResourceRevision'],
    ['/delete-project-release-binding-revision', 'deleteProjectRevision'],
  ] as const)('POST %s', (path, method) => {
    it('checks or deletes the named revision', async () => {
      const result = { revisionName: 'api-dev-r2', revision: 2, dryRun: true };
      services.releaseBindingRevisionService[method].mockResolvedValue(result);

      const response = await request(app).post(path).send({
        namespaceName: 'ns',
        bindingName: 'api-dev',
        revisionName: 'api-dev-r2',
        dryRun: true,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(result);
      expect(
        services.releaseBindingRevisionService[method],
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'ns',
          bindingName: 'api-dev',
          revisionName: 'api-dev-r2',
          dryRun: true,
        },
        'mock-user-token',
      );
    });

    it('deletes when dryRun is omitted', async () => {
      services.releaseBindingRevisionService[method].mockResolvedValue({});

      await request(app).post(path).send({
        namespaceName: 'ns',
        bindingName: 'api-dev',
        revisionName: 'api-dev-r2',
      });

      expect(
        services.releaseBindingRevisionService[method],
      ).toHaveBeenCalledWith(
        expect.objectContaining({ dryRun: false }),
        'mock-user-token',
      );
    });

    it.each([
      [{ namespaceName: 'ns', bindingName: 'b' }, 'revisionName'],
      [
        {
          namespaceName: 'ns',
          bindingName: 'b',
          revisionName: 'b-r2',
          dryRun: 'yes',
        },
        'dryRun',
      ],
    ])('returns 400 for %j', async (body, message) => {
      const response = await request(app).post(path).send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(message);
      expect(
        services.releaseBindingRevisionService[method],
      ).not.toHaveBeenCalled();
    });
  });

  describe('POST /rollback-release-binding', () => {
    it('previews a rollback', async () => {
      const preview = { dryRun: true, revision: 4, warnings: [], changes: [] };
      services.releaseBindingRevisionService.rollback.mockResolvedValue(
        preview,
      );

      const response = await request(app)
        .post('/rollback-release-binding')
        .send({
          namespaceName: 'my-namespace',
          bindingName: 'api-dev',
          revision: 2,
          dryRun: true,
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(preview);
      expect(
        services.releaseBindingRevisionService.rollback,
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'my-namespace',
          bindingName: 'api-dev',
          revision: 2,
          dryRun: true,
        },
        'mock-user-token',
      );
    });

    it('passes a trimmed message through', async () => {
      services.releaseBindingRevisionService.rollback.mockResolvedValue({});

      await request(app).post('/rollback-release-binding').send({
        namespaceName: 'ns',
        bindingName: 'api-dev',
        revision: 2,
        message: '  Payments failing since r4  ',
      });

      expect(
        services.releaseBindingRevisionService.rollback,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Payments failing since r4' }),
        'mock-user-token',
      );
    });

    it('applies the rollback when dryRun is omitted', async () => {
      services.releaseBindingRevisionService.rollback.mockResolvedValue({});

      await request(app)
        .post('/rollback-release-binding')
        .send({ namespaceName: 'ns', bindingName: 'api-dev', revision: 2 });

      expect(
        services.releaseBindingRevisionService.rollback,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ dryRun: false }),
        'mock-user-token',
      );
    });

    it.each([
      [{ namespaceName: 'ns', revision: 2 }, 'namespaceName and bindingName'],
      [{ namespaceName: 'ns', bindingName: 'b', revision: 0 }, 'revision'],
      [{ namespaceName: 'ns', bindingName: 'b', revision: '2' }, 'revision'],
      [
        { namespaceName: 'ns', bindingName: 'b', revision: 2, dryRun: 'yes' },
        'dryRun',
      ],
      [
        { namespaceName: 'ns', bindingName: 'b', revision: 2, message: 7 },
        'message must be a string',
      ],
      [
        {
          namespaceName: 'ns',
          bindingName: 'b',
          revision: 2,
          message: 'x'.repeat(1025),
        },
        'message must be at most 1024 characters',
      ],
    ])('returns 400 for %j', async (body, message) => {
      const response = await request(app)
        .post('/rollback-release-binding')
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(message);
      expect(
        services.releaseBindingRevisionService.rollback,
      ).not.toHaveBeenCalled();
    });

    it('passes a conflict code through to the client', async () => {
      services.releaseBindingRevisionService.rollback.mockRejectedValue(
        Object.assign(new ConflictError('release api-aaa has been deleted'), {
          code: 'RELEASE_DELETED',
        }),
      );

      const response = await request(app)
        .post('/rollback-release-binding')
        .send({ namespaceName: 'ns', bindingName: 'api-dev', revision: 1 });

      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        name: 'ConflictError',
        code: 'RELEASE_DELETED',
        message: 'release api-aaa has been deleted',
      });
    });
  });

  describe('GET /resource-release-binding-revisions', () => {
    it('lists the revisions of a resource binding', async () => {
      const revisions = [{ metadata: { name: 'db-dev-r1' } }];
      services.releaseBindingRevisionService.listResourceRevisions.mockResolvedValue(
        revisions,
      );

      const response = await request(app)
        .get('/resource-release-binding-revisions')
        .query({
          namespaceName: 'my-namespace',
          resourceName: 'db',
          environment: 'development',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(revisions);
      expect(
        services.releaseBindingRevisionService.listResourceRevisions,
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'my-namespace',
          resourceName: 'db',
          environment: 'development',
        },
        'mock-user-token',
      );
    });

    it('returns 400 without a resourceName', async () => {
      const response = await request(app)
        .get('/resource-release-binding-revisions')
        .query({ namespaceName: 'my-namespace', environment: 'development' });

      expect(response.status).toBe(400);
      expect(
        services.releaseBindingRevisionService.listResourceRevisions,
      ).not.toHaveBeenCalled();
    });
  });

  describe('GET /project-release-binding-revisions', () => {
    it('lists the revisions of a project binding', async () => {
      const revisions = [{ metadata: { name: 'shop-dev-r1' } }];
      services.releaseBindingRevisionService.listProjectRevisions.mockResolvedValue(
        revisions,
      );

      const response = await request(app)
        .get('/project-release-binding-revisions')
        .query({
          namespaceName: 'my-namespace',
          projectName: 'shop',
          environment: 'development',
          bindingName: 'shop-development',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(revisions);
      expect(
        services.releaseBindingRevisionService.listProjectRevisions,
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'my-namespace',
          projectName: 'shop',
          environment: 'development',
          bindingName: 'shop-development',
        },
        'mock-user-token',
      );
    });

    it('returns 400 without a projectName', async () => {
      const response = await request(app)
        .get('/project-release-binding-revisions')
        .query({ namespaceName: 'my-namespace', environment: 'development' });

      expect(response.status).toBe(400);
      expect(
        services.releaseBindingRevisionService.listProjectRevisions,
      ).not.toHaveBeenCalled();
    });
  });

  describe('POST /rollback-project-release-binding', () => {
    it('applies a project rollback with its message and expected generation', async () => {
      const result = { dryRun: false, revision: 1, warnings: [], changes: [] };
      services.releaseBindingRevisionService.rollbackProject.mockResolvedValue(
        result,
      );

      const response = await request(app)
        .post('/rollback-project-release-binding')
        .send({
          namespaceName: 'my-namespace',
          bindingName: 'shop-development',
          revision: 1,
          dryRun: false,
          message: 'r4 broke the cache',
          expectedBindingGeneration: 7,
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(result);
      expect(
        services.releaseBindingRevisionService.rollbackProject,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          namespaceName: 'my-namespace',
          bindingName: 'shop-development',
          revision: 1,
          dryRun: false,
          message: 'r4 broke the cache',
          expectedBindingGeneration: 7,
        }),
        'mock-user-token',
      );
      expect(
        services.releaseBindingRevisionService.rollback,
      ).not.toHaveBeenCalled();
      expect(
        services.releaseBindingRevisionService.rollbackResource,
      ).not.toHaveBeenCalled();
    });

    it('returns 400 for a non-integer revision', async () => {
      const response = await request(app)
        .post('/rollback-project-release-binding')
        .send({ namespaceName: 'ns', bindingName: 'b', revision: 1.5 });

      expect(response.status).toBe(400);
      expect(
        services.releaseBindingRevisionService.rollbackProject,
      ).not.toHaveBeenCalled();
    });
  });

  describe('POST /rollback-resource-release-binding', () => {
    it('previews a resource rollback', async () => {
      const preview = { dryRun: true, revision: 2, warnings: [], changes: [] };
      services.releaseBindingRevisionService.rollbackResource.mockResolvedValue(
        preview,
      );

      const response = await request(app)
        .post('/rollback-resource-release-binding')
        .send({
          namespaceName: 'my-namespace',
          bindingName: 'db-dev',
          revision: 1,
          dryRun: true,
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(preview);
      expect(
        services.releaseBindingRevisionService.rollbackResource,
      ).toHaveBeenCalledWith(
        {
          namespaceName: 'my-namespace',
          bindingName: 'db-dev',
          revision: 1,
          dryRun: true,
        },
        'mock-user-token',
      );
      expect(
        services.releaseBindingRevisionService.rollback,
      ).not.toHaveBeenCalled();
    });

    it.each([
      [{ namespaceName: 'ns', revision: 2 }, 'namespaceName and bindingName'],
      [{ namespaceName: 'ns', bindingName: 'b', revision: -1 }, 'revision'],
      [
        { namespaceName: 'ns', bindingName: 'b', revision: 2, dryRun: 1 },
        'dryRun',
      ],
    ])('returns 400 for %j', async (body, message) => {
      const response = await request(app)
        .post('/rollback-resource-release-binding')
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.message).toContain(message);
      expect(
        services.releaseBindingRevisionService.rollbackResource,
      ).not.toHaveBeenCalled();
    });

    it('passes a conflict code through to the client', async () => {
      services.releaseBindingRevisionService.rollbackResource.mockRejectedValue(
        Object.assign(new ConflictError('binding changed'), {
          code: 'CONCURRENT_MODIFICATION',
        }),
      );

      const response = await request(app)
        .post('/rollback-resource-release-binding')
        .send({ namespaceName: 'ns', bindingName: 'db-dev', revision: 1 });

      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        code: 'CONCURRENT_MODIFICATION',
      });
    });
  });

  describe("a component's Endpoints follow it", () => {
    const followed = {
      bound: [{ endpoint: 'orders-api', releaseName: 'orders-api-r1' }],
      removed: [],
      skipped: [],
      failed: [],
    };
    const owner = {
      componentName: 'orders',
      projectName: 'shop',
      namespaceName: 'acme',
    };

    it('moves them from the source environment on a promote', async () => {
      services.environmentInfoService.updateReleaseBinding.mockResolvedValue({
        metadata: { name: 'orders-staging' },
      });
      services.componentEndpointFollowService.follow.mockResolvedValue(
        followed,
      );

      const response = await request(app)
        .put('/update-release-binding')
        .send({
          ...owner,
          environment: 'staging',
          releaseName: 'orders-r3',
          sourceEnvironment: 'dev',
        });

      expect(response.status).toBe(200);
      expect(
        services.componentEndpointFollowService.follow,
      ).toHaveBeenCalledWith(
        {
          ...owner,
          releaseLine: undefined,
          environment: 'staging',
          action: 'promote',
          sourceEnvironment: 'dev',
        },
        'mock-user-token',
      );
      expect(response.body).toEqual({
        metadata: { name: 'orders-staging' },
        endpoints: followed,
      });
    });

    it('checks them before promoting the component', async () => {
      services.environmentInfoService.updateReleaseBinding.mockResolvedValue(
        {},
      );
      services.componentEndpointFollowService.follow.mockResolvedValue(
        followed,
      );

      await request(app)
        .put('/update-release-binding')
        .send({
          ...owner,
          environment: 'staging',
          releaseName: 'orders-r3',
          sourceEnvironment: 'dev',
        });

      expect(
        services.componentEndpointFollowService.checkPromotion,
      ).toHaveBeenCalledWith(
        {
          ...owner,
          releaseLine: undefined,
          environment: 'staging',
          sourceEnvironment: 'dev',
        },
        'mock-user-token',
      );
      expect(
        services.componentEndpointFollowService.checkPromotion.mock
          .invocationCallOrder[0],
      ).toBeLessThan(
        services.environmentInfoService.updateReleaseBinding.mock
          .invocationCallOrder[0],
      );
    });

    it('rejects a promotion, changing nothing, when an Endpoint is not deployed in the source', async () => {
      services.componentEndpointFollowService.checkPromotion.mockRejectedValue(
        new ConflictError(
          "Can't promote orders to staging: Endpoint orders-api isn't deployed in dev.",
        ),
      );

      const response = await request(app)
        .put('/update-release-binding')
        .send({
          ...owner,
          environment: 'staging',
          releaseName: 'orders-r3',
          sourceEnvironment: 'dev',
        });

      expect(response.status).toBe(409);
      expect(response.body.error.message).toContain(
        "Endpoint orders-api isn't deployed in dev",
      );
      expect(
        services.environmentInfoService.updateReleaseBinding,
      ).not.toHaveBeenCalled();
      expect(
        services.componentEndpointFollowService.follow,
      ).not.toHaveBeenCalled();
    });

    it("rejects a promotion when the Endpoints can't be checked", async () => {
      services.componentEndpointFollowService.checkPromotion.mockRejectedValue(
        new Error('forbidden'),
      );

      const response = await request(app)
        .put('/update-release-binding')
        .send({
          ...owner,
          environment: 'staging',
          releaseName: 'orders-r3',
          sourceEnvironment: 'dev',
        });

      expect(response.status).toBe(500);
      expect(
        services.environmentInfoService.updateReleaseBinding,
      ).not.toHaveBeenCalled();
    });

    it('deploys them without a source environment', async () => {
      services.environmentInfoService.updateReleaseBinding.mockResolvedValue(
        {},
      );
      services.componentEndpointFollowService.follow.mockResolvedValue(
        followed,
      );

      await request(app)
        .put('/update-release-binding')
        .send({ ...owner, environment: 'dev', releaseName: 'orders-r3' });

      expect(
        services.componentEndpointFollowService.follow.mock.calls[0][0],
      ).toMatchObject({ environment: 'dev', action: 'deploy' });
      expect(
        services.componentEndpointFollowService.checkPromotion,
      ).not.toHaveBeenCalled();
    });

    it("reports, without failing the deploy, when they can't be read", async () => {
      services.environmentInfoService.updateReleaseBinding.mockResolvedValue(
        {},
      );
      services.componentEndpointFollowService.follow.mockRejectedValue(
        new Error('forbidden'),
      );

      const response = await request(app)
        .put('/update-release-binding')
        .send({ ...owner, environment: 'dev', releaseName: 'orders-r3' });

      expect(response.status).toBe(200);
      expect(response.body.endpoints.failed).toEqual([
        { endpoint: '', reason: 'forbidden' },
      ]);
    });

    it('leaves them alone when the component deploy fails', async () => {
      services.environmentInfoService.updateReleaseBinding.mockRejectedValue(
        new ConflictError('taken'),
      );

      const response = await request(app)
        .put('/update-release-binding')
        .send({ ...owner, environment: 'dev', releaseName: 'orders-r3' });

      expect(response.status).toBe(409);
      expect(
        services.componentEndpointFollowService.follow,
      ).not.toHaveBeenCalled();
    });

    it.each(['Undeploy', 'Suspend', 'Active'])(
      'leaves them as they are when the component is set to %s',
      async releaseState => {
        services.environmentInfoService.updateComponentBinding.mockResolvedValue(
          [],
        );

        const response = await request(app)
          .patch('/update-binding')
          .send({ ...owner, bindingName: 'orders-staging', releaseState });

        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
        expect(
          services.componentEndpointFollowService.remove,
        ).not.toHaveBeenCalled();
        expect(
          services.componentEndpointFollowService.follow,
        ).not.toHaveBeenCalled();
      },
    );

    // deleteReleaseBinding runs its beforeDelete step once the binding is found.
    const deletesBinding = () =>
      services.environmentInfoService.deleteReleaseBinding.mockImplementation(
        async (
          _request: unknown,
          _token: unknown,
          beforeDelete?: () => Promise<void>,
        ) => {
          await beforeDelete?.();
          return [];
        },
      );

    it('removes them when the deployment is removed', async () => {
      deletesBinding();
      services.componentEndpointFollowService.remove.mockResolvedValue(
        followed,
      );

      const response = await request(app)
        .delete('/delete-release-binding')
        .send({ ...owner, environment: 'staging' });

      expect(response.status).toBe(200);
      expect(
        services.componentEndpointFollowService.remove,
      ).toHaveBeenCalledWith(
        { ...owner, releaseLine: undefined, environment: 'staging' },
        'mock-user-token',
      );
      expect(response.body).toEqual({ environments: [], endpoints: followed });
    });

    it('leaves them when the deployment to remove is missing', async () => {
      services.environmentInfoService.deleteReleaseBinding.mockRejectedValue(
        new NotFoundError('No release binding'),
      );

      const response = await request(app)
        .delete('/delete-release-binding')
        .send({ ...owner, environment: 'staging' });

      expect(response.status).toBe(404);
      expect(
        services.componentEndpointFollowService.remove,
      ).not.toHaveBeenCalled();
    });

    it("still removes the deployment when the Endpoints can't be removed", async () => {
      services.componentEndpointFollowService.remove.mockRejectedValue(
        new Error('forbidden'),
      );
      deletesBinding();

      const response = await request(app)
        .delete('/delete-release-binding')
        .send({ ...owner, environment: 'staging' });

      expect(response.status).toBe(200);
      expect(
        services.environmentInfoService.deleteReleaseBinding,
      ).toHaveBeenCalled();
      expect(response.body.endpoints.failed).toEqual([
        { endpoint: '', reason: 'forbidden' },
      ]);
    });
  });

  describe('DELETE /delete-resource-release-binding', () => {
    it('forwards the request to deleteResourceReleaseBinding', async () => {
      services.environmentInfoService.deleteResourceReleaseBinding.mockResolvedValue(
        { success: true },
      );

      const response = await request(app)
        .delete('/delete-resource-release-binding')
        .send({
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          environment: 'dev',
        });

      expect(response.status).toBe(200);
      expect(
        services.environmentInfoService.deleteResourceReleaseBinding,
      ).toHaveBeenCalledWith(
        {
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          environment: 'dev',
        },
        'mock-user-token',
      );
    });

    it('returns 400 when required body fields are missing', async () => {
      const response = await request(app)
        .delete('/delete-resource-release-binding')
        .send({ resourceName: 'analytics-db' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'resourceName, projectName, namespaceName and environment are required',
          ),
        }),
      });
    });
  });

  describe('PUT /update-resource-release-binding', () => {
    it('forwards the request to updateResourceReleaseBinding', async () => {
      services.environmentInfoService.updateResourceReleaseBinding.mockResolvedValue(
        { ok: true },
      );

      const response = await request(app)
        .put('/update-resource-release-binding')
        .send({
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          environment: 'dev',
          releaseName: 'analytics-db-new',
          retainPolicy: 'Retain',
        });

      expect(response.status).toBe(200);
      expect(
        services.environmentInfoService.updateResourceReleaseBinding,
      ).toHaveBeenCalledWith(
        {
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          environment: 'dev',
          releaseName: 'analytics-db-new',
          retainPolicy: 'Retain',
          resourceTypeEnvironmentConfigs: undefined,
        },
        'mock-user-token',
      );
    });

    it('returns 400 when required body fields are missing', async () => {
      const response = await request(app)
        .put('/update-resource-release-binding')
        .send({
          resourceName: 'analytics-db',
          projectName: 'my-project',
        });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'resourceName, projectName, namespaceName, environment and releaseName are required',
          ),
        }),
      });
    });
  });

  describe('GET /resource-environment-info', () => {
    it('returns env-info for a resource on success', async () => {
      const mockEnvInfo = [
        {
          name: 'dev',
          bindingName: 'analytics-db-dev',
          resourceRelease: 'analytics-db-abc',
          latestRelease: 'analytics-db-abc',
          outputs: [{ name: 'host', value: 'db.dev.svc' }],
          promotionTargets: [{ name: 'staging', resourceName: 'staging' }],
        },
        { name: 'staging', latestRelease: 'analytics-db-abc' },
      ];
      services.environmentInfoService.fetchResourceEnvironmentInfo.mockResolvedValue(
        mockEnvInfo,
      );

      const response = await request(app)
        .get('/resource-environment-info')
        .query({
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockEnvInfo);
      expect(
        services.environmentInfoService.fetchResourceEnvironmentInfo,
      ).toHaveBeenCalledWith(
        {
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        },
        'mock-user-token',
      );
    });

    it('returns 400 when required query parameters are missing', async () => {
      const response = await request(app)
        .get('/resource-environment-info')
        .query({ resourceName: 'analytics-db' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'resourceName, projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('GET /resource-release-bindings', () => {
    it('returns transformed binding items wrapped in success envelope', async () => {
      services.environmentInfoService.fetchResourceReleaseBindings.mockResolvedValue(
        {
          items: [
            {
              metadata: {
                name: 'analytics-db-dev',
                namespace: 'my-namespace',
                creationTimestamp: '2025-01-06T11:00:00Z',
              },
              spec: {
                owner: {
                  projectName: 'my-project',
                  resourceName: 'analytics-db',
                },
                environment: 'dev',
                resourceRelease: 'analytics-db-abc',
              },
              status: {
                conditions: [
                  { type: 'Ready', status: 'True', reason: 'Ready' },
                ],
              },
            },
          ],
        },
      );

      const response = await request(app)
        .get('/resource-release-bindings')
        .query({
          resourceName: 'analytics-db',
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        success: true,
        data: {
          items: [
            expect.objectContaining({
              name: 'analytics-db-dev',
              resourceName: 'analytics-db',
              projectName: 'my-project',
              environment: 'dev',
              releaseName: 'analytics-db-abc',
              status: 'Ready',
            }),
          ],
        },
      });
    });

    it('returns 400 when required query parameters are missing', async () => {
      const response = await request(app)
        .get('/resource-release-bindings')
        .query({ projectName: 'my-project' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'resourceName, projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('Endpoint routes', () => {
    const endpointQuery = {
      endpointName: 'orders-api',
      projectName: 'store',
      namespaceName: 'acme',
    };

    it('GET /endpoint-environment-info forwards to the service', async () => {
      const envInfo = [{ name: 'dev', bindingName: 'orders-api-dev' }];
      services.environmentInfoService.fetchEndpointEnvironmentInfo.mockResolvedValue(
        envInfo,
      );

      const response = await request(app)
        .get('/endpoint-environment-info')
        .query(endpointQuery);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(envInfo);
      expect(
        services.environmentInfoService.fetchEndpointEnvironmentInfo,
      ).toHaveBeenCalledWith(endpointQuery, 'mock-user-token');
    });

    it('GET /endpoint-environment-info requires the endpoint coordinates', async () => {
      const response = await request(app)
        .get('/endpoint-environment-info')
        .query({ endpointName: 'orders-api' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'endpointName, projectName and namespaceName are required',
          ),
        }),
      });
    });

    it('PUT /update-endpoint-release-binding passes only the provided fields', async () => {
      services.environmentInfoService.updateEndpointReleaseBinding.mockResolvedValue(
        {},
      );

      const response = await request(app)
        .put('/update-endpoint-release-binding')
        .send({ ...endpointQuery, environment: 'dev' });

      expect(response.status).toBe(200);
      expect(
        services.environmentInfoService.updateEndpointReleaseBinding,
      ).toHaveBeenCalledWith(
        {
          ...endpointQuery,
          environment: 'dev',
          releaseName: undefined,
          endpointTypeEnvironmentConfigs: undefined,
        },
        'mock-user-token',
      );
    });

    it('PUT /update-endpoint-release-binding requires an environment', async () => {
      const response = await request(app)
        .put('/update-endpoint-release-binding')
        .send(endpointQuery);

      expect(response.status).toBe(400);
    });

    it('DELETE /delete-endpoint-release-binding forwards to the service', async () => {
      services.environmentInfoService.deleteEndpointReleaseBinding.mockResolvedValue(
        { success: true },
      );

      const response = await request(app)
        .delete('/delete-endpoint-release-binding')
        .send({ ...endpointQuery, environment: 'dev' });

      expect(response.status).toBe(200);
      expect(
        services.environmentInfoService.deleteEndpointReleaseBinding,
      ).toHaveBeenCalledWith(
        { ...endpointQuery, environment: 'dev' },
        'mock-user-token',
      );
    });

    it('GET /endpoint-release-schema requires a release', async () => {
      const response = await request(app)
        .get('/endpoint-release-schema')
        .query({ namespaceName: 'acme' });

      expect(response.status).toBe(400);
      expect(
        services.endpointInfoService.fetchEndpointReleaseSchema,
      ).not.toHaveBeenCalled();
    });

    it('GET /endpoint-release-schema forwards to the service', async () => {
      services.endpointInfoService.fetchEndpointReleaseSchema.mockResolvedValue(
        { success: true, data: {} },
      );

      const response = await request(app)
        .get('/endpoint-release-schema')
        .query({ namespaceName: 'acme', releaseName: 'orders-api-abc' });

      expect(response.status).toBe(200);
      expect(
        services.endpointInfoService.fetchEndpointReleaseSchema,
      ).toHaveBeenCalledWith('acme', 'orders-api-abc', 'mock-user-token');
    });

    describe('/component-endpoints', () => {
      const componentRef = {
        componentName: 'orders',
        projectName: 'store',
        namespaceName: 'acme',
      };

      it("GET returns a line's Endpoints, reading main as the main line", async () => {
        services.endpointInfoService.fetchComponentEndpoints.mockResolvedValue({
          endpoints: [],
          allowedEndpoints: [],
        });

        const response = await request(app)
          .get('/component-endpoints')
          .query({
            ...componentRef,
            releaseLine: 'main',
            componentTypeKind: 'ClusterComponentType',
            componentTypeName: 'service',
          });

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.fetchComponentEndpoints,
        ).toHaveBeenCalledWith(
          {
            ...componentRef,
            releaseLine: undefined,
            componentTypeKind: 'ClusterComponentType',
            componentTypeName: 'service',
          },
          'mock-user-token',
        );
      });

      it('GET requires the component and its type', async () => {
        const missingType = await request(app)
          .get('/component-endpoints')
          .query(componentRef);
        const missingProject = await request(app)
          .get('/component-endpoints')
          .query({ componentName: 'orders', componentTypeName: 'service' });

        expect(missingType.status).toBe(400);
        expect(missingProject.status).toBe(400);
        expect(
          services.endpointInfoService.fetchComponentEndpoints,
        ).not.toHaveBeenCalled();
      });

      it("POST creates an Endpoint for a release line's workload endpoint", async () => {
        services.endpointInfoService.createComponentEndpoint.mockResolvedValue({
          name: 'orders-next-api',
        });

        const response = await request(app)
          .post('/component-endpoints')
          .send({
            ...componentRef,
            releaseLine: 'next',
            workloadEndpoint: 'api',
            typeKind: 'ClusterEndpointType',
            typeName: 'http-route',
            visibility: ['external'],
            autoDeploy: true,
          });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ name: 'orders-next-api' });
        expect(
          services.endpointInfoService.createComponentEndpoint,
        ).toHaveBeenCalledWith(
          {
            ...componentRef,
            releaseLine: 'next',
            workloadEndpoint: 'api',
            typeKind: 'ClusterEndpointType',
            typeName: 'http-route',
            visibility: ['external'],
            parameters: undefined,
            autoDeploy: true,
          },
          'mock-user-token',
        );
      });

      it('POST requires a workload endpoint, type and visibility', async () => {
        const response = await request(app)
          .post('/component-endpoints')
          .send({ ...componentRef, workloadEndpoint: 'api' });

        expect(response.status).toBe(400);
        expect(
          services.endpointInfoService.createComponentEndpoint,
        ).not.toHaveBeenCalled();
      });

      it("PUT updates one of the component's Endpoints", async () => {
        services.endpointInfoService.updateComponentEndpoint.mockResolvedValue({
          name: 'orders-api',
        });
        const body = {
          ...componentRef,
          endpointName: 'orders-api',
          visibility: ['internal'],
          parameters: { host: 'a' },
          workloadEndpoint: 'http',
        };

        const response = await request(app)
          .put('/component-endpoints')
          .send(body);

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.updateComponentEndpoint,
        ).toHaveBeenCalledWith(
          { ...body, releaseLine: undefined },
          'mock-user-token',
        );
      });

      it("DELETE deletes one of the component's Endpoints", async () => {
        services.endpointInfoService.deleteComponentEndpoint.mockResolvedValue({
          success: true,
        });

        const response = await request(app)
          .delete('/component-endpoints')
          .send({ ...componentRef, endpointName: 'orders-api' });

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.deleteComponentEndpoint,
        ).toHaveBeenCalledWith(
          {
            ...componentRef,
            releaseLine: undefined,
            endpointName: 'orders-api',
          },
          'mock-user-token',
        );
      });

      it("GET /release-line-endpoint-drafts drafts a release line's Endpoints", async () => {
        services.endpointInfoService.fetchReleaseLineEndpointDrafts.mockResolvedValue(
          [{ name: 'orders-next-api' }],
        );

        const response = await request(app)
          .get('/release-line-endpoint-drafts')
          .query({ ...componentRef, releaseLine: 'next' });

        expect(response.status).toBe(200);
        expect(response.body).toEqual([{ name: 'orders-next-api' }]);
        expect(
          services.endpointInfoService.fetchReleaseLineEndpointDrafts,
        ).toHaveBeenCalledWith(
          { ...componentRef, releaseLine: 'next' },
          'mock-user-token',
        );
      });

      it('GET /endpoint-type-schema reads an EndpointType', async () => {
        services.endpointInfoService.fetchEndpointTypeSchema.mockResolvedValue({
          success: true,
          data: {},
        });

        const response = await request(app)
          .get('/endpoint-type-schema')
          .query({ namespaceName: 'acme', etName: 'http-route' });

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.fetchEndpointTypeSchema,
        ).toHaveBeenCalledWith('acme', 'http-route', 'mock-user-token');
      });

      it('GET /cluster-endpoint-type-schema reads a ClusterEndpointType', async () => {
        services.endpointInfoService.fetchClusterEndpointTypeSchema.mockResolvedValue(
          { success: true, data: {} },
        );

        const response = await request(app)
          .get('/cluster-endpoint-type-schema')
          .query({ cetName: 'http-route' });
        const missing = await request(app).get('/cluster-endpoint-type-schema');

        expect(response.status).toBe(200);
        expect(missing.status).toBe(400);
        expect(
          services.endpointInfoService.fetchClusterEndpointTypeSchema,
        ).toHaveBeenCalledWith('http-route', 'mock-user-token');
      });

      it('GET /release-line-endpoint-drafts refuses the main line', async () => {
        const response = await request(app)
          .get('/release-line-endpoint-drafts')
          .query({ ...componentRef, releaseLine: 'main' });

        expect(response.status).toBe(400);
        expect(
          services.endpointInfoService.fetchReleaseLineEndpointDrafts,
        ).not.toHaveBeenCalled();
      });
    });

    describe('/endpoint-backends', () => {
      const endpointRef = { namespaceName: 'acme', endpointName: 'orders-api' };

      it('POST adds a backend', async () => {
        services.endpointInfoService.addEndpointBackend.mockResolvedValue({
          name: 'orders-api',
          backendName: 'payments-http',
        });
        const body = {
          ...endpointRef,
          component: 'payments',
          workloadEndpoint: 'http',
          weight: 2,
        };

        const response = await request(app)
          .post('/endpoint-backends')
          .send(body);

        expect(response.status).toBe(200);
        expect(response.body.backendName).toBe('payments-http');
        expect(
          services.endpointInfoService.addEndpointBackend,
        ).toHaveBeenCalledWith(body, 'mock-user-token');
      });

      it.each([
        ['a release line', 'next', 'next'],
        ['the main line by name', 'main', undefined],
      ])('POST passes %s through', async (_, sent, stored) => {
        services.endpointInfoService.addEndpointBackend.mockResolvedValue({
          name: 'orders-api',
          backendName: 'payments-next-http',
        });
        const body = {
          ...endpointRef,
          component: 'payments',
          workloadEndpoint: 'http',
        };

        const response = await request(app)
          .post('/endpoint-backends')
          .send({ ...body, releaseLine: sent });

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.addEndpointBackend,
        ).toHaveBeenCalledWith(
          { ...body, releaseLine: stored, weight: undefined },
          'mock-user-token',
        );
      });

      it('POST requires a component and workload endpoint', async () => {
        const response = await request(app)
          .post('/endpoint-backends')
          .send({ ...endpointRef, component: 'payments' });

        expect(response.status).toBe(400);
        expect(
          services.endpointInfoService.addEndpointBackend,
        ).not.toHaveBeenCalled();
      });

      it.each([-1, 1.5, 1_000_001, '2'])(
        'POST rejects weight %p',
        async weight => {
          const response = await request(app)
            .post('/endpoint-backends')
            .send({
              ...endpointRef,
              component: 'payments',
              workloadEndpoint: 'http',
              weight,
            });

          expect(response.status).toBe(400);
          expect(
            services.endpointInfoService.addEndpointBackend,
          ).not.toHaveBeenCalled();
        },
      );

      it("PATCH sets a backend's weight", async () => {
        services.endpointInfoService.updateEndpointBackendWeight.mockResolvedValue(
          { success: true },
        );
        const body = { ...endpointRef, backendName: 'orders-api', weight: 0 };

        const response = await request(app)
          .patch('/endpoint-backends')
          .send(body);

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.updateEndpointBackendWeight,
        ).toHaveBeenCalledWith(body, 'mock-user-token');
      });

      it('PATCH requires a weight', async () => {
        const response = await request(app)
          .patch('/endpoint-backends')
          .send({ ...endpointRef, backendName: 'orders-api' });

        expect(response.status).toBe(400);
        expect(
          services.endpointInfoService.updateEndpointBackendWeight,
        ).not.toHaveBeenCalled();
      });

      it('DELETE removes a backend', async () => {
        services.endpointInfoService.removeEndpointBackend.mockResolvedValue({
          success: true,
        });
        const body = { ...endpointRef, backendName: 'orders-api' };

        const response = await request(app)
          .delete('/endpoint-backends')
          .send(body);

        expect(response.status).toBe(200);
        expect(
          services.endpointInfoService.removeEndpointBackend,
        ).toHaveBeenCalledWith(body, 'mock-user-token');
      });

      it('DELETE requires a backend name', async () => {
        const response = await request(app)
          .delete('/endpoint-backends')
          .send(endpointRef);

        expect(response.status).toBe(400);
        expect(
          services.endpointInfoService.removeEndpointBackend,
        ).not.toHaveBeenCalled();
      });
    });
  });

  describe('GET /project-environment-info', () => {
    it('returns env-info for a project on success', async () => {
      const mockEnvInfo = [
        {
          name: 'dev',
          bindingName: 'my-project-dev',
          projectRelease: 'my-project-abc',
          latestRelease: 'my-project-abc',
          namespace: 'dp-ns-my-project-dev-abc',
          promotionTargets: [{ name: 'staging', resourceName: 'staging' }],
        },
        { name: 'staging', latestRelease: 'my-project-abc' },
      ];
      services.environmentInfoService.fetchProjectEnvironmentInfo.mockResolvedValue(
        mockEnvInfo,
      );

      const response = await request(app)
        .get('/project-environment-info')
        .query({
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockEnvInfo);
      expect(
        services.environmentInfoService.fetchProjectEnvironmentInfo,
      ).toHaveBeenCalledWith(
        {
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        },
        'mock-user-token',
      );
    });

    it('returns 400 when required query parameters are missing', async () => {
      const response = await request(app)
        .get('/project-environment-info')
        .query({ projectName: 'my-project' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('GET /project-release-bindings', () => {
    it('returns transformed binding items wrapped in success envelope', async () => {
      services.environmentInfoService.fetchProjectReleaseBindings.mockResolvedValue(
        {
          items: [
            {
              metadata: {
                name: 'my-project-dev',
                namespace: 'my-namespace',
                creationTimestamp: '2025-01-06T11:00:00Z',
              },
              spec: {
                owner: { projectName: 'my-project' },
                environment: 'dev',
                projectRelease: 'my-project-abc',
                environmentConfigs: { replicas: 2 },
              },
              status: {
                conditions: [
                  { type: 'Ready', status: 'True', reason: 'Ready' },
                ],
                namespace: 'dp-ns-my-project-dev-abc',
              },
            },
          ],
        },
      );

      const response = await request(app)
        .get('/project-release-bindings')
        .query({
          projectName: 'my-project',
          namespaceName: 'my-namespace',
        });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        success: true,
        data: {
          items: [
            expect.objectContaining({
              name: 'my-project-dev',
              projectName: 'my-project',
              environment: 'dev',
              releaseName: 'my-project-abc',
              namespace: 'dp-ns-my-project-dev-abc',
              status: 'Ready',
            }),
          ],
        },
      });
    });

    it('returns 400 when required query parameters are missing', async () => {
      const response = await request(app)
        .get('/project-release-bindings')
        .query({ projectName: 'my-project' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'projectName and namespaceName are required',
          ),
        }),
      });
    });
  });

  describe('PUT /update-project-release-binding', () => {
    it('forwards the request to updateProjectReleaseBinding', async () => {
      services.environmentInfoService.updateProjectReleaseBinding.mockResolvedValue(
        { ok: true },
      );

      const response = await request(app)
        .put('/update-project-release-binding')
        .send({
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          environment: 'dev',
          releaseName: 'my-project-new',
          environmentConfigs: { replicas: 3 },
        });

      expect(response.status).toBe(200);
      expect(
        services.environmentInfoService.updateProjectReleaseBinding,
      ).toHaveBeenCalledWith(
        {
          projectName: 'my-project',
          namespaceName: 'my-namespace',
          environment: 'dev',
          releaseName: 'my-project-new',
          environmentConfigs: { replicas: 3 },
        },
        'mock-user-token',
      );
    });

    it('returns 400 when required body fields are missing', async () => {
      const response = await request(app)
        .put('/update-project-release-binding')
        .send({ projectName: 'my-project' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'projectName, namespaceName, environment and releaseName are required',
          ),
        }),
      });
    });
  });

  describe('GET /project-release-schema', () => {
    it('forwards the request to fetchProjectReleaseSchema', async () => {
      services.projectReleaseInfoService.fetchProjectReleaseSchema.mockResolvedValue(
        { success: true, data: { type: 'object' } },
      );

      const response = await request(app).get('/project-release-schema').query({
        namespaceName: 'my-namespace',
        releaseName: 'my-project-abc',
        section: 'environmentConfigs',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: { type: 'object' },
      });
      expect(
        services.projectReleaseInfoService.fetchProjectReleaseSchema,
      ).toHaveBeenCalledWith(
        'my-namespace',
        'my-project-abc',
        'environmentConfigs',
        'mock-user-token',
      );
    });

    it('returns 400 when section is not an allowed value', async () => {
      const response = await request(app).get('/project-release-schema').query({
        namespaceName: 'my-namespace',
        releaseName: 'my-project-abc',
        section: 'bogus',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining('section must be one of'),
        }),
      });
    });
  });

  describe('GET /wirelogs/stream', () => {
    /**
     * Build a Response-like object whose body.getReader() yields the supplied
     * chunks. Mirrors what `fetch` returns for an upstream SSE stream.
     */
    function makeUpstream(chunks: Array<string>, ok = true, status = 200) {
      const encoder = new TextEncoder();
      let i = 0;
      const reader = {
        read: jest.fn(async () => {
          if (i >= chunks.length) {
            return { value: undefined, done: true } as const;
          }
          return {
            value: encoder.encode(chunks[i++]),
            done: false,
          } as const;
        }),
        cancel: jest.fn().mockResolvedValue(undefined),
      };
      return {
        ok,
        status,
        body: { getReader: () => reader },
        text: jest.fn().mockResolvedValue(''),
      } as unknown as Response;
    }

    it('returns 400 when required query params are missing', async () => {
      const response = await request(app).get('/wirelogs/stream').query({
        projectName: 'p',
      });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: expect.objectContaining({
          message: expect.stringContaining(
            'namespaceName, environmentName and projectName are required',
          ),
        }),
      });
      expect(services.wirelogsInfoService.openStream).not.toHaveBeenCalled();
    });

    it('streams upstream chunks through as text/event-stream', async () => {
      services.wirelogsInfoService.openStream.mockResolvedValue(
        makeUpstream([
          'data: {"flow":{"uuid":"a"}}\n\n',
          'data: {"flow":{"uuid":"b"}}\n\n',
        ]),
      );

      const response = await request(app).get('/wirelogs/stream').query({
        namespaceName: 'ns',
        environmentName: 'dev',
        projectName: 'proj',
        componentName: 'svc',
      });

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toMatch(/text\/event-stream/);
      expect(response.headers['cache-control']).toMatch(/no-cache/);
      // The stream opens with a `meta` frame advertising the hard cap.
      expect(response.text).toContain('event: meta');
      expect(response.text).toContain('hardTimeoutMs');
      expect(response.text).toContain('"uuid":"a"');
      expect(response.text).toContain('"uuid":"b"');

      // Service was called with the parsed query string + the mock token.
      expect(services.wirelogsInfoService.openStream).toHaveBeenCalledWith(
        {
          namespaceName: 'ns',
          environmentName: 'dev',
          projectName: 'proj',
          componentName: 'svc',
          releaseLine: undefined,
          allReleaseLines: false,
        },
        'mock-user-token',
        expect.any(AbortSignal),
      );
    });

    it.each([
      [{ releaseLine: 'canary' }, 'canary', false],
      [{ releaseLine: 'main' }, undefined, false],
      [{ allReleaseLines: 'true' }, undefined, true],
    ])(
      'passes the release line scope %o through to the service',
      async (scope, releaseLine, allReleaseLines) => {
        services.wirelogsInfoService.openStream.mockResolvedValue(
          makeUpstream([]),
        );

        await request(app)
          .get('/wirelogs/stream')
          .query({
            namespaceName: 'ns',
            environmentName: 'dev',
            projectName: 'proj',
            componentName: 'svc',
            ...scope,
          });

        expect(services.wirelogsInfoService.openStream).toHaveBeenCalledWith(
          expect.objectContaining({
            componentName: 'svc',
            releaseLine,
            allReleaseLines,
          }),
          'mock-user-token',
          expect.any(AbortSignal),
        );
      },
    );

    it('writes an SSE error frame when openStream rejects', async () => {
      services.wirelogsInfoService.openStream.mockRejectedValue(
        new Error('connect refused'),
      );

      const response = await request(app).get('/wirelogs/stream').query({
        namespaceName: 'ns',
        environmentName: 'dev',
        projectName: 'proj',
      });

      // The SSE headers were already flushed, so the status is 200 even on
      // an upstream failure — the error rides in the body as an SSE event.
      expect(response.status).toBe(200);
      expect(response.text).toContain('event: error');
      expect(response.text).toContain('Failed to open wirelogs stream');
      expect(services.logger.error).toHaveBeenCalled();
    });

    it('emits an SSE error frame when the upstream returns non-ok', async () => {
      services.wirelogsInfoService.openStream.mockResolvedValue({
        ok: false,
        status: 502,
        body: null,
        text: jest.fn().mockResolvedValue('bad gateway'),
      } as unknown as Response);

      const response = await request(app).get('/wirelogs/stream').query({
        namespaceName: 'ns',
        environmentName: 'dev',
        projectName: 'proj',
      });

      expect(response.status).toBe(200);
      expect(response.text).toContain('event: error');
      expect(response.text).toContain('"status":502');
      expect(response.text).toContain('bad gateway');
    });

    it('ends the stream with a timeout SSE frame when the hard cap is hit', async () => {
      // Fresh router with a tiny cap; the upstream never produces data and
      // only settles when the composed signal aborts (as a real fetch body
      // would), so the hard timeout is the only thing that can end it.
      const localServices = createMockServices();
      localServices.wirelogsStreamTimeoutMs = 50;
      localServices.wirelogsInfoService.openStream.mockImplementation(
        async (_req: any, _token: any, signal: AbortSignal) => {
          const reader = {
            read: jest.fn(
              () =>
                new Promise((_resolve, reject) => {
                  signal.addEventListener(
                    'abort',
                    () => reject(new DOMException('aborted', 'AbortError')),
                    { once: true },
                  );
                }),
            ),
            cancel: jest.fn().mockResolvedValue(undefined),
          };
          return {
            ok: true,
            status: 200,
            body: { getReader: () => reader },
            text: jest.fn().mockResolvedValue(''),
          } as unknown as Response;
        },
      );
      const localApp = express();
      localApp.use(await createRouter(localServices as any));
      localApp.use(mockErrorHandler());

      const response = await request(localApp).get('/wirelogs/stream').query({
        namespaceName: 'ns',
        environmentName: 'dev',
        projectName: 'proj',
      });

      expect(response.status).toBe(200);
      expect(response.text).toContain('event: timeout');
      expect(response.text).toContain('hardTimeoutMs');
    });

    it('emits a timeout frame (not an error) when the cap is hit before the upstream opens', async () => {
      const localServices = createMockServices();
      localServices.wirelogsStreamTimeoutMs = 50;
      // openStream never resolves; it rejects only once the hard-timeout abort
      // fires — exercising the pre-open abort branch in the catch.
      localServices.wirelogsInfoService.openStream.mockImplementation(
        (_req: any, _token: any, signal: AbortSignal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('aborted', 'AbortError')),
              { once: true },
            );
          }),
      );
      const localApp = express();
      localApp.use(await createRouter(localServices as any));
      localApp.use(mockErrorHandler());

      const response = await request(localApp).get('/wirelogs/stream').query({
        namespaceName: 'ns',
        environmentName: 'dev',
        projectName: 'proj',
      });

      expect(response.status).toBe(200);
      expect(response.text).toContain('event: timeout');
      expect(response.text).not.toContain('Failed to open wirelogs stream');
    });
  });
});
