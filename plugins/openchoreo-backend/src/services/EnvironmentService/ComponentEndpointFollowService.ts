import { LoggerService } from '@backstage/backend-plugin-api';
import { ConflictError, NotFoundError } from '@backstage/errors';
import {
  assertApiResponse,
  createOpenChoreoApiClient,
  fetchAllPages,
  type OpenChoreoComponents,
} from '@openchoreo/openchoreo-client-node';
import {
  ENDPOINT_DELETED_ANNOTATION,
  checkPromotion,
  emptyEndpointFollowResult,
  isDeletedEndpoint,
  planEndpointFollow,
  promotionBlockedMessage,
  type EndpointFollowAction,
  type EndpointFollowResult,
  type FollowingEndpoint,
} from '@openchoreo/backstage-plugin-common';
import {
  isLineBackend,
  listComponentEndpoints,
  type ComponentRef,
} from '../EndpointService/componentEndpoints';

type OpenChoreoApiClient = ReturnType<typeof createOpenChoreoApiClient>;
type Endpoint = OpenChoreoComponents['schemas']['Endpoint'];
type EndpointBackendRef = OpenChoreoComponents['schemas']['EndpointBackendRef'];

/** Writes the binding that pins an Endpoint to an environment. */
export interface EndpointBindingWriter {
  /** Creates or updates the binding, keeping its environment overrides. */
  updateEndpointReleaseBinding(
    request: {
      endpointName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
      releaseName: string;
    },
    token?: string,
  ): Promise<unknown>;
  /** Deletes the binding; NotFoundError when there is none. */
  deleteEndpointReleaseBinding(
    request: {
      endpointName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
    },
    token?: string,
  ): Promise<unknown>;
}

export interface ComponentEndpointFollowOptions {
  /** How long to wait for an Endpoint's first release (default 5s). */
  releaseWaitMs?: number;
  /** How often to look for it meanwhile (default 1s). */
  pollMs?: number;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Takes a component's Endpoints with it when the component is deployed or
 * promoted, following the rules in `planEndpointFollow`, and removes them
 * with the component's deployment. Runs after the component's own binding has changed:
 * an Endpoint that can't follow is reported, never undoing the component's
 * change, and is then put right from its own Deploy tab. Repeating the
 * action, where it's still offered, repeats every step safely. A promotion
 * is checked first, with `checkPromotion`, before the component moves.
 */
export class ComponentEndpointFollowService {
  private readonly releaseWaitMs: number;
  private readonly pollMs: number;

  constructor(
    private readonly logger: LoggerService,
    private readonly baseUrl: string,
    private readonly bindings: EndpointBindingWriter,
    options: ComponentEndpointFollowOptions = {},
  ) {
    this.releaseWaitMs = options.releaseWaitMs ?? 5000;
    this.pollMs = options.pollMs ?? 1000;
  }

  private client(token?: string): OpenChoreoApiClient {
    return createOpenChoreoApiClient({
      baseUrl: this.baseUrl,
      token,
      logger: this.logger,
    });
  }

  /** The release an Endpoint's binding in an environment pins, if any. */
  private async boundRelease(
    client: OpenChoreoApiClient,
    request: ComponentRef,
    endpointName: string,
    environment: string,
  ): Promise<string | undefined> {
    const bindings = await fetchAllPages(cursor =>
      client
        .GET('/api/v1/namespaces/{namespaceName}/endpointreleasebindings', {
          params: {
            path: { namespaceName: request.namespaceName },
            query: { endpoint: endpointName, limit: 100, cursor },
          },
        })
        .then(res => {
          assertApiResponse(res, 'fetch endpoint release bindings');
          return res.data;
        }),
    );
    const env = environment.toLowerCase();
    return bindings.find(
      b =>
        b.spec?.owner?.projectName === request.projectName &&
        b.spec?.environment?.toLowerCase() === env,
    )?.spec?.endpointRelease;
  }

