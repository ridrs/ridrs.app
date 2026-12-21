// SPDX-License-Identifier: AGPL-3.0-or-later

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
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
  bleCentralCapability,
  type CapabilityContract,
  configSnapshotCapability,
  controllerBindingsSetService,
  controllerBindingsState,
  controllerButtonsChangedEvent,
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
  nextRideSetService,
  nextRideState,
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
  streamCacheCapability,
  streamCacheSetService,
  streamCacheState,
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
import { PluginHost, type PluginHostOptions } from '@ridrs/core';
import { createFileSystemPluginSource } from '@ridrs/core/node';
import { continueRecording } from '@ridrs/replay';
import pino from 'pino';
import pretty from 'pino-pretty';
import { runRecordingCommand } from './recording-cli.ts';

/**
 * Plugins that need a runtime this host does not have (the Tauri WebView). Excluded like `--disable`,
 * mirroring how `apps/native` leaves Node-only plugins out of its bundle.
 */
const PLUGINS_FOR_OTHER_RUNTIMES = [
  'transport-ble-tauri',
  'bridge-connector-tauri',
  // The bridge transport needs a connector; this host has none (the companion bridge is native-only).
  'transport-ble-bridge',
  'storage-files-tauri',
  // The system's save dialog; the headless app has none.
  'files-save-tauri',
  // intervals.icu needs HTTP, the browser sign-in and the secret store: native-only providers.
  'planner-intervals-icu',
  // Strava needs the same (ADR 0116).
  'planner-strava',
  // Media, downloads and archives in Rust (crates/ridrs-media); headless has the Node providers.
  'storage-media-tauri',
  'data-fetch-tauri',
  'data-archive-tauri',
  // Programs of the device through the app's Rust commands (ADR 0106); headless has the Node provider.
  'process-run-tauri',
  // In-between frames by the app's own program on a Mac (ADR 0110); headless computes none.
  'video-interpolate-tauri',
  // The route video's native layer on the Mac (ADR 0144); the headless app shows no video.
  'world-video-view-tauri',
  // The road window beside the video (ADR 0162); the headless app has no window.
  'world-road-window-tauri',
  // Godot's scenes under the web view (ADR 0166): the headless app has no window.
  'world-godot-tauri',
  // The system's open dialog for own video packages; the headless app has none.
  'data-pick-tauri',
  // Files dragged onto the window (ADR 0093); the headless app has no window.
  'data-drop-tauri',
  // The rider's screenshot of a ride, a snapshot of the WebView (ADR 0102); the headless app has none.
  'screenshot-tauri',
  // Pictures made smaller on a canvas of the WebView (ADR 0094); the headless app has none.
  'data-picture-webview',
  'net-http-tauri',
  'auth-sign-in-tauri',
  'storage-secrets-tauri',
];

const CAPABILITIES: readonly CapabilityContract[] = [
  bleCentralCapability,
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
  // The native video layer (ADR 0144, 0158): no provider here, the worlds draw in their canvas.
  videoViewState,
  // The road window (ADR 0162): no provider here, G changes nothing.
  roadWindowState,
  godotViewState,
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
];

