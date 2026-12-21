// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  APP_LANGUAGE_KEY,
  activityAthleteEvent,
  activityEquipmentEvent,
  activityFinishRequestedEvent,
  activityInterruptedEvent,
  activityPauseRequestedEvent,
  activityResumeRequestedEvent,
  activityStartRequestedEvent,
  activityStateChangedEvent,
  activityTeleportRequestedEvent,
  activityWorkoutRequestedEvent,
  activityWorldRequestedEvent,
  appLanguageSetService,
  appLanguageState,
  appLinkState,
  athleteProfileChangedEvent,
  athleteProfileState,
  athleteProfileUpdateService,
  authBrowserSignInCapability,
  bleBridgeConnectorCapability,
  bleCentralCapability,
  bridgeCompanionsState,
  bridgeConnectService,
  bridgeDisconnectService,
  bridgeForgetService,
  bridgeLinkState,
  bridgePairingState,
  bridgePairService,
  configSnapshotCapability,
  controllerBindingsSetService,
  controllerBindingsState,
  controllerButtonsChangedEvent,
  DEFAULT_LANGUAGE,
  dataArchiveCapability,
  dataDropCapability,
  dataFetchCapability,
  dataLibrarySourcesState,
  dataPickCapability,
  dataPictureCapability,
  dataSelectService,
  dataSourceState,
  dataToggleLibraryService,
  dataToggleUploadService,
  dataUploadTargetsState,
  deviceConnectionChangedEvent,
  deviceConnectService,
  deviceDiscoverService,
  deviceForgetService,
  deviceRawNotificationEvent,
  deviceRawReadEvent,
  deviceRawWriteEvent,
  deviceRawWriteFailedEvent,
  deviceStatusState,
  drivetrainFreewheelCapability,
  drivetrainGearChangedEvent,
  drivetrainShiftRequestedEvent,
  drivetrainVirtualGearCapability,
  type EventDefinition,
  type EventSubscription,
  equipmentBicycleChangedEvent,
  exportFitState,
  fileDropCancelService,
  fileDropImportService,
  fileDropState,
  filesSaveService,
  ftpDetectionSetService,
  ftpDetectionState,
  godotViewStartService,
  godotViewState,
  godotViewStopService,
  godotViewTimetableService,
  type HostPlatform,
  hudSettingsSetService,
  hudSettingsState,
  jobCancelService,
  jobDismissService,
  jobPauseService,
  jobResumeService,
  jobState,
  measurementCadenceEvent,
  measurementHeartRateEvent,
  measurementPowerEvent,
  measurementTrainerSpeedEvent,
  mediaPlaceSetService,
  mediaPlaceState,
  mediaPlacesCapability,
  metricCadenceCapability,
  metricCadenceEvent,
  metricHeartRateCapability,
  metricHeartRateEvent,
  metricPowerCapability,
  metricPowerEvent,
  metricPowerHeartRateRatioCapability,
  metricPowerHeartRateRatioEvent,
  metricTrainerSpeedCapability,
  metricTrainerSpeedEvent,
  musicPositionEvent,
  musicSongFetchService,
  musicSongState,
  musicSongTimingService,
  netHttpCapability,
  netWebSocketCapability,
  nextRideSetService,
  nextRideState,
  type PluginLogger,
  physicsBicycleCapability,
  physicsEnvironmentCapability,
  physicsMotionCapability,
  physicsPowertrainCapability,
  physicsResistanceCapability,
  physicsRiderCapability,
  physicsStateBatchEvent,
  physicsStateEvent,
  physicsTotalResistanceCapability,
  physicsTrainerLoadCapability,
  pluginsInstallService,
  pluginsPreviewService,
  pluginsRemoveService,
  pluginsSetEnabledService,
  pluginsState,
  processRunCapability,
  type RecoverableRide,
  recordingContinueService,
  recordingDeleteService,
  recordingFinishService,
  recordingRecoverableState,
  recordingRenameService,
  recordingRideState,
  rideBriefingSetService,
  rideBriefingState,
  rideDataScreenshotService,
  rideFtpTestState,
  rideScreenshotCaptureState,
  rideScreenshotDeleteService,
  rideScreenshotReadService,
  rideScreenshotService,
  rideScreenshotsService,
  rideSummaryState,
  roadWindowCloseService,
  roadWindowOpenService,
  roadWindowState,
  roadWindowTimetableService,
  routeCancelService,
  routeDownloaderCapability,
  routeDownloadOptionsService,
  routeFetchService,
  routeImportPreviewService,
  routeImportService,
  routeImportState,
  routeJunctionsState,
  routeOfferState,
  routeRefreshService,
  routeRemoveService,
  type ServiceDefinition,
  type StateDefinition,
  spatialTerrainCapability,
  storageAppFilesCapability,
  storageMediaCapability,
  storageSecretsCapability,
  streamCacheCapability,
  streamCacheSetService,
  streamCacheState,
  type TimeSource,
  trainerCatchUpChosenEvent,
  trainerCatchUpSetService,
  trainerCatchUpState,
  trainerCommandEvent,
  trainerCompensationChosenEvent,
  trainerCompensationSetService,
  trainerCompensationState,
  trainerControlChangedEvent,
  trainerErgRequestedEvent,
  trainerFreewheelChosenEvent,
  trainerFreewheelSetService,
  trainerFreewheelState,
  trainerShiftingChosenEvent,
  trainerShiftingSetService,
  trainerShiftingState,
  trainerTargetPowerEvent,
  trainerZwiftDataEvent,
  trainingAccountState,
  trainingCalendarHandOverService,
  trainingCalendarMoveService,
  trainingCalendarPlanService,
  trainingCalendarRemoveService,
  trainingCalendarState,
  trainingConnectService,
  trainingDisconnectService,
  trainingHistoryDetailService,
  trainingHistoryFitService,
  trainingHistoryPeaksService,
  trainingHistoryRemoveService,
  trainingHistoryRoutesService,
  trainingHistoryState,
  trainingLibraryLoadService,
  trainingLibraryRemoveService,
  trainingLibrarySaveService,
  trainingLibraryState,
  trainingRangeLoadService,
  trainingRefreshService,
  trainingUploadService,
  trainingUploadState,
  trashItemState,
  trashPurgeService,
  trashPutService,
  trashRestoreService,
  uiMusicObservedEvent,
  uiPositionObservedEvent,
  uiTerrainObservedEvent,
  videoInterpolatorCapability,
  videoRefinementState,
  videoRefineService,
  videoViewCloseService,
  videoViewFlushService,
  videoViewOpenService,
  videoViewSamplesService,
  videoViewState,
  videoViewTimetableService,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutNextStepRequestedEvent,
  workoutStepChangedEvent,
  worldPositionEvent,
  worldTerrainPreviewEvent,
} from '@ridrs/contracts';
import { PluginHost, type PluginHostOptions, type PluginSource } from '@ridrs/core';
import type { FrameSource } from '@ridrs/presentation';
import { continueRecording } from '@ridrs/replay';
import { createInProcessUiBridge, type InProcessUiBridge } from '@ridrs/ui-bridge';
import type { UiLogger } from '@ridrs/ui-sdk';
import { mountShell, type ShellOptions } from '@ridrs/ui-shell';