  /**
   * The workload endpoints a component release has, or undefined when it
   * can't be read: callers then treat every Endpoint as in the release, as
   * before this check existed, rather than unbind on a failed read.
   */
  private async releasedWorkloadEndpoints(
    client: OpenChoreoApiClient,
    namespaceName: string,
    releaseName: string | undefined,
  ): Promise<Set<string> | undefined> {
    if (!releaseName) return undefined;
    const res = await client.GET(
      '/api/v1/namespaces/{namespaceName}/componentreleases/{componentReleaseName}',
      {
        params: {
          path: { namespaceName, componentReleaseName: releaseName },
        },
      },
    );
    if (res.error || !res.data) {
      this.logger.warn(
        `Couldn't read component release ${releaseName}; its Endpoints are treated as in the release`,
      );
      return undefined;
    }
    return new Set(Object.keys(res.data.spec?.workload?.endpoints ?? {}));
  }

  /**
   * The workload endpoints an EndpointRelease's backends on the line route
   * to, or undefined when the release can't be read: callers then fall back
   * to the Endpoint's current spec.
   */
  private async releasedBackendNames(
    client: OpenChoreoApiClient,
    request: ComponentRef,
    endpointReleaseName: string,
  ): Promise<string[] | undefined> {
    const res = await client.GET(
      '/api/v1/namespaces/{namespaceName}/endpointreleases/{endpointReleaseName}',
      {
        params: {
          path: { namespaceName: request.namespaceName, endpointReleaseName },
        },
      },
    );
    if (res.error || !res.data) {
      this.logger.warn(
        `Couldn't read endpoint release ${endpointReleaseName}; its Endpoint's current backends are used instead`,
      );
      return undefined;
    }
    return ComponentEndpointFollowService.lineBackendNames(
      res.data.spec?.backendRefs,
      request,
    );
  }

  /**
   * On a promotion, the workload endpoints each Endpoint routes to in the
   * release its source binding pins. That release is what the target will
   * run, so it decides whether the promoted component release serves the
   * Endpoint, not the Endpoint's current spec: a rename (or any backend
   * change) saved since then reaches the target only with a later
   * promotion, together with the component release that has the new name.
   * Endpoints marked deleted, without a source binding, or whose release
   * can't be read are left out, and fall back to their current spec.
   */
  private async sourceBackendNames(
    client: OpenChoreoApiClient,
    request: ComponentRef,
    endpoints: Endpoint[],
    sourceReleases: Map<string, string>,
  ): Promise<Map<string, string[]>> {
    const names = new Map<string, string[]>();
    for (const endpoint of endpoints) {
      if (isDeletedEndpoint(endpoint.metadata?.annotations)) continue;
      const release = sourceReleases.get(endpoint.metadata.name);
      if (!release) continue;
      const routed = await this.releasedBackendNames(client, request, release);
      if (routed) names.set(endpoint.metadata.name, routed);
    }
    return names;
  }

  /** The workload endpoints the backends on the request's line route to. */
  private static lineBackendNames(
    backendRefs: EndpointBackendRef[] | undefined,
    request: ComponentRef,
  ): string[] {
    return (backendRefs ?? [])
      .filter(ref =>
        isLineBackend(ref, request.componentName, request.releaseLine),
      )
      .map(ref => ref.component?.endpoint)
      .filter((name): name is string => !!name);
  }

  /**
   * Whether the component release routes to the Endpoint: one of the
   * workload endpoints its backends on the deployed line name is one the
   * release has. `routedTo` gives those names from the EndpointRelease the
   * environment will run (see `sourceBackendNames`); without it the
   * Endpoint's current spec is used. Backends on other lines or components
   * run other releases, so they don't count; an Endpoint with none on this
   * line is kept.
   */
  private static inRelease(
    endpoint: Endpoint,
    request: ComponentRef,
    released: Set<string> | undefined,
    routedTo?: string[],
  ): boolean | undefined {
    // A deleted Endpoint follows no release: it only leaves environments.
    if (isDeletedEndpoint(endpoint.metadata?.annotations)) return false;
    if (!released) return undefined;
    const names =
      routedTo ??
      ComponentEndpointFollowService.lineBackendNames(
        endpoint.spec?.backendRefs,
        request,
      );
    if (names.length === 0) return undefined;
    return names.some(name => released.has(name));
  }