/** Every service the host knows (ADR 0068): provided and called beside the bus. */
const SERVICES: readonly ServiceDefinition[] = [
  // The road window (ADR 0162): no provider here, a call rejects.
  roadWindowOpenService,
  roadWindowTimetableService,
  roadWindowCloseService,
  godotViewStartService,
  godotViewTimetableService,
  godotViewStopService,
  // The native video layer (ADR 0144, 0158): no provider here, a call rejects.
  videoViewCloseService,
  videoViewFlushService,
  videoViewOpenService,
  videoViewSamplesService,
  videoViewTimetableService,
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

/** Events the host resolves by id: what a replay republishes and validates. */
const EVENTS: readonly EventDefinition[] = [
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
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutNextStepRequestedEvent,
  workoutStepChangedEvent,
];

function versionOf(packageJson: URL): string {
  return (JSON.parse(readFileSync(packageJson, 'utf8')) as { version: string }).version;
}

function resolvePluginDir(requestedDir: string): string {
  const baseDir = process.env.INIT_CWD ?? process.cwd();
  const resolvedFromBase = resolve(baseDir, requestedDir);
  return existsSync(resolvedFromBase) ? resolvedFromBase : resolve(process.cwd(), requestedDir);
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2).filter((arg) => arg !== '--');
  if (rawArgs[0] === 'recording') {
    const code = await runRecordingCommand(rawArgs.slice(1), {
      capabilities: CAPABILITIES,
      events: EVENTS,
      states: STATES,
      services: SERVICES,
      resolvePluginDir,
      resolveFile: (file) => resolve(process.env.INIT_CWD ?? process.cwd(), file),
      out: (line) => process.stdout.write(`${line}\n`),
    });
    process.exit(code);
  }
  const { values } = parseArgs({
    args: rawArgs,
    options: {
      plugins: {
        type: 'string',
        short: 'p',
        multiple: true,
      },
      disable: {
        type: 'string',
        short: 'd',
        multiple: true,
      },
    },
    strict: true,
  });

  const requestedDirs = values.plugins && values.plugins.length > 0 ? values.plugins : ['plugins'];
  const pluginsDirs = requestedDirs.map(resolvePluginDir);
  const disabledPlugins = [...PLUGINS_FOR_OTHER_RUNTIMES, ...(values.disable ?? [])];

  const stream = process.stdout.isTTY ? pretty({ sync: true }) : pino.destination({ sync: true });
  const logger = pino({ name: 'ridrs-headless' }, stream);

  const hostOptions: PluginHostOptions = {
    sources: pluginsDirs.map(createFileSystemPluginSource),
    disabledPlugins,
    logger,
    capabilities: CAPABILITIES,
    events: EVENTS,
    states: STATES,
    services: SERVICES,
    platform: {
      ridrsVersion: versionOf(new URL('../../../package.json', import.meta.url)),
      runtime: 'node',
      os: process.platform,
      appVersion: versionOf(new URL('../package.json', import.meta.url)),
    },
  };
  let host = new PluginHost(hostOptions);

  /**
   * Headless continues an interrupted ride on its own (ADR 0057): the ride goes on paused, in a
   * continuing host that replaces the first one, until `activity.resume-requested` arrives.
   */
  host.watchState('ridrs-headless', recordingRecoverableState.id, ({ entries }) => {
    const ride = [...entries.values()][0] as RecoverableRide | undefined;
    const storage = host.getProvider(storageAppFilesCapability);
    if (!ride || !storage) {
      return;
    }
    void (async () => {
      const text = new TextDecoder().decode(await storage.read(ride.file));
      await host.dispose();
      host = await continueRecording(text, { ...hostOptions, file: ride.file });
      logger.info(
        { file: ride.file, sessionId: ride.sessionId },
        'interrupted ride continued, paused',
      );
    })().catch((error: unknown) => {
      logger.error({ err: error, file: ride.file }, 'the interrupted ride could not be continued');
    });
  });

  const keepAlive = setInterval(() => {}, 60_000);

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    clearInterval(keepAlive);
    await host.dispose();
    logger.info('host stopped');
    logger.flush();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  await host.start();

  const startedPlugins = host
    .getKnownPlugins()
    .map((m) => m.id)
    .filter((id) => host.getPluginState(id) === 'started');

  logger.info({ startedPlugins }, `host started (${startedPlugins.join(', ')})`);
}

main().catch((error: unknown) => {
  const logger = pino({ name: 'ridrs-headless' }, pino.destination({ sync: true }));
  const message = error instanceof Error ? error.message : String(error);
  logger.error({ err: error }, `Fatal error starting headless host: ${message}`);
  logger.flush();
  process.exit(1);
});