/** Every event the host can resolve by id and the UI bridge may carry (subject to the allow-list). */
export const RIDRS_EVENTS: readonly EventDefinition[] = [
  activityStartRequestedEvent,
  activityFinishRequestedEvent,
  activityPauseRequestedEvent,
  activityResumeRequestedEvent,
  activityInterruptedEvent,
  activityWorldRequestedEvent,
  activityTeleportRequestedEvent,
  activityWorkoutRequestedEvent,
  activityStateChangedEvent,
  deviceConnectionChangedEvent,
  controllerButtonsChangedEvent,
  measurementPowerEvent,
  measurementCadenceEvent,
  measurementTrainerSpeedEvent,
  measurementHeartRateEvent,
  metricPowerEvent,
  metricCadenceEvent,
  metricTrainerSpeedEvent,
  metricHeartRateEvent,
  metricPowerHeartRateRatioEvent,
  physicsStateEvent,
  physicsStateBatchEvent,
  uiPositionObservedEvent,
  uiMusicObservedEvent,
  musicPositionEvent,
  uiTerrainObservedEvent,
  worldPositionEvent,
  worldTerrainPreviewEvent,
  deviceRawNotificationEvent,
  deviceRawReadEvent,
  deviceRawWriteEvent,
  deviceRawWriteFailedEvent,
  drivetrainGearChangedEvent,
  drivetrainShiftRequestedEvent,
  equipmentBicycleChangedEvent,
  activityEquipmentEvent,
  athleteProfileChangedEvent,
  activityAthleteEvent,
  trainerCommandEvent,
  trainerControlChangedEvent,
  trainerErgRequestedEvent,
  trainerTargetPowerEvent,
  trainerShiftingChosenEvent,
  trainerFreewheelChosenEvent,
  trainerCompensationChosenEvent,
  trainerCatchUpChosenEvent,
  trainerZwiftDataEvent,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutNextStepRequestedEvent,
  workoutStepChangedEvent,
];