  /** The release each Endpoint's binding in an environment pins. */
  private async boundReleases(
    client: OpenChoreoApiClient,
    request: ComponentRef,
    endpoints: Endpoint[],
    environment: string,
  ): Promise<Map<string, string>> {
    const releases = new Map<string, string>();
    for (const endpoint of endpoints) {
      const release = await this.boundRelease(
        client,
        request,
        endpoint.metadata.name,
        environment,
      );
      if (release) releases.set(endpoint.metadata.name, release);
    }
    return releases;
  }

  /**
   * Checks, before the component is promoted, that every Endpoint its line
   * owns is deployed in the source environment, so the promotion can take
   * each one's verified release along. Throws a ConflictError naming the
   * Endpoints that aren't; a failure to read them propagates too, so a
   * promotion never goes ahead unchecked.
   */
  async checkPromotion(
    request: ComponentRef & {
      environment: string;
      sourceEnvironment: string;
      /** The component release being promoted. */
      componentRelease?: string;
    },
    token?: string,
  ): Promise<void> {
    const client = this.client(token);
    const endpoints = await listComponentEndpoints(client, request);
    if (endpoints.length === 0) return;
    const released = await this.releasedWorkloadEndpoints(
      client,
      request.namespaceName,
      request.componentRelease,
    );
    const sourceReleases = await this.boundReleases(
      client,
      request,
      endpoints,
      request.sourceEnvironment,
    );
    const routedTo = released
      ? await this.sourceBackendNames(
          client,
          request,
          endpoints,
          sourceReleases,
        )
      : new Map<string, string[]>();
    const blocker = checkPromotion(
      {
        componentName: request.componentName,
        targetEnvironment: request.environment,
        sourceEnvironment: request.sourceEnvironment,
      },
      endpoints.map(endpoint => ({
        name: endpoint.metadata.name,
        sourceRelease: sourceReleases.get(endpoint.metadata.name),
        inRelease: ComponentEndpointFollowService.inRelease(
          endpoint,
          request,
          released,
          routedTo.get(endpoint.metadata.name),
        ),
      })),
    );
    if (blocker) throw new ConflictError(promotionBlockedMessage(blocker));
  }

  /**
   * Binds the Endpoints the component's line owns in the environment the
   * component was just deployed or promoted to, and unbinds those whose
   * workload endpoint the deployed component release no longer has.
   */
  async follow(
    request: ComponentRef & {
      environment: string;
      action: EndpointFollowAction;
      /** Where a promotion came from; the Endpoints' releases come from there. */
      sourceEnvironment?: string;
      /** The component release now deployed in the environment. */
      componentRelease?: string;
    },
    token?: string,
  ): Promise<EndpointFollowResult> {
    const client = this.client(token);
    let endpoints = await listComponentEndpoints(client, request);
    const result = emptyEndpointFollowResult();
    if (endpoints.length === 0) return result;
    const released = await this.releasedWorkloadEndpoints(
      client,
      request.namespaceName,
      request.componentRelease,
    );
    const sourceReleases =
      request.action === 'promote' && request.sourceEnvironment
        ? await this.boundReleases(
            client,
            request,
            endpoints,
            request.sourceEnvironment,
          )
        : new Map<string, string>();
    // A promotion moves each Endpoint's source release, so that release
    // decides whether the promoted component release serves it. A deploy
    // binds the latest release, which follows the current spec; the
    // controller may not have cut it yet right after a save, so the spec
    // itself is checked there.
    const routedTo =
      request.action === 'promote' && released
        ? await this.sourceBackendNames(
            client,
            request,
            endpoints,
            sourceReleases,
          )
        : new Map<string, string[]>();
    const inRelease = (endpoint: Endpoint) =>
      ComponentEndpointFollowService.inRelease(
        endpoint,
        request,
        released,
        routedTo.get(endpoint.metadata.name),
      );

    // An Endpoint created just before the deploy may not have a release
    // yet: the controller cuts it asynchronously. Wait for it briefly. A
    // promotion binds only source releases, so it never waits.
    const waitsForRelease = (endpoint: Endpoint) =>
      request.action !== 'promote' &&
      inRelease(endpoint) !== false &&
      !(request.action === 'deploy' && endpoint.spec?.autoDeploy) &&
      !endpoint.status?.latestRelease?.name;
    const deadline = Date.now() + this.releaseWaitMs;
    while (endpoints.some(waitsForRelease) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, this.pollMs));
      endpoints = await listComponentEndpoints(client, request);
    }

