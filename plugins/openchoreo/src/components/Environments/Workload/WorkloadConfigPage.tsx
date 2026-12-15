import {
  useEffect,
  useState,
  useRef,
  useContext,
  useCallback,
  useMemo,
} from 'react';
import {
  useNavigate,
  useLocation,
  UNSAFE_NavigationContext as NavigationContext,
} from 'react-router-dom';
import type { Navigator } from 'react-router-dom';
import { Skeleton } from '@openchoreo/backstage-design-system';
import { Box, Button, CircularProgress, Typography } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import { Alert } from '@material-ui/lab';
import { useEntity, catalogApiRef } from '@backstage/plugin-catalog-react';
import { useApi } from '@backstage/core-plugin-api';
import {
  type WorkloadResource,
  type ReleaseLineOverrides,
  CHOREO_ANNOTATIONS,
  diffOverrides,
  diffTraits,
  isInheritedTrait,
  mergeOverrides,
  mergeTraits,
} from '@openchoreo/backstage-plugin-common';
import {
  DetailPageLayout,
  UnsavedChangesDialog,
  useReleaseLine,
} from '@openchoreo/backstage-plugin-react';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import { getErrorMessage } from '../../../utils/errorUtils';
import type { ComponentTrait } from '../../../api/OpenChoreoClientApi';
import { WorkloadProvider } from './WorkloadContext';
import { WorkloadEditor } from './WorkloadEditor';
import { isFromSourceComponent } from '../../../utils/componentUtils';
import { useWorkloadChanges } from './hooks/useWorkloadChanges';
import { WorkloadSaveConfirmationDialog } from './WorkloadSaveConfirmationDialog';
import { usePendingChanges } from '../../Traits/hooks/usePendingChanges';
import { deepCompareObjects } from '@openchoreo/backstage-plugin-react';
import { CreateReleaseDialog } from '../components/CreateReleaseDialog';
import { useReleases } from '../hooks/useReleases';
import { useEnvironmentsContext } from '../EnvironmentsContext';
import { useNotification } from '../../../hooks';
import { pickOverridableProperties } from '../../ReleaseLines/releaseLineUtils';
import { useComponentEndpoints } from './hooks/useComponentEndpoints';
import {
  endpointChangeList,
  exposedEndpointNames,
  planEndpointChanges,
  typeSwitchWarnings,
} from './componentEndpointDrafts';
import { workloadForSave, workloadSaveComparison } from './workloadForSave';

/** Stable empty array to avoid unnecessary rerenders in WorkloadProvider */
const EMPTY_BUILDS: never[] = [];
const EMPTY_TRAITS: ComponentTrait[] = [];

const useStyles = makeStyles(theme => ({
  loadingContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing(4),
    gap: theme.spacing(2),
    minHeight: '300px',
  },
  errorContainer: {
    padding: theme.spacing(3),
    backgroundColor: theme.palette.error.light,
    borderRadius: theme.shape.borderRadius,
    color: theme.palette.error.dark,
    marginBottom: theme.spacing(2),
  },
}));

interface WorkloadConfigPageProps {
  onBack: () => void;
  /** Called after the release is successfully created. */
  onReleaseCreated: () => void;
  /**
   * Data plane of the lowest environment, used by the workload editor for
   * endpoint previews.
   */
  lowestEnvDataPlane?: { kind?: string; name?: string };
  /** Initial tab to display (from URL) */
  initialTab?: string;
  /** Callback when tab changes (to update URL) */
  onTabChange?: (tab: string) => void;
}