/** Every capability the host resolves. */
const CAPABILITIES = [
  bleCentralCapability,
  bleBridgeConnectorCapability,
  metricPowerCapability,
  metricCadenceCapability,
  metricTrainerSpeedCapability,
  metricHeartRateCapability,
  metricPowerHeartRateRatioCapability,
  physicsBicycleCapability,
  physicsRiderCapability,
  physicsEnvironmentCapability,
  physicsResistanceCapability,
  physicsTotalResistanceCapability,
  physicsPowertrainCapability,
  physicsMotionCapability,
  physicsTrainerLoadCapability,
  drivetrainVirtualGearCapability,
  drivetrainFreewheelCapability,
  configSnapshotCapability,
  storageAppFilesCapability,
  spatialTerrainCapability,
  netHttpCapability,
  netWebSocketCapability,
  authBrowserSignInCapability,
  storageSecretsCapability,
  storageMediaCapability,
  mediaPlacesCapability,
  streamCacheCapability,
  videoInterpolatorCapability,
  dataFetchCapability,
  dataArchiveCapability,
  dataPictureCapability,
  routeDownloaderCapability,
  processRunCapability,
  dataDropCapability,
  dataPickCapability,
];

/** Every app state topic the host knows (ADR 0068): owned and watched beside the bus. */
const STATES: readonly StateDefinition[] = [
  appLanguageState,
  trainerShiftingState,
  trainerFreewheelState,
  trainerCompensationState,
  trainerCatchUpState,
  controllerBindingsState,
  hudSettingsState,
  dataSourceState,
  dataLibrarySourcesState,
  dataUploadTargetsState,
  athleteProfileState,
  musicSongState,
  routeOfferState,
  routeJunctionsState,
  videoRefinementState,
  jobState,
  mediaPlaceState,
  streamCacheState,
  pluginsState,
  fileDropState,
  routeImportState,
  bridgeLinkState,
  bridgeCompanionsState,
  bridgePairingState,
  deviceStatusState,
  recordingRideState,
  recordingRecoverableState,
  exportFitState,
  trainingAccountState,
  trainingCalendarState,
  trainingHistoryState,
  rideBriefingState,
  nextRideState,
  trashItemState,
  trainingLibraryState,
  trainingUploadState,
  appLinkState,
  rideScreenshotCaptureState,
  rideSummaryState,
  rideFtpTestState,
  ftpDetectionState,
  videoViewState,
  roadWindowState,
  godotViewState,
];