    const following: FollowingEndpoint[] = endpoints.map(endpoint => ({
      name: endpoint.metadata.name,
      autoDeploy: endpoint.spec?.autoDeploy ?? false,
      latestRelease: endpoint.status?.latestRelease?.name,
      sourceRelease: sourceReleases.get(endpoint.metadata.name),
      inRelease: inRelease(endpoint),
    }));
    for (const step of planEndpointFollow(request.action, following)) {
      if (step.kind === 'unbind') {
        await this.unbind(request, step.endpoint, result, token);
        continue;
      }
      if (step.kind === 'skip') {
        result.skipped.push(step.endpoint);
        continue;
      }
      if (step.kind === 'unreleased') {
        result.failed.push({
          endpoint: step.endpoint,
          reason: 'it has no release yet',
        });
        continue;
      }
      if (step.kind === 'unboundInSource') {
        // checkPromotion rejects this before the component is promoted;
        // it's reached only if the source binding went away in between.
        result.failed.push({
          endpoint: step.endpoint,
          reason: `it isn't deployed in ${request.sourceEnvironment}`,
        });
        continue;
      }
      try {
        await this.bindings.updateEndpointReleaseBinding(
          {
            endpointName: step.endpoint,
            projectName: request.projectName,
            namespaceName: request.namespaceName,
            environment: request.environment,
            releaseName: step.releaseName,
          },
          token,
        );
        result.bound.push({
          endpoint: step.endpoint,
          releaseName: step.releaseName,
        });
      } catch (error) {
        result.failed.push({
          endpoint: step.endpoint,
          reason: reasonOf(error),
        });
      }
    }
    await this.deleteUnbound(client, request, endpoints, result);
    this.logResult('followed', request, result);
    return result;
  }

  /**
   * Deletes the bindings of the Endpoints the component's line owns in an
   * environment the component's deployment is being removed from, so their
   * routes don't point at a workload that's gone. An Endpoint not bound
   * there needs nothing.
   */
  async remove(
    request: ComponentRef & { environment: string },
    token?: string,
  ): Promise<EndpointFollowResult> {
    const client = this.client(token);
    const endpoints = await listComponentEndpoints(client, request);
    const result = emptyEndpointFollowResult();
    for (const endpoint of endpoints) {
      await this.unbind(request, endpoint.metadata.name, result, token);
    }
    await this.deleteUnbound(client, request, endpoints, result);
    this.logResult('removed', request, result);
    return result;
  }

  /**
   * Deletes one of the line's Endpoints together with its workload endpoint,
   * which was removed on the configure page. Environments still running a
   * release with the workload endpoint keep routing to it until the release
   * without it is deployed or promoted there (`follow` unbinds it then), so
   * the Endpoint is marked deleted rather than deleted: clients show it
   * nowhere, and auto deploy is turned off, or the controller would bind it
   * again in the first environment. `environment` is where the release
   * without the workload endpoint goes now (the first environment, when the
   * component auto-deploys); its binding is deleted. Once it is bound
   * nowhere, the Endpoint itself is deleted.
   */
  async retire(
    request: ComponentRef & { endpointName: string; environment?: string },
    token?: string,
  ): Promise<EndpointFollowResult> {
    const client = this.client(token);
    const endpoint = (await listComponentEndpoints(client, request)).find(
      e => e.metadata.name === request.endpointName,
    );
    if (!endpoint) {
      throw new NotFoundError(
        `Endpoint ${request.endpointName} isn't one of ${request.componentName}'s Endpoints`,
      );
    }
    const marked = {
      metadata: {
        ...endpoint.metadata,
        annotations: {
          ...endpoint.metadata?.annotations,
          [ENDPOINT_DELETED_ANNOTATION]: 'true',
        },
      },
      spec: { ...endpoint.spec, autoDeploy: false },
    } as Endpoint;
    const res = await client.PUT(
      '/api/v1/namespaces/{namespaceName}/endpoints/{endpointName}',
      {
        params: {
          path: {
            namespaceName: request.namespaceName,
            endpointName: request.endpointName,
          },
        },
        body: marked as any,
      },
    );
    assertApiResponse(res, 'mark the endpoint deleted');
    const result = emptyEndpointFollowResult();
    if (request.environment) {
      await this.unbind(
        { ...request, environment: request.environment },
        request.endpointName,
        result,
        token,
      );
    }
    await this.deleteUnbound(client, request, [marked], result);
    this.logResult(
      'deleted',
      { ...request, environment: request.environment ?? '-' },
      result,
    );
    return result;
  }

  /**
   * Deletes each Endpoint marked deleted that is bound nowhere any more: it
   * has left every environment, so nothing routes to it. One that can't be
   * checked or deleted is reported and stays marked, to be deleted on a
   * later deploy or promotion.
   */
  private async deleteUnbound(
    client: OpenChoreoApiClient,
    request: ComponentRef,
    endpoints: Endpoint[],
    result: EndpointFollowResult,
  ): Promise<void> {
    for (const endpoint of endpoints) {
      if (!isDeletedEndpoint(endpoint.metadata?.annotations)) continue;
      const endpointName = endpoint.metadata.name;
      try {
        const bindings = await fetchAllPages(cursor =>
          client
            .GET('/api/v1/namespaces/{namespaceName}/endpointreleasebindings', {
              params: {
                path: { namespaceName: request.namespaceName },
                query: { endpoint: endpointName, limit: 100, cursor },
              },
            })
            .then(res => {
              assertApiResponse(res, 'fetch endpoint release bindings');
              return res.data;
            }),
        );
        const bound = bindings.some(
          b => b.spec?.owner?.projectName === request.projectName,
        );
        if (bound) continue;
        const res = await client.DELETE(
          '/api/v1/namespaces/{namespaceName}/endpoints/{endpointName}',
          {
            params: {
              path: { namespaceName: request.namespaceName, endpointName },
            },
          },
        );
        if (res.response?.status !== 404) {
          assertApiResponse(
            { data: undefined, error: res.error, response: res.response },
            'delete the endpoint',
          );
        }
      } catch (error) {
        result.failed.push({
          endpoint: endpointName,
          reason: `it is bound nowhere but couldn't be deleted: ${reasonOf(
            error,
          )}`,
        });
      }
    }
  }

  /**
   * Deletes an Endpoint's binding in the environment, recording it as
   * removed. An Endpoint not bound there needs nothing.
   */
  private async unbind(
    request: ComponentRef & { environment: string },
    endpointName: string,
    result: EndpointFollowResult,
    token?: string,
  ): Promise<void> {
    try {
      await this.bindings.deleteEndpointReleaseBinding(
        {
          endpointName,
          projectName: request.projectName,
          namespaceName: request.namespaceName,
          environment: request.environment,
        },
        token,
      );
      result.removed.push(endpointName);
    } catch (error) {
      if (error instanceof NotFoundError) return;
      result.failed.push({ endpoint: endpointName, reason: reasonOf(error) });
    }
  }

  private logResult(
    what: string,
    request: ComponentRef & { environment: string },
    result: EndpointFollowResult,
  ) {
    const line = request.releaseLine ? ` (line ${request.releaseLine})` : '';
    this.logger.info(
      `Endpoints of ${request.componentName}${line} ${what} in ${request.environment}: bound ${result.bound.length}, removed ${result.removed.length}, skipped ${result.skipped.length}, failed ${result.failed.length}`,
    );
    for (const failure of result.failed) {
      this.logger.warn(
        `Endpoint ${failure.endpoint} of ${request.componentName} didn't follow to ${request.environment}: ${failure.reason}`,
      );
    }
  }
}