export const WorkloadConfigPage = ({
  onBack,
  onReleaseCreated,
  lowestEnvDataPlane,
  initialTab,
  onTabChange,
}: WorkloadConfigPageProps) => {
  const classes = useStyles();
  const client = useApi(openChoreoClientApiRef);
  const { releaseLine } = useReleaseLine();
  const catalogApi = useApi(catalogApiRef);
  const { entity } = useEntity();
  const {
    lowestEnvironment,
    autoDeploy: autoDeployEnabled,
    autoDeployLoading,
    beginAwaitingNewRelease,
    beginAwaitingEndpointRollout,
  } = useEnvironmentsContext();
  const { releases, refetch: refetchReleases } = useReleases(entity);
  const notification = useNotification();
  const [showCreateReleaseDialog, setShowCreateReleaseDialog] = useState(false);

  // Single source of truth: the full K8s workload resource
  const [workloadResource, setWorkloadResource] =
    useState<WorkloadResource | null>(null);
  const [initialResource, setInitialResource] =
    useState<WorkloadResource | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Saved, but something after the save needs the user's attention.
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [isNewWorkload, setIsNewWorkload] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [showUnsavedChangesDialog, setShowUnsavedChangesDialog] =
    useState(false);
  const [isEditing, setIsEditing] = useState(false);

  // Component config state (traits + parameters)
  const [initialTraits, setInitialTraits] =
    useState<ComponentTrait[]>(EMPTY_TRAITS);
  const [hasParameters, setHasParameters] = useState(false);
  const [parametersSchema, setParametersSchema] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [componentParameters, setComponentParameters] = useState<
    Record<string, unknown>
  >({});
  const [initialParameters, setInitialParameters] = useState<
    Record<string, unknown>
  >({});
  const [allowedTraits, setAllowedTraits] = useState<Array<{
    kind?: string;
    name: string;
  }> | null>(null);
  const [traitsLoadError, setTraitsLoadError] = useState<string | null>(null);

  // On a release line: the component's own traits and parameters, which the
  // line inherits, and the line's current overrides. The editors show the
  // merged values; saving writes back only what differs from the component.
  const [inheritedTraits, setInheritedTraits] =
    useState<ComponentTrait[]>(EMPTY_TRAITS);
  const [inheritedParameters, setInheritedParameters] = useState<
    Record<string, unknown>
  >({});
  const [releaseLineOverrides, setReleaseLineOverrides] =
    useState<ReleaseLineOverrides | null>(null);

  // Traits management via usePendingChanges
  const {
    traitsState,
    hasChanges: hasTraitChanges,
    addTrait,
    editTrait,
    deleteTrait,
    undoDelete,
    getTraitsForSave,
  } = usePendingChanges(initialTraits);

  // Parameter changes — exclude fields where the value matches the schema default
  // and the user never had a stored value (initialParameters doesn't have the key).
  const parameterChanges = useMemo(() => {
    const allChanges = deepCompareObjects(
      initialParameters,
      componentParameters,
    );
    if (!parametersSchema) return allChanges;
    const schemaProps = (parametersSchema as any)?.properties || {};
    return allChanges.filter(change => {
      const key = change.path.split('.')[0];
      // If the initial parameters already had this key, it's a real change
      if (key in initialParameters) return true;
      // Otherwise, check if the current value is just the schema default
      const schemaDef = schemaProps[key];
      if (schemaDef?.default !== undefined) {
        return (
          JSON.stringify(componentParameters[key]) !==
          JSON.stringify(schemaDef.default)
        );
      }
      return true;
    });
  }, [initialParameters, componentParameters, parametersSchema]);
  const hasParameterChanges = parameterChanges.length > 0;

  // Build the parameters payload for saving — only include keys that the user
  // has explicitly set or that already existed on the component CR.
  // Keys populated purely from schema defaults (with no stored value) are excluded.
  const getParametersForSave = useCallback((): Record<string, unknown> => {
    if (!parametersSchema) return componentParameters;
    const schemaProps = (parametersSchema as any)?.properties || {};
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(componentParameters)) {
      if (key in initialParameters) {
        // Key existed on the component — always include
        result[key] = value;
      } else {
        // Key only from schema defaults — include only if user changed it from default
        const schemaDef = schemaProps[key];
        if (
          schemaDef?.default === undefined ||
          JSON.stringify(value) !== JSON.stringify(schemaDef.default)
        ) {
          result[key] = value;
        }
      }
    }
    return result;
  }, [componentParameters, initialParameters, parametersSchema]);

  // Track if we should allow navigation (when user confirms discard)
  const allowNavigationRef = useRef(false);
  const pendingNavigationRef = useRef<{
    to: string;
    action: 'push' | 'replace';
  } | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const navigation = useContext(NavigationContext);

  // The component's own Endpoints, staged with the workload and saved after
  // it, so they can route to workload endpoints added or renamed here.
  // Batch workloads have no endpoints to expose.
  const workloadType = (
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT_TYPE] ?? ''
  ).split('/')[0];
  const componentEndpoints = useComponentEndpoints(entity, {
    skip: workloadType === 'cronjob' || workloadType === 'job',
    releaseLine,
  });
  const workloadEndpoints = workloadResource?.spec?.endpoints;
  const {
    allowedEndpoints,
    choices: endpointChoices,
    originals: endpointOriginals,
    renames: endpointRenames,
    mode: endpointMode,
  } = componentEndpoints;
  const endpointPlanInput = useMemo(
    () => ({
      mode: endpointMode,
      endpoints: workloadEndpoints ?? {},
      allowedEndpoints,
      choices: endpointChoices,
      originals: endpointOriginals,
      renames: endpointRenames,
      secondaries: componentEndpoints.secondaries,
    }),
    [
      endpointMode,
      workloadEndpoints,
      allowedEndpoints,
      endpointChoices,
      endpointOriginals,
      endpointRenames,
      componentEndpoints.secondaries,
    ],
  );
  const endpointChanges = useMemo(
    () => planEndpointChanges(endpointPlanInput),
    [endpointPlanInput],
  );
  const endpointChangeItems = useMemo(
    () => endpointChangeList(endpointChanges),
    [endpointChanges],
  );
  const endpointWarnings = useMemo(
    () => typeSwitchWarnings(endpointChanges),
    [endpointChanges],
  );
  const hasEndpointChanges = endpointChanges.length > 0;

  // The workload as on the server; the form shows rows with their
  // Endpoint's visibility merged in, which the saved workload does not carry.
  const serverResourceRef = useRef<WorkloadResource | null>(null);

  // Workload changes as the save writes them: the same comparison the save
  // makes, so the confirmation does not list the visibility of rows exposed
  // through an Endpoint, which their Endpoint carries and the workload keeps
  // at project scope. A new workload has no server copy, so its form
  // baseline is compared instead.
  const workloadComparison = useMemo(
    () =>
      workloadSaveComparison(
        serverResourceRef.current,
        initialResource,
        workloadResource,
        exposedEndpointNames(endpointPlanInput),
      ),
    // serverResourceRef changes only together with initialResource.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialResource, workloadResource, endpointPlanInput],
  );
  const workloadChanges = useWorkloadChanges(
    workloadComparison.before,
    workloadComparison.after,
  );

  // Once the workload and the component's Endpoints have both loaded, show
  // each row with the visibility its Endpoint carries.
  const endpointsPreparedRef = useRef(false);
  const { loading: endpointsLoading, prepare } = componentEndpoints;
  // The editor waits for the component's Endpoints too: they decide the
  // Endpoints tab's form and the rows' visibility, and the form's baseline is
  // set once they're in, so an edit made before then would be taken as saved.
  const pageLoading = isLoading || endpointsLoading;
  useEffect(() => {
    if (endpointsPreparedRef.current || endpointsLoading || isLoading) return;
    if (!workloadResource) return;
    endpointsPreparedRef.current = true;
    const rows = workloadResource.spec?.endpoints;
    if (!rows) {
      prepare({});
      return;
    }
    const prepared = {
      ...workloadResource,
      spec: { ...workloadResource.spec, endpoints: prepare(rows) },
    } as WorkloadResource;
    setWorkloadResource(prepared);
    setInitialResource(JSON.parse(JSON.stringify(prepared)));
  }, [endpointsLoading, isLoading, workloadResource, prepare]);

  // Fetch workload and component config
  useEffect(() => {
    const fetchData = async () => {
      try {
        setIsLoading(true);

        // Fetch workload and traits in parallel
        const [workloadResult, traitsResult] = await Promise.allSettled([
          client.fetchWorkloadInfo(entity, releaseLine),
          client.fetchComponentTraits(entity),
        ]);

        // Handle workload result
        if (workloadResult.status === 'fulfilled') {
          const resource = workloadResult.value;
          serverResourceRef.current = JSON.parse(JSON.stringify(resource));
          setWorkloadResource(resource);
          setInitialResource(JSON.parse(JSON.stringify(resource)));
          setIsNewWorkload(false);
        } else {
          if (isFromSourceComponent(entity)) {
            setLoadError(
              'Workload configuration not found. The workload should have been created automatically after a successful build. Re-run the build workflow.',
            );
          } else {
            setIsNewWorkload(true);
            // On a release line page the entity is the line, so the component
            // comes from its annotation, and the backend names the line's workload.
            const componentName =
              entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT] ||
              entity.metadata.name;
            const defaultResource: WorkloadResource = {
              metadata: {
                name: releaseLine ? '' : entity.metadata.name,
              },
              spec: {
                owner: {
                  projectName:
                    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.PROJECT] ||
                    '',
                  componentName,
                  ...(releaseLine ? { releaseLine } : {}),
                },
                container: {
                  image: '',
                },
              },
            } as WorkloadResource;
            setWorkloadResource(defaultResource);
            setInitialResource(JSON.parse(JSON.stringify(defaultResource)));
          }
        }

        // Handle traits result
        let componentTraits: ComponentTrait[] = [];
        if (traitsResult.status === 'fulfilled') {
          componentTraits = traitsResult.value;
          setInitialTraits(componentTraits);
          setTraitsLoadError(null);
        } else {
          setTraitsLoadError(
            'Failed to load traits. Trait editing is disabled until traits are loaded.',
          );
        }

        // Fetch the component type info: schema (for parameters) and allowedTraits.
        const componentTypeName =
          entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT_TYPE];
        const componentTypeKind =
          entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT_TYPE_KIND];
        if (componentTypeName) {
          // Fetch CT schema from backend
          try {
            const schemaResult = await client.fetchComponentTypeSchema(entity);
            if (schemaResult.success && schemaResult.data) {
              const schema = schemaResult.data;
              const properties = (schema as any)?.properties;
              if (
                properties &&
                typeof properties === 'object' &&
                Object.keys(properties).length > 0
              ) {
                setHasParameters(true);
                setParametersSchema(schema);
              }
            }
          } catch {
            // Schema fetch failure is non-critical
          }

          // Fetch CT entity from catalog for allowedTraits
          try {
            const ctKind =
              componentTypeKind === 'ClusterComponentType'
                ? 'ClusterComponentType'
                : 'ComponentType';
            const ctFilter: Record<string, string> = { kind: ctKind };
            // Namespaced ComponentTypes live under the same namespace as the component
            if (ctKind === 'ComponentType') {
              const ns =
                entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];
              if (ns) {
                ctFilter['metadata.namespace'] = ns;
              }
            }
            const ctEntities = await catalogApi.getEntities({
              filter: ctFilter,
            });
            const matchingCt = ctEntities.items.find(
              e =>
                `${e.spec?.workloadType}/${e.metadata.name}` ===
                componentTypeName,
            );
            const ctAllowedTraits = (matchingCt?.spec as any)?.allowedTraits as
              | Array<{ kind?: string; name: string }>
              | undefined;
            if (ctAllowedTraits && ctAllowedTraits.length > 0) {
              setAllowedTraits(ctAllowedTraits);
            }
          } catch {
            // CT entity fetch failure is non-critical
          }
        }

        let componentParams: Record<string, unknown> = {};
        try {
          const componentDetails = await client.getComponentDetails(entity);
          const params = componentDetails?.parameters;
          if (
            params &&
            typeof params === 'object' &&
            Object.keys(params).length > 0
          ) {
            componentParams = params;
            setComponentParameters(params);
            setInitialParameters(JSON.parse(JSON.stringify(params)));
          }
        } catch {
          // Component details fetch failure is non-critical for parameters
        }

        if (releaseLine) {
          const line = await client.fetchReleaseLine(entity, releaseLine);
          const overrides = pickOverridableProperties(
            line.spec as Record<string, unknown> | undefined,
          );
          const effectiveParams = mergeOverrides(
            componentParams,
            overrides.parameters,
          );
          setReleaseLineOverrides(overrides);
          setInheritedTraits(componentTraits);
          setInheritedParameters(componentParams);
          setInitialTraits(
            mergeTraits(
              componentTraits,
              (overrides.traits ?? []) as ComponentTrait[],
            ),
          );
          setComponentParameters(effectiveParams);
          setInitialParameters(JSON.parse(JSON.stringify(effectiveParams)));
        }
      } catch (e) {
        setLoadError('Failed to load configuration');
      }
      setIsLoading(false);
    };
    fetchData();
    return () => {
      setWorkloadResource(null);
      setInitialResource(null);
      setLoadError(null);
      setSaveError(null);
      setIsNewWorkload(false);
      setInitialTraits(EMPTY_TRAITS);
      setHasParameters(false);
      setParametersSchema(null);
      setComponentParameters({});
      setInitialParameters({});
      setAllowedTraits(null);
      setTraitsLoadError(null);
      setInheritedTraits(EMPTY_TRAITS);
      setInheritedParameters({});
      setReleaseLineOverrides(null);
    };
  }, [entity, client, catalogApi, releaseLine]);

  // Retry fetching traits when initial load failed
  const retryTraitsFetch = useCallback(async () => {
    try {
      setTraitsLoadError(null);
      const traits = await client.fetchComponentTraits(entity);
      if (releaseLine) {
        setInheritedTraits(traits);
        setInitialTraits(
          mergeTraits(
            traits,
            (releaseLineOverrides?.traits ?? []) as ComponentTrait[],
          ),
        );
      } else {
        setInitialTraits(traits);
      }
    } catch {
      setTraitsLoadError(
        'Failed to load traits. Trait editing is disabled until traits are loaded.',
      );
    }
  }, [client, entity, releaseLine, releaseLineOverrides]);

  // Combined unsaved state
  const hasUnsavedWork =
    workloadChanges.hasChanges ||
    hasTraitChanges ||
    hasParameterChanges ||
    hasEndpointChanges ||
    isEditing;

  // Warn user before leaving page with unsaved changes (browser navigation/tab close)
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedWork && !allowNavigationRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedWork]);

  // Block in-app navigation when there are unsaved changes (menu clicks, etc.)
  useEffect(() => {
    if (!hasUnsavedWork || !navigation) {
      return undefined;
    }

    const navigator = navigation.navigator as Navigator;
    const originalPush = navigator.push;
    const originalReplace = navigator.replace;
    const currentPathname = location.pathname;

    const isSamePageNavigation = (to: any): boolean => {
      const targetPathname =
        typeof to === 'string' ? to.split('?')[0] : to.pathname;
      return targetPathname === currentPathname;
    };

    navigator.push = (to: any, state?: any) => {
      if (allowNavigationRef.current || isSamePageNavigation(to)) {
        originalPush.call(navigator, to, state);
        return;
      }
      pendingNavigationRef.current = {
        to: typeof to === 'string' ? to : to.pathname,
        action: 'push',
      };
      setShowUnsavedChangesDialog(true);
    };

    navigator.replace = (to: any, state?: any) => {
      if (allowNavigationRef.current || isSamePageNavigation(to)) {
        originalReplace.call(navigator, to, state);
        return;
      }
      pendingNavigationRef.current = {
        to: typeof to === 'string' ? to : to.pathname,
        action: 'replace',
      };
      setShowUnsavedChangesDialog(true);
    };

    return () => {
      navigator.push = originalPush;
      navigator.replace = originalReplace;
    };
  }, [hasUnsavedWork, navigation, location.pathname]);

  const isFromSource = isFromSourceComponent(entity);
  const spec = workloadResource?.spec;
  const hasImage = !!spec?.container?.image?.trim();

  const hasComponentChanges =
    workloadChanges.hasChanges || hasTraitChanges || hasParameterChanges;
  const hasAnyChanges = hasComponentChanges || hasEndpointChanges;

  const handleSave = async () => {
    if (!workloadResource) {
      return;
    }
    if (!isFromSource && !spec?.container?.image?.trim()) {
      setSaveError('A container image is required before saving.');
      return;
    }
    setIsProcessing(true);
    setSaveError(null);
    setSaveWarning(null);
    // The workload as saved: in the Endpoints form, rows exposed through an
    // Endpoint keep only the project scope the server copy gives them, since
    // their Endpoint carries the visibility the form shows; in the legacy
    // form every row keeps its visibility. It is compared with the server
    // copy rather than the form, since switching forms changes the workload
    // without changing what the form shows.
    const toSave = workloadForSave(
      workloadResource,
      exposedEndpointNames(endpointPlanInput),
      serverResourceRef.current,
    );
    const workloadDirty =
      isNewWorkload ||
      deepCompareObjects(
        workloadForSave(serverResourceRef.current, []) ?? {},
        workloadForSave(toSave, []) ?? {},
      ).length > 0;
    const componentChanged =
      workloadDirty || hasTraitChanges || hasParameterChanges;
    try {
      if (workloadDirty && toSave) {
        const result = await client.applyWorkload(
          entity,
          toSave,
          isNewWorkload,
          releaseLine,
        );
        serverResourceRef.current = JSON.parse(JSON.stringify(result));
        // The form keeps its rows (with Endpoint visibility) as the new
        // baseline, so a retry after an Endpoint failure plans the same calls.
        // It takes the saved metadata, though: a release line's first
        // workload gets its name from the server, and a later save updates
        // it by that name.
        const saved = {
          ...workloadResource,
          metadata: result.metadata ?? workloadResource.metadata,
        } as WorkloadResource;
        setWorkloadResource(saved);
        setInitialResource(JSON.parse(JSON.stringify(saved)));
        setIsNewWorkload(false);
      }

      if ((hasTraitChanges || hasParameterChanges) && releaseLine) {
        // Save the line's overrides: what differs from the component, keeping
        // the overrides edited elsewhere (autoDeploy, build parameters).
        const overrides: ReleaseLineOverrides = {
          ...releaseLineOverrides,
          parameters: diffOverrides(
            getParametersForSave(),
            inheritedParameters,
          ),
          traits: diffTraits(getTraitsForSave(), inheritedTraits),
        };
        await client.updateReleaseLine(entity, releaseLine, overrides);
        setReleaseLineOverrides(overrides);
      } else if (hasTraitChanges || hasParameterChanges) {
        await client.updateComponentConfig(
          entity,
          hasTraitChanges ? getTraitsForSave() : undefined,
          hasParameterChanges ? getParametersForSave() : undefined,
        );
      }

      let cleanupWarnings: string[] = [];
      let changedEndpoints: string[] | undefined;
      if (hasEndpointChanges) {
        const applied = await componentEndpoints.apply(
          workloadResource.spec?.endpoints ?? {},
          !!autoDeployEnabled,
          lowestEnvironment,
        );
        cleanupWarnings = applied?.warnings ?? [];
        changedEndpoints = applied?.changedEndpoints;
        // A visibility change shows on the workload rows but is saved on the
        // Endpoint, so the workload wasn't saved above. The form is now saved
        // as it is: make it the baseline, or the page would still report
        // unsaved changes.
        if (!workloadDirty) {
          setInitialResource(JSON.parse(JSON.stringify(workloadResource)));
        }
      }

      setIsProcessing(false);
      // The Endpoints' new releases are cut and deployed asynchronously, and
      // the component's binding doesn't change, so nothing else would make the
      // deploy view pick them up without a reload.
      if (hasEndpointChanges) beginAwaitingEndpointRollout(changedEndpoints);
      // The save went through, but an Endpoint's cleanup didn't: stay on the
      // page so the warning is seen, rather than navigating away from it.
      const stay = cleanupWarnings.length > 0;
      if (stay) setSaveWarning(cleanupWarnings.join(' '));
      if (autoDeployEnabled && !componentChanged) {
        // Only Endpoints changed: the component gets no new release, and each
        // Endpoint deploys its own new release.
        allowNavigationRef.current = true;
        notification.showSuccess('Endpoints saved.');
        if (!stay) onReleaseCreated();
      } else if (autoDeployEnabled) {
        // Auto-deploy controller will create a ComponentRelease itself; manual
        // creation here would be a redundant sibling release that's never bound.
        // We're about to navigate via onReleaseCreated, so disarm the
        // unsaved-changes guard.
        allowNavigationRef.current = true;
        notification.showSuccess(
          `Component saved. Auto-deploy will create a release and roll it out to ${lowestEnvironment} shortly.`,
        );
        // Kick off the post-save poll. The controller updates
        // Component.status asynchronously (a few seconds); the hook polls
        // until latestRelease.name advances (success — clears the
        // "Deploying…" pill), the Ready condition reports an error (the
        // Setup card then surfaces the controller failure), or 30s elapses.
        beginAwaitingNewRelease();
        if (!stay) onReleaseCreated();
      } else {
        // Manual-release path: keep the guard armed — the user stays on the
        // page to name the release; bypassing unsaved-changes protection here
        // would leak past the release dialog.
        setShowCreateReleaseDialog(true);
      }
    } catch (e: unknown) {
      setIsProcessing(false);
      setSaveError(getErrorMessage(e));
    }
  };

  const handleReleaseCreated = (releaseName: string) => {
    setShowCreateReleaseDialog(false);
    notification.showSuccess(`Created release ${releaseName}`);
    refetchReleases();
    // About to navigate via onReleaseCreated — disarm the guard now, after
    // the release has been created successfully.
    allowNavigationRef.current = true;
    onReleaseCreated();
  };

  const enableNext = isFromSource
    ? hasImage && !pageLoading
    : !pageLoading && !!spec?.container?.image?.trim();

  const getAlertMessage = () => {
    if (isFromSource && !hasImage) {
      return 'Build your application first to generate a container image.';
    }
    return 'Configure your workload, then save to create a release snapshot.';
  };

  const handleButtonClick = () => {
    // The branch below depends on autoDeployEnabled; if the toggle state
    // hasn't settled yet, defer rather than send the user down the wrong
    // flow. The button is also disabled while loading, but guard here too
    // so any imperative trigger (Enter on a focused button, etc.) is safe.
    if (autoDeployLoading) return;
    if (hasAnyChanges) {
      setShowConfirmDialog(true);
      return;
    }
    if (autoDeployEnabled) {
      // No changes + auto-deploy on: nothing to do here. The controller already
      // owns the release lifecycle — just hand control back to the caller.
      onReleaseCreated();
      return;
    }
    // No changes — workload is already up-to-date; jump straight to
    // naming and creating the release snapshot.
    setShowCreateReleaseDialog(true);
  };

  const handleConfirmSave = () => {
    setShowConfirmDialog(false);
    handleSave();
  };

  const handleBackClick = () => {
    if (hasUnsavedWork) {
      setShowUnsavedChangesDialog(true);
    } else {
      onBack();
    }
  };

  const getButtonText = () => {
    if (isProcessing) return 'Saving...';
    if (hasAnyChanges)
      return autoDeployEnabled ? 'Save & deploy' : 'Save & continue';
    return autoDeployEnabled ? 'Close' : 'Continue';
  };

  const totalChanges =
    workloadChanges.total +
    (hasTraitChanges
      ? traitsState.filter(t => t.state !== 'original').length
      : 0) +
    parameterChanges.length +
    endpointChangeItems.length;

  // Header actions - Next/Save & Next button
  const headerActions = !pageLoading ? (
    <Button
      variant="contained"
      color="primary"
      onClick={handleButtonClick}
      disabled={
        isProcessing ||
        pageLoading ||
        autoDeployLoading ||
        !enableNext ||
        isEditing
      }
      startIcon={
        isProcessing ? (
          <CircularProgress size={20} color="inherit" />
        ) : undefined
      }
    >
      {getButtonText()}
    </Button>
  ) : null;

  // Callbacks for traits (stable references)
  const handleAddTrait = useCallback(
    (trait: ComponentTrait) => addTrait(trait),
    [addTrait],
  );
  const handleEditTrait = useCallback(
    (instanceName: string, updated: ComponentTrait) =>
      editTrait(instanceName, updated),
    [editTrait],
  );
  const handleDeleteTrait = useCallback(
    (instanceName: string) => {
      const trait = traitsState.find(t => t.instanceName === instanceName);
      // A release line can override an inherited trait but not drop it.
      if (releaseLine && trait && isInheritedTrait(trait, inheritedTraits)) {
        setSaveError(
          `The ${instanceName} trait is inherited from the component and cannot be removed on a release line. Remove it on the component's Definition page, or edit it here to override its configuration.`,
        );
        return;
      }
      deleteTrait(instanceName);
    },
    [deleteTrait, traitsState, releaseLine, inheritedTraits],
  );
  const handleUndoDeleteTrait = useCallback(
    (instanceName: string) => undoDelete(instanceName),
    [undoDelete],
  );

  const getTitle = () => {
    if (autoDeployLoading) {
      return <Skeleton variant="text" width={220} height={36} />;
    }
    return autoDeployEnabled ? 'Configure component' : 'Create release';
  };

  const getSubtitle = () => {
    if (autoDeployLoading) {
      return <Skeleton variant="text" width={420} />;
    }
    return autoDeployEnabled
      ? "Review and update your component's configuration. Auto-deploy will create a release automatically on save."
      : "Review and update your component's configuration, then snapshot it as a release.";
  };

  return (
    <DetailPageLayout
      title={getTitle()}
      subtitle={getSubtitle()}
      onBack={handleBackClick}
      actions={headerActions}
    >
      {pageLoading && (
        <Box className={classes.loadingContainer}>
          <Skeleton variant="rect" width="100%" height={200} />
          <Skeleton variant="rect" width="100%" height={100} />
          <Skeleton variant="rect" width="100%" height={100} />
        </Box>
      )}

      {loadError && !pageLoading && (
        <Box className={classes.errorContainer}>
          <Typography variant="body1">{loadError}</Typography>
        </Box>
      )}

      {saveError && !pageLoading && (
        <Box mb={2}>
          <Alert severity="error" onClose={() => setSaveError(null)}>
            {saveError}
          </Alert>
        </Box>
      )}

      {saveWarning && !pageLoading && (
        <Box mb={2}>
          <Alert severity="warning" onClose={() => setSaveWarning(null)}>
            {saveWarning}
          </Alert>
        </Box>
      )}

      {!pageLoading && !loadError && releaseLine && (
        <Box mb={2}>
          <Alert severity="info">
            Showing the component's configuration with the {releaseLine} release
            line's overrides applied. Parameter and trait changes are saved as
            overrides on {releaseLine}; the component itself is edited on its
            Definition page.
          </Alert>
        </Box>
      )}

      {!pageLoading && !loadError && isNewWorkload && (
        <Box mb={2}>
          <Alert severity="info">
            Configure your workload below to enable deployment.
          </Alert>
        </Box>
      )}

      {!pageLoading && !loadError && !isNewWorkload && !enableNext && (
        <Box mb={2}>
          <Alert severity={isFromSource && !hasImage ? 'warning' : 'info'}>
            {getAlertMessage()}
          </Alert>
        </Box>
      )}

      {!pageLoading && !loadError && (
        <WorkloadProvider
          builds={EMPTY_BUILDS}
          workloadResource={workloadResource}
          setWorkloadResource={setWorkloadResource}
          isDeploying={isProcessing || pageLoading}
          initialResource={initialResource}
          onEditingChange={setIsEditing}
        >
          <WorkloadEditor
            componentTypeName={
              entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT_TYPE]
            }
            envDataPlane={lowestEnvDataPlane}
            initialTab={initialTab}
            onTabChange={onTabChange}
            traitsState={traitsState}
            allowedTraits={allowedTraits}
            onAddTrait={handleAddTrait}
            onEditTrait={handleEditTrait}
            onDeleteTrait={handleDeleteTrait}
            onUndoDeleteTrait={handleUndoDeleteTrait}
            hasTraitChanges={hasTraitChanges}
            traitsLoadError={traitsLoadError}
            onRetryTraits={retryTraitsFetch}
            hasParameters={hasParameters}
            parametersSchema={parametersSchema}
            parameters={componentParameters}
            onParametersChange={setComponentParameters}
            hasParameterChanges={hasParameterChanges}
            workloadChanges={workloadChanges}
            parameterChangesCount={parameterChanges.length}
            componentEndpoints={componentEndpoints}
            endpointChangesCount={endpointChangeItems.length}
          />
        </WorkloadProvider>
      )}

      <WorkloadSaveConfirmationDialog
        open={showConfirmDialog}
        onCancel={() => setShowConfirmDialog(false)}
        onConfirm={handleConfirmSave}
        changes={workloadChanges}
        saving={isProcessing}
        traitsState={hasTraitChanges ? traitsState : undefined}
        parameterChanges={parameterChanges}
        endpointChanges={endpointChangeItems}
        endpointWarnings={endpointWarnings}
        autoDeploy={autoDeployEnabled}
        lowestEnvironmentName={lowestEnvironment}
      />

      <UnsavedChangesDialog
        open={showUnsavedChangesDialog}
        onDiscard={() => {
          allowNavigationRef.current = true;
          setShowUnsavedChangesDialog(false);

          if (pendingNavigationRef.current) {
            const { to, action } = pendingNavigationRef.current;
            if (action === 'push') {
              navigate(to);
            } else {
              navigate(to, { replace: true });
            }
            pendingNavigationRef.current = null;
          } else {
            onBack();
          }

          setTimeout(() => {
            allowNavigationRef.current = false;
          }, 100);
        }}
        onStay={() => {
          setShowUnsavedChangesDialog(false);
          pendingNavigationRef.current = null;
        }}
        changeCount={totalChanges}
      />

      <CreateReleaseDialog
        open={showCreateReleaseDialog}
        onClose={() => setShowCreateReleaseDialog(false)}
        onCreated={handleReleaseCreated}
        existingReleases={releases}
        autoDeployEnabled={autoDeployEnabled}
        firstEnvironmentName={lowestEnvironment}
      />
    </DetailPageLayout>
  );
};