/** Every service the host knows (ADR 0068): provided and called beside the bus. */
const SERVICES: readonly ServiceDefinition[] = [
  videoViewOpenService,
  videoViewSamplesService,
  videoViewTimetableService,
  videoViewFlushService,
  videoViewCloseService,
  roadWindowOpenService,
  roadWindowTimetableService,
  roadWindowCloseService,
  godotViewStartService,
  godotViewTimetableService,
  godotViewStopService,
  appLanguageSetService,
  trainerShiftingSetService,
  trainerFreewheelSetService,
  ftpDetectionSetService,
  trainerCompensationSetService,
  trainerCatchUpSetService,
  controllerBindingsSetService,
  hudSettingsSetService,
  dataSelectService,
  dataToggleLibraryService,
  dataToggleUploadService,
  athleteProfileUpdateService,
  musicSongTimingService,
  musicSongFetchService,
  routeFetchService,
  routeDownloadOptionsService,
  pluginsPreviewService,
  pluginsInstallService,
  pluginsSetEnabledService,
  pluginsRemoveService,
  routeCancelService,
  bridgePairService,
  bridgeConnectService,
  bridgeDisconnectService,
  bridgeForgetService,
  deviceConnectService,
  deviceForgetService,
  deviceDiscoverService,
  filesSaveService,
  recordingContinueService,
  recordingFinishService,
  recordingDeleteService,
  recordingRenameService,
  rideScreenshotService,
  rideScreenshotsService,
  rideScreenshotReadService,
  rideScreenshotDeleteService,
  rideDataScreenshotService,
  routeRemoveService,
  routeRefreshService,
  videoRefineService,
  jobCancelService,
  jobDismissService,
  jobPauseService,
  jobResumeService,
  mediaPlaceSetService,
  streamCacheSetService,
  fileDropCancelService,
  fileDropImportService,
  routeImportPreviewService,
  routeImportService,
  trainingCalendarHandOverService,
  trainingCalendarMoveService,
  trainingCalendarPlanService,
  trainingCalendarRemoveService,
  trainingHistoryRemoveService,
  trainingHistoryDetailService,
  trainingHistoryFitService,
  trainingHistoryPeaksService,
  trainingHistoryRoutesService,
  trainingConnectService,
  trainingDisconnectService,
  trainingLibraryLoadService,
  trainingLibraryRemoveService,
  trainingLibrarySaveService,
  trainingRangeLoadService,
  trainingRefreshService,
  trainingUploadService,
  rideBriefingSetService,
  nextRideSetService,
  trashPutService,
  trashRestoreService,
  trashPurgeService,
];

/** Port to the platform's "keep the display on" facility. */
export interface KeepAwakePort {
  setKeepAwake(on: boolean): void;
}

export interface RidrsAppOptions {
  readonly sources: readonly PluginSource[];
  readonly root: HTMLElement;
  readonly logger: PluginLogger;
  readonly uiLogger?: UiLogger;
  /** The live clock's time source; the OS's monotonic clock by default. */
  readonly timeSource?: TimeSource;
  readonly disabledPlugins?: Iterable<string>;
  /** Keeps the display on while a ride runs: nobody touches the screen while pedalling. */
  readonly keepAwake?: KeepAwakePort;
  /** Paces the UI's render clock; requestAnimationFrame by default (tests pass a timer source). */
  readonly frameSource?: FrameSource;
  /** The platform's back button (Android's); it goes back like Escape. */
  readonly backButton?: ShellOptions['backButton'];
  /** Host fullscreen & native cursor bridge (desktop Tauri window). */
  readonly fullscreen?: ShellOptions['fullscreen'];
  /** The height of the window's title bar over the page (the Mac app's overlay title bar). */
  readonly titleBar?: ShellOptions['titleBar'];
  /** Who runs the host; recordings name it. */
  readonly platform?: HostPlatform;
}

export interface RidrsApp {
  /** The running host; another one once an interrupted ride was continued (ADR 0057). */
  readonly host: PluginHost;
  /** Unmounts the UI and disposes the host. */
  close(): Promise<void>;
}

/** One host with its UI bridge, shell and the root's own subscriptions. */
interface Composed {
  readonly host: PluginHost;
  readonly bridge: InProcessUiBridge;
  readonly subscriptions: readonly EventSubscription[];
  unmount?: () => void;
}

/**
 * Composition root of the native app: host, in-process UI bridge and shell in one process. Shared
 * by the Tauri WebView (bundled plugins) and the Cucumber e2e scenarios (plugin folders). This
 * device's Bluetooth and the companion bridge both provide `ble.central`: they run at once.
 * When the rider continues an interrupted ride, the root composes a continuing host in place of
 * the running one (ADR 0057).
 */
export async function startRidrsApp(options: RidrsAppOptions): Promise<RidrsApp> {
  const hostOptions: PluginHostOptions = {
    sources: options.sources,
    disabledPlugins: options.disabledPlugins,
    timeSource: options.timeSource,
    logger: options.logger,
    capabilities: CAPABILITIES,
    events: RIDRS_EVENTS,
    states: STATES,
    services: SERVICES,
    platform: options.platform,
  };
  const keepAwake = options.keepAwake;
  let current: Composed | undefined;
  let continuing: Promise<void> | undefined;
  /** The host composed last; `attach` sets it, also from inside `continueRecording`. */
  const latest = (): Composed | undefined => current;

  // Before start, so values published while plugins start (the initial activity state) are cached.
  const attach = (host: PluginHost): Composed => {
    // Only the root can continue a ride: it composes the continuing host (ADR 0057, ADR 0069).
    host.provideService('ridrs-app', recordingContinueService, ({ sessionId }) => {
      const ride = host.getState(recordingRecoverableState.id).get(sessionId) as
        | RecoverableRide
        | undefined;
      if (!ride) {
        throw new Error(`No interrupted ride ${sessionId} is on offer`);
      }
      continuing ??= continueRide(ride.file).finally(() => {
        continuing = undefined;
      });
      return {};
    });
    const subscriptions = [
      // The page speaks the app's language (ADR 0072), so screen readers pronounce it right.
      host.watchState('ridrs-app', appLanguageState.id, ({ entries }) => {
        const language = entries.get(APP_LANGUAGE_KEY);
        options.root.ownerDocument.documentElement.lang =
          typeof language === 'string' ? language : DEFAULT_LANGUAGE;
      }),
      ...(keepAwake
        ? [
            host.subscribeEvent('ridrs-app', activityStateChangedEvent, ({ payload }) =>
              keepAwake.setKeepAwake(payload.state === 'running'),
            ),
          ]
        : []),
    ];
    const composed: Composed = {
      host,
      bridge: createInProcessUiBridge(host, RIDRS_EVENTS),
      subscriptions,
    };
    current = composed;
    return composed;
  };

  const mount = (composed: Composed): void => {
    composed.unmount = mountShell(options.root, composed.bridge, {
      logger: options.uiLogger ?? console,
      frameSource: options.frameSource,
      backButton: options.backButton,
      fullscreen: options.fullscreen,
      titleBar: options.titleBar,
    });
  };

  const teardown = async (composed: Composed): Promise<void> => {
    composed.unmount?.();
    for (const subscription of composed.subscriptions) {
      subscription.unsubscribe();
    }
    keepAwake?.setKeepAwake(false);
    composed.bridge.dispose();
    await composed.host.dispose();
  };

  const startFresh = async (): Promise<void> => {
    const composed = attach(new PluginHost(hostOptions));
    await composed.host.start();
    mount(composed);
  };

  /** Reads the journal, closes the running host and continues the ride in a new one. */
  async function continueRide(file: string): Promise<void> {
    const running = current;
    const storage = running?.host.getProvider(storageAppFilesCapability);
    if (!running || !storage) {
      return;
    }
    let text: string;
    try {
      text = new TextDecoder().decode(await storage.read(file));
    } catch (error) {
      options.logger.error({ err: error, file }, 'the interrupted ride could not be read');
      return;
    }
    await teardown(running);
    current = undefined;
    try {
      // The continuing host's bridge and subscriptions are attached before it starts.
      await continueRecording(text, { ...hostOptions, file, beforeStart: attach });
      const composed = latest();
      if (!composed) {
        throw new Error('no continuing host');
      }
      mount(composed);
      options.logger.info({ file }, 'interrupted ride continued');
    } catch (error) {
      // The ride stays in its journal; the app goes on without it.
      options.logger.error({ err: error, file }, 'the interrupted ride could not be continued');
      const failed = latest();
      if (failed) {
        await teardown(failed);
      }
      await startFresh();
    }
  }

  await startFresh();
  options.logger.info('ridrs app started');

  let closing: Promise<void> | undefined;
  return {
    get host() {
      const composed = latest();
      if (!composed) {
        throw new Error('The ridrs app has no host');
      }
      return composed.host;
    },
    close() {
      closing ??= (async () => {
        await continuing?.catch(() => undefined);
        const composed = latest();
        if (composed) {
          await teardown(composed);
        }
        options.logger.info('host stopped');
      })();
      return closing;
    },
  };
}
