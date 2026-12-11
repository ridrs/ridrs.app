// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityAthleteEvent,
  activityEquipmentEvent,
  activityFinishRequestedEvent,
  activityStateChangedEvent,
  appLinkState,
  athleteProfileState,
  DEFAULT_PROVIDER,
  dataSourceState,
  dataUploadTargetsState,
  exportFitState,
  type RecordingRide,
  type RideSummary,
  type RideWorkout,
  type RideWorld,
  recordingDeleteService,
  recordingRenameService,
  recordingRideState,
  rideDataScreenshotService,
  rideFtpTestState,
  rideScreenshotDeleteService,
  rideScreenshotReadService,
  rideScreenshotsService,
  rideSummaryState,
  routeOfferState,
  type TrainingAccount,
  type TrainingUpload,
  trainingAccountState,
  trainingConnectService,
  trainingUploadService,
  trainingUploadState,
  UPLOAD_TARGETS_KEY,
  uploadKey,
} from '@ridrs/contracts';
import { Button, DialogFooter, KIT_CSS } from '@ridrs/ui-preview';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { buildDataScreenshotModel, DataScreenshotGraphic, renderDataScreenshotJpeg } from './data-screenshot.tsx';
import { messages } from './i18n/index.ts';
import { NewFtpView } from './new-ftp.tsx';
import { RideMenu } from './ride-menu.tsx';

/** The screens this plugin moves between. */
const MAIN = 'main';
const ACTIVITY = 'activity';
const DEFAULT_RIDE_NAME = 'Ride';
const FLAG = new URL('./assets/icons/flag.svg', import.meta.url).href;

/**
 * The compact debriefing dialog: Workout-Editor inline title input in the header, horizontal
 * media strip (generated Data Screenshot + in-ride screenshots with per-image upload toggles),
 * 50:50 Upload Destinations & Peak Efforts row, and the Drivetrain-Editor DialogFooter.
 * Uses only design tokens (`--ridrs-*`) and `rgb(...)`, with zero raw px font-size/radius literals.
 */
const CSS = `
.as-dialog-panel:has(> .as-dialog-body > [data-screen="debriefing"] > .db-compact) {
  width: min(920px, 100%); height: auto; max-height: min(820px, 100%); }
.as-dialog-body:has(> [data-screen="debriefing"] > .db-compact) { grid-template-rows: minmax(0, 1fr); }

.db-compact { --pv-inset-x: 32px; box-sizing: border-box; position: relative; display: flex; flex-direction: column;
  width: 100%; max-width: 920px; min-height: 0; margin: 0 auto; overflow: hidden;
  background: radial-gradient(60% 45% at 90% 100%, rgb(204 255 0 / .045), transparent), rgb(10 16 28);
  color: var(--ridrs-text); font: 500 var(--ridrs-size-body)/1.35 var(--ridrs-font-text); }
.db-compact *, .db-compact *::before, .db-compact *::after { box-sizing: border-box; }
.db-compact::before { content: ""; position: absolute; top: 20px; left: 0; width: 3px; height: 74px;
  border-radius: 0; background: var(--ridrs-accent); box-shadow: 0 0 14px rgb(204 255 0 / .55); }

.db-main { display: flex; flex-direction: column; gap: 14px; padding: 22px 26px 16px 32px; overflow-y: auto; }

.db-head { position: relative; display: flex; flex-direction: column; gap: 4px; padding-bottom: 12px; }
.db-head::after { content: ""; position: absolute; left: 0; bottom: 0; width: 52px; height: 3px;
  background: var(--ridrs-accent); }
.db-crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--ridrs-text-muted);
  font: italic 600 var(--ridrs-size-small) var(--ridrs-font-display); text-transform: uppercase; letter-spacing: .04em; }
.db-crumb { display: inline-flex; align-items: center; gap: 6px; color: var(--ridrs-info); }
.db-crumb-meta::before { content: "/"; margin-right: 8px; color: var(--ridrs-text-muted); }
.db-flag { flex: none; width: 16px; height: 16px; background: var(--ridrs-accent);
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }

/* Workout-Editor style inline title field (.we-workout-input). */
.db-compact input.db-title-field { width: 100%; min-width: 0; min-height: 40px; margin-left: -10px; padding: 2px 10px;
  border: 0; border-radius: var(--ridrs-radius-sm); background: transparent; box-shadow: none;
  font: italic 600 var(--ridrs-size-value) var(--ridrs-font-display); letter-spacing: .01em; color: var(--ridrs-text); }
.db-compact input.db-title-field:hover,
.db-compact input.db-title-field:focus { background: var(--ridrs-surface); }
.db-compact input.db-title-field[aria-invalid="true"] { box-shadow: inset 0 -2px 0 var(--ridrs-danger); }

.db-panel { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 12px 14px;
  border: 1px solid rgb(148 170 205 / .18); border-radius: var(--ridrs-radius);
  background: linear-gradient(160deg, rgb(17 29 51), rgb(11 20 36)); }
.db-panel-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.db-kicker { margin: 0; color: var(--ridrs-info); font: 600 var(--ridrs-size-label) var(--ridrs-font-mono);
  letter-spacing: .12em; text-transform: uppercase; }
.db-sub { color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); font-variant-numeric: tabular-nums; }

/* Media strip: Data Screenshot + in-ride screenshots, rendered directly without a surrounding panel box. */
.db-media-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.db-media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.db-media-card { display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid rgb(255 255 255 / .12); border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface); }
.db-media-card[data-included="true"] { border-color: rgb(204 255 0 / .75); }
.db-media-card[data-included="false"] { opacity: .68; }
.db-media-thumb { position: relative; aspect-ratio: 16 / 9; width: 100%; overflow: hidden;
  background: linear-gradient(145deg, rgb(23 41 72), rgb(10 18 32)); }
.db-media-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.db-media-overlay { position: absolute; top: 6px; left: 6px; right: 6px; display: flex; align-items: center;
  justify-content: space-between; gap: 6px; pointer-events: none; }
.db-badge { padding: 2px 6px; border-radius: var(--ridrs-radius-sm); background: rgb(7 11 20 / .78);
  color: var(--ridrs-info); font: 600 var(--ridrs-size-label) var(--ridrs-font-mono); letter-spacing: .08em; }
.db-zoom-trigger { pointer-events: auto; padding: 2px 8px; border: 0; border-radius: var(--ridrs-radius-sm);
  background: rgb(7 11 20 / .78); color: var(--ridrs-text); font: 500 var(--ridrs-size-label) var(--ridrs-font-text);
  cursor: pointer; }
.db-media-check { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;
  min-height: 32px; padding: 4px 10px; border: 0; border-top: 1px solid rgb(255 255 255 / .1);
  background: rgb(11 19 34); color: var(--ridrs-text); font: 500 var(--ridrs-size-small) var(--ridrs-font-text);
  cursor: pointer; }
.db-media-card[data-included="false"] .db-media-check { color: var(--ridrs-text-muted); }
.db-check-box { display: inline-grid; place-items: center; width: 16px; height: 16px;
  border-radius: var(--ridrs-radius-sm); border: 1px solid rgb(255 255 255 / .24);
  background: rgb(255 255 255 / .08); color: transparent; font-size: var(--ridrs-size-label); font-weight: 700; }
.db-media-card[data-included="true"] .db-check-box { border-color: transparent;
  background: var(--ridrs-accent); color: var(--ridrs-accent-text); }

/* Compact 50 : 50 two-column row. */
.db-columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
@media (max-width: 720px) { .db-columns { grid-template-columns: minmax(0, 1fr); } }

.db-dest-list { display: flex; flex-direction: column; }
.db-dest-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 0; }
.db-dest-row + .db-dest-row { border-top: 1px solid var(--ridrs-line); }
.db-dest-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.db-dest-name { font-size: var(--ridrs-size-body); font-weight: 600; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
.db-dest-state { color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.db-dest-state[data-tone="ok"] { color: var(--ridrs-ok); }
.db-dest-state[data-tone="warn"] { color: var(--ridrs-warn); }

/* Switch matching Settings' DataMatrix (.st-switch). */
.db-switch { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: flex-end;
  width: 58px; height: 28px; padding: 0 9px; border: 0; border-radius: var(--ridrs-radius-pill);
  background: rgb(255 255 255 / .1); color: var(--ridrs-text-muted);
  font: 700 var(--ridrs-size-label) var(--ridrs-font-mono); letter-spacing: .06em; cursor: pointer; }
.db-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px;
  border-radius: 50%; background: var(--ridrs-text-muted); transition: left .15s ease; }
.db-switch[aria-checked="true"] { justify-content: flex-start; background: var(--ridrs-ok); color: rgb(5 35 19); }
.db-switch[aria-checked="true"]::after { left: calc(100% - 25px); background: rgb(11 18 32); }
.db-switch:disabled { background: rgb(61 220 132 / .26); color: rgb(241 245 249 / .82); cursor: default; }
.db-switch:disabled::after { background: rgb(241 245 249 / .78); }

/* Peak efforts 4-tile strip. */
.db-peaks-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 0; }
.db-peak-tile { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 8px 10px;
  border: 1px solid rgb(255 255 255 / .1); border-radius: var(--ridrs-radius-sm); background: rgb(0 0 0 / .24); }
.db-peak-tile dt { color: var(--ridrs-text-muted); font: 600 var(--ridrs-size-label) var(--ridrs-font-mono);
  text-transform: uppercase; }
.db-peak-tile dd { margin: 0; font-size: var(--ridrs-size-body); font-weight: 600;
  font-variant-numeric: tabular-nums; white-space: nowrap; }
.db-peak-wkg { color: var(--ridrs-text-muted); font-size: var(--ridrs-size-label); font-variant-numeric: tabular-nums; }
.db-peaks-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding-top: 6px; border-top: 1px solid var(--ridrs-line); color: var(--ridrs-text-muted);
  font-size: var(--ridrs-size-small); font-variant-numeric: tabular-nums; }

/* Footer status & inline confirmation inside DialogFooter (.pv-dialog-foot). */
.db-foot-status { display: inline-flex; align-items: center; gap: 8px; color: var(--ridrs-text-muted);
  font-size: var(--ridrs-size-small); }
.db-note { display: inline-flex; align-items: center; gap: 8px; margin: 0; }
.db-warn { color: var(--ridrs-warn); }
.db-confirm-inline { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px;
  font-size: var(--ridrs-size-body); }
.db-spin { display: inline-block; flex: none; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid currentColor; border-right-color: transparent; animation: db-spin 1s linear infinite; }
@keyframes db-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .db-spin { animation: none; }
  .db-switch::after { transition: none; }
}

/* In-frame zoom overlay for screenshots and the Data Card. */
.db-zoom-layer { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; gap: 12px;
  padding: 20px 26px; background: rgb(7 11 20 / .96); }
.db-zoom-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.db-zoom-frame { flex: 1; min-height: 0; display: grid; place-items: center; overflow: hidden;
  border: 1px solid var(--ridrs-line); border-radius: var(--ridrs-radius); background: var(--ridrs-bg); }
.db-zoom-frame img { max-width: 100%; max-height: 100%; object-fit: contain; }
`;

/** What became of the ride's recording: still being written, written, or lost. */
type Recording =
  | { readonly state: 'pending' }
  | {
      readonly state: 'saved';
      readonly file: string;
      readonly startedAt?: number;
      readonly name?: string;
      readonly distance?: number;
      readonly durationMs: number;
    }
  | { readonly state: 'failed' };

/** A ride of the app state as the debriefing shows it; a deleted ride is none. */
function recordingOf(key: string, ride: RecordingRide): [string, Recording][] {
  if (ride.state === 'failed') {
    return [[key, { state: 'failed' }]];
  }
  return ride.state === 'saved' && ride.file
    ? [
        [
          key,
          {
            state: 'saved',
            file: ride.file,
            durationMs: ride.durationMs ?? 0,
            ...(ride.startedAt !== undefined ? { startedAt: ride.startedAt } : {}),
            ...(ride.name !== undefined ? { name: ride.name } : {}),
            ...(ride.distance !== undefined ? { distance: ride.distance } : {}),
          },
        ],
      ]
    : [];
}

/**
 * The ride's session and everything the host reports about it. A component that mounts later
 * gets every ride of the run and the latest activity state, so values of an earlier ride are
 * filtered by the session.
 */
function useDebriefing(ctx: UiContext) {
  const [sessionId, setSessionId] = useState<string>();
  // The ride is not ended yet: Menu opened the ride menu over it, and it goes on (ADR 0147).
  const [open, setOpen] = useState(false);
  const [startedAt, setStartedAt] = useState<number>();
  const [world, setWorld] = useState<RideWorld>();
  const [workout, setWorkout] = useState<RideWorkout>();
  const [rideFtp, setRideFtp] = useState<{ readonly sessionId: string; readonly ftp: number }>();
  const [rideBike, setRideBike] = useState<{ readonly sessionId: string; readonly name: string }>();
  const finished = useRef<string>(undefined);
  const [recordings, setRecordings] = useState<Readonly<Record<string, Recording>>>({});
  const [fits, setFits] = useState<Readonly<Record<string, string>>>({});
  const [uploads, setUploads] = useState<Readonly<Record<string, TrainingUpload>>>({});
  const [accounts, setAccounts] = useState<ReadonlyMap<string, TrainingAccount>>(new Map());
  const [disabledUploads, setDisabledUploads] = useState<ReadonlySet<string>>(new Set());

  useLayoutEffect(() => {
    const subscriptions = [
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'finished') {
          finished.current = payload.sessionId;
          setSessionId(payload.sessionId);
          setStartedAt(payload.startedAt);
          setWorld(payload.world);
          setWorkout(payload.workout);
          setOpen(false);
        } else if (payload.state === 'running' || payload.state === 'paused') {
          if (finished.current !== undefined && finished.current !== payload.sessionId) {
            // A ride started elsewhere (a second window) leads into the ride.
            ctx.navigate(ACTIVITY);
          } else {
            // The ride this menu was opened for, still going: Finish ride ends it.
            setSessionId(payload.sessionId);
            setStartedAt(payload.startedAt);
            setWorld(payload.world);
            setWorkout(payload.workout);
            setOpen(true);
          }
        } else {
          ctx.navigate(MAIN);
        }
      }),
      ctx.events.subscribe(activityAthleteEvent, ({ payload }) => {
        if (payload.athlete.ftp !== undefined) {
          setRideFtp({ sessionId: payload.sessionId, ftp: payload.athlete.ftp });
        }
      }),
      ctx.events.subscribe(activityEquipmentEvent, ({ payload }) => {
        setRideBike({ sessionId: payload.sessionId, name: payload.bicycle.name });
      }),
      ctx.state.watch(recordingRideState, ({ entries }) =>
        setRecordings(Object.fromEntries([...entries].flatMap(([key, ride]) => recordingOf(key, ride)))),
      ),
      ctx.state.watch(exportFitState, ({ entries }) =>
        setFits(Object.fromEntries([...entries].map(([key, fit]) => [key, fit.file]))),
      ),
      // A link to a ride of this device chooses its session (ADR 0079).
      ctx.state.watch(appLinkState, ({ entries }) => {
        const link = entries.get('activity');
        if (link) setSessionId(link.sessionId);
      }),
      ctx.state.watch(trainingUploadState, ({ entries }) => setUploads(Object.fromEntries(entries))),
      ctx.state.watch(trainingAccountState, ({ entries }) => setAccounts(new Map(entries))),
      ctx.state.watch(dataUploadTargetsState, ({ entries }) =>
        setDisabledUploads(new Set(entries.get(UPLOAD_TARGETS_KEY)?.disabled ?? [])),
      ),
    ];
    return () => {
      for (const unsubscribe of subscriptions) unsubscribe();
    };
  }, [ctx]);

  const recording = (sessionId && recordings[sessionId]) || ({ state: 'pending' } as const);
  return {
    sessionId,
    open,
    startedAt: startedAt ?? (recording.state === 'saved' ? recording.startedAt : undefined),
    world,
    workout,
    rideFtp: sessionId && rideFtp?.sessionId === sessionId ? rideFtp.ftp : undefined,
    bicycleName: sessionId && rideBike?.sessionId === sessionId ? rideBike.name : undefined,
    recording,
    fit: sessionId ? fits[sessionId] : undefined,
    uploads,
    accounts,
    disabledUploads,
  };
}

const DATA_MEDIA_ID = 'data';

/** The rides whose new FTP the rider answered: the screen comes once, also when the debriefing opens again. */
const answeredFtp = new Set<string>();

function DebriefingView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const {
    sessionId,
    open,
    startedAt,
    world,
    workout,
    rideFtp,
    bicycleName,
    recording,
    fit,
    uploads,
    accounts,
    disabledUploads,
  } = useDebriefing(ctx);

  const summaries = useStateEntries(ctx, rideSummaryState);
  const summary: RideSummary | undefined = sessionId ? summaries.get(sessionId) : undefined;
  const offers = useStateEntries(ctx, routeOfferState);
  const profiles = useStateEntries(ctx, athleteProfileState);
  const profileProvider = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  const athleteWeight = profiles.get(profileProvider)?.data?.weight;

  // A new FTP of this ride (ADR 0172): its screen comes first, once, when the ride is ended.
  const ftpTest = useStateEntries(ctx, rideFtpTestState).get(sessionId ?? '');
  const [, setFtpAnswers] = useState(0);
  const answerFtp = () => {
    if (sessionId) answeredFtp.add(sessionId);
    setFtpAnswers((count) => count + 1);
  };

  const activeOffer = useMemo(() => {
    const routeId = world?.route;
    if (!routeId) return undefined;
    return offers.get(routeId) ?? [...offers.values()].find((each) => each.id === routeId);
  }, [offers, world]);

  const routeTitle = activeOffer?.title ?? world?.route;
  const defaultTitle =
    workout?.workout.name ??
    routeTitle ??
    (recording.state === 'saved' && recording.name ? recording.name : DEFAULT_RIDE_NAME);

  const [titleEdits, setTitleEdits] = useState<Readonly<Record<string, string>>>({});
  const editedTitle = sessionId ? titleEdits[sessionId] : undefined;
  const currentTitle = editedTitle ?? defaultTitle;
  const effectiveTitle = currentTitle.trim() || defaultTitle;

  // Per-ride upload switches: initialized from global Settings defaults without mutating Settings.
  const [rideSwitches, setRideSwitches] = useState<Readonly<Record<string, boolean>>>({});
  const isServiceEnabled = (service: string): boolean => {
    const key = `${sessionId ?? ''}:${service}`;
    return rideSwitches[key] ?? !disabledUploads.has(service);
  };
  const toggleService = (service: string) => {
    const key = `${sessionId ?? ''}:${service}`;
    setRideSwitches((prev) => ({ ...prev, [key]: !isServiceEnabled(service) }));
  };

  // Ride screenshots & Data Screenshot inclusion toggles.
  const [screenshots, setScreenshots] = useState<readonly string[]>([]);
  const [previews, setPreviews] = useState<Readonly<Record<string, string>>>({});
  const [excludedMedia, setExcludedMedia] = useState<ReadonlySet<string>>(new Set());
  const [zoomMediaId, setZoomMediaId] = useState<string>();

  const save = useRef<HTMLButtonElement>(null);
  const noButton = useRef<HTMLButtonElement>(null);

  // Ends the ride once, when Finish ride in the ride menu transitions to Ride finished (ADR 0108).
  const [ended, setEnded] = useState(false);
  const going = open && !ended;

  const endRide = () => {
    if (open && !ended) {
      setEnded(true);
      ctx.events.publish(activityFinishRequestedEvent, {});
    }
  };

  // Discover screenshots of this ride once it is ended.
  useEffect(() => {
    if (going || startedAt === undefined) return undefined;
    let cancelled = false;
    ctx
      .call(rideScreenshotsService, { startedAt })
      .then(({ files }) => {
        if (cancelled) return;
        setScreenshots(files);
        for (const file of files) {
          ctx
            .call(rideScreenshotReadService, { file })
            .then(({ data }) => {
              if (!cancelled) {
                setPreviews((prev) => (prev[file] ? prev : { ...prev, [file]: `data:image/jpeg;base64,${data}` }));
              }
            })
            .catch((error: unknown) => ctx.logger.warn('A ride screenshot could not be read', file, error));
        }
      })
      .catch((error: unknown) => {
        ctx.logger.warn('The ride screenshots could not be listed', error);
        if (!cancelled) setScreenshots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, going, startedAt]);

  const isMediaIncluded = (id: string): boolean => !excludedMedia.has(`${sessionId ?? ''}:${id}`);
  const toggleMedia = (id: string) => {
    const key = `${sessionId ?? ''}:${id}`;
    setExcludedMedia((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // How often Save (or Try again) was pressed: each attempt uploads to every un-uploaded enabled target.
  const [attempt, setAttempt] = useState(0);
  const [savingLocalRename, setSavingLocalRename] = useState(false);
  const requested = useRef(new Map<string, number>());
  const preparedAttempt = useRef(0);
  const [preparedState, setPreparedState] = useState<{
    readonly attempt: number;
    readonly expectedFit?: string;
  }>({ attempt: 0 });
  const saving = attempt > 0;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [refused, setRefused] = useState<string>();

  const allAccounts = useMemo(
    () => [...accounts.values()].sort((a, b) => a.service.localeCompare(b.service)),
    [accounts],
  );
  const enabledAccounts = allAccounts.filter((account) => isServiceEnabled(account.service));

  const uploadFor = (service: string): TrainingUpload | undefined =>
    sessionId
      ? (uploads[uploadKey(service, sessionId)] ??
        (uploads[sessionId]?.service === service ? uploads[sessionId] : undefined))
      : undefined;

  const targets = enabledAccounts.filter(
    (account) =>
      account.state === 'connected' || account.state === 'connecting' || uploadFor(account.service) !== undefined,
  );
  const labelOf = (account: TrainingAccount): string => account.label ?? account.service;

  const subtitleParts = useMemo(() => {
    const parts: string[] = [];
    if (startedAt !== undefined) {
      parts.push(
        new Date(startedAt).toLocaleString(language, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
      );
    }
    if (workout && routeTitle) parts.push(routeTitle);
    if (bicycleName) parts.push(bicycleName);
    return parts;
  }, [startedAt, language, workout, routeTitle, bicycleName]);

  const dataCardModel = useMemo(
    () =>
      buildDataScreenshotModel({
        title: effectiveTitle,
        subtitle: subtitleParts.join(' · ') || text.finished,
        summary,
        distanceMeters: recording.state === 'saved' ? recording.distance : undefined,
        durationMs: recording.state === 'saved' ? recording.durationMs : undefined,
        locale: text.locale,
      }),
    [effectiveTitle, subtitleParts, text.finished, text.locale, summary, recording],
  );

  const showNewFtp =
    !going && sessionId !== undefined && ftpTest?.candidate !== undefined && !answeredFtp.has(sessionId);

  // Once the ride is ended, Back leaves the new FTP as it was, closes zoom, cancels the delete
  // question, or focuses Save.
  const back = useRef(() => {});
  back.current = () => {
    if (showNewFtp) {
      answerFtp();
    } else if (zoomMediaId !== undefined) {
      setZoomMediaId(undefined);
    } else if (confirmDelete) {
      setConfirmDelete(false);
    } else {
      save.current?.focus();
    }
  };
  useEffect(() => (going ? undefined : ctx.onBack(() => back.current())), [ctx, going]);

  const needsRename =
    editedTitle !== undefined &&
    effectiveTitle !== (recording.state === 'saved' && recording.name ? recording.name : DEFAULT_RIDE_NAME);

  const persistSelectedImages = async (): Promise<void> => {
    if (startedAt !== undefined && isMediaIncluded(DATA_MEDIA_ID)) {
      await ctx
        .call(rideDataScreenshotService, { startedAt, data: renderDataScreenshotJpeg(dataCardModel) })
        .catch(() => undefined);
    }
    const discarded = screenshots.filter((file) => !isMediaIncluded(file));
    await Promise.all(
      discarded.map((file) => ctx.call(rideScreenshotDeleteService, { file }).catch(() => undefined)),
    );
  };

  // Local-only save when the rider edited the title (waits for the recording to seal, then renames).
  useEffect(() => {
    if (!savingLocalRename || recording.state === 'pending') return;
    let active = true;
    (async () => {
      if (sessionId && recording.state === 'saved') {
        await ctx
          .call(recordingRenameService, { key: sessionId, name: effectiveTitle })
          .catch((error: unknown) => ctx.logger.warn('The ride could not be renamed', error));
      }
      await persistSelectedImages();
      if (active) ctx.navigate(MAIN);
    })();
    return () => {
      active = false;
    };
  });

  // Prepare rename + saved images once per upload attempt once the FIT file is ready.
  useEffect(() => {
    if (attempt <= 0 || !fit || !sessionId || preparedAttempt.current >= attempt) return;
    if (needsRename && recording.state === 'pending') return;
    preparedAttempt.current = attempt;
    void (async () => {
      let expectedFit: string | undefined;
      if (needsRename && recording.state === 'saved') {
        try {
          const { file: renamed } = await ctx.call(recordingRenameService, {
            key: sessionId,
            name: effectiveTitle,
          });
          expectedFit = renamed.replace(/\.ridrs$/, '.fit');
        } catch (error) {
          ctx.logger.warn('The ride could not be renamed', error);
        }
      }
      await persistSelectedImages();
      setPreparedState({
        attempt,
        ...(expectedFit ? { expectedFit } : {}),
      });
    })();
  });

  // Dispatch uploads once preparation (and any FIT rename) has settled for this attempt.
  useEffect(() => {
    if (attempt <= 0 || !fit || !sessionId || preparedState.attempt < attempt) return;
    if (preparedState.expectedFit && fit !== preparedState.expectedFit) return;
    const customName =
      editedTitle !== undefined || workout !== undefined || routeTitle !== undefined
        ? effectiveTitle
        : undefined;
    for (const target of targets) {
      const status = uploadFor(target.service);
      if (status?.state === 'uploaded') continue;
      if (target.state === 'connected' && (requested.current.get(target.service) ?? 0) < attempt) {
        requested.current.set(target.service, attempt);
        ctx
          .call(trainingUploadService, {
            key: target.service,
            sessionId,
            file: fit,
            ...(customName ? { name: customName } : {}),
          })
          .catch((error: unknown) => setRefused(error instanceof Error ? error.message : String(error)));
      }
    }
  });

  const allUploaded =
    saving && targets.length > 0 && targets.every((target) => uploadFor(target.service)?.state === 'uploaded');

  useEffect(() => {
    if (allUploaded) {
      ctx.navigate(MAIN);
    }
  }, [ctx, allUploaded]);

  const decided = recording.state !== 'pending';
  const pendingTargets = saving
    ? targets.filter((target) => {
        const status = uploadFor(target.service);
        if (status?.state === 'uploaded' || status?.state === 'failed') return false;
        return target.state === 'connected' || target.state === 'connecting';
      })
    : [];
  const failedTargets = saving
    ? targets.flatMap((target) => {
        const status = uploadFor(target.service);
        return status?.state === 'failed' && target.state !== 'connecting' ? [{ target, status }] : [];
      })
    : [];
  const uploading = (saving && refused === undefined && pendingTargets.length > 0) || savingLocalRename;
  const tryAgain = !uploading && (failedTargets.length > 0 || refused !== undefined);
  const reconnectTargets = failedTargets.filter(
    ({ target }) => target.state !== 'connected' && target.state !== 'connecting',
  );
  const saveDisabled = uploading || reconnectTargets.length > 0;

  // Focus in Ride finished: No when confirming Delete, else Save once it can be pressed.
  useEffect(() => {
    if (going || showNewFtp) return;
    if (confirmDelete) {
      noButton.current?.focus();
    } else if (!saveDisabled) {
      save.current?.focus();
    }
  }, [going, showNewFtp, saveDisabled, confirmDelete]);

  const onSave = () => {
    endRide();
    if (recording.state === 'failed') {
      ctx.navigate(MAIN);
      return;
    }
    if (targets.length === 0) {
      if (needsRename) {
        setSavingLocalRename(true);
        return;
      }
      void persistSelectedImages();
      ctx.navigate(MAIN);
      return;
    }
    setRefused(undefined);
    setAttempt((count) => count + 1);
  };

  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!deleting || !decided) {
      return;
    }
    if (sessionId && recording.state === 'saved') {
      ctx
        .call(recordingDeleteService, { key: sessionId })
        .catch((error: unknown) => ctx.logger.warn('The ride could not be deleted', error));
    }
    ctx.navigate(MAIN);
  }, [ctx, deleting, decided, sessionId, recording.state]);
  const onDelete = () => {
    endRide();
    setDeleting(true);
  };

  const numbers = useMemo(() => {
    const whole = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 0 });
    const one = new Intl.NumberFormat(text.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return { whole, one };
  }, [text.locale]);

  if (going) {
    return (
      <RideMenu ctx={ctx} sessionId={sessionId} world={world} workout={workout} rideFtp={rideFtp} onFinish={endRide} />
    );
  }

  if (showNewFtp && ftpTest?.candidate) {
    return (
      <NewFtpView
        ctx={ctx}
        candidate={ftpTest.candidate}
        rideFtp={ftpTest.rideFtp}
        provider={profileProvider}
        weight={athleteWeight}
        windowMinutes={Math.round(ftpTest.window.seconds / 60)}
        onDone={answerFtp}
      />
    );
  }

  const mediaItems = [
    { id: DATA_MEDIA_ID, isData: true, title: text.dataScreenshot },
    ...screenshots.map((file, idx) => ({ id: file, isData: false, title: text.screenshotNumber(idx + 1) })),
  ];
  const selectedMediaCount = mediaItems.filter((item) => isMediaIncluded(item.id)).length;

  const peakTiles: readonly { readonly key: string; readonly watts: number | undefined }[] = [
    { key: '5s', watts: summary?.peakPower?.s5 },
    { key: '1m', watts: summary?.peakPower?.m1 },
    { key: '5m', watts: summary?.peakPower?.m5 },
    { key: '20m', watts: summary?.peakPower?.m20 },
  ];

  const errorNode =
    recording.state === 'failed' ? (
      <p className="db-note db-warn">{text.notRecorded}</p>
    ) : !uploading && refused !== undefined ? (
      <p className="db-note db-warn">
        {refused} {text.kept}
      </p>
    ) : !uploading && failedTargets.length > 0 ? (
      <p className="db-note db-warn">
        {failedTargets
          .map(({ target, status }) => (status.reason ? text.failure(labelOf(target), status.reason) : text.uploadFailed))
          .join(' ')}{' '}
        {text.kept}
      </p>
    ) : null;

  const saveLabel =
    uploading && pendingTargets.length > 0
      ? text.uploadingShort
      : tryAgain
        ? text.tryAgain
        : targets.length > 0
          ? text.saveAndUpload
          : text.save;

  const onTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      save.current?.focus();
    }
  };

  const zoomedItem = zoomMediaId ? mediaItems.find((item) => item.id === zoomMediaId) : undefined;

  return (
    <main className="db-compact" data-testid="debriefing">
      <style>{KIT_CSS}</style>
      <style>{CSS}</style>

      <div className="db-main">
        {/* 1. Header with Workout-Editor style inline title input */}
        <header className="db-head">
          <div className="db-crumbs">
            <span className="db-crumb">
              <span className="db-flag" aria-hidden="true" style={{ '--icon': `url("${FLAG}")` } as CSSProperties} />
              <span>{text.finished}</span>
            </span>
            {subtitleParts.length > 0 ? <span className="db-crumb-meta">{subtitleParts.join(' · ')}</span> : null}
          </div>
          <input
            type="text"
            className="db-title-field"
            value={currentTitle}
            placeholder={text.rideTitle}
            aria-label={text.rideTitle}
            aria-invalid={currentTitle.trim() === '' ? 'true' : undefined}
            disabled={uploading}
            onKeyDown={onTitleKeyDown}
            onChange={(event) => {
              if (sessionId) {
                const value = event.target.value;
                setTitleEdits((prev) => ({ ...prev, [sessionId]: value }));
              }
            }}
          />
        </header>

        {/* 2. Media Strip: Data Screenshot + Ride Screenshots */}
        <section className="db-media-section" data-testid="debriefing-media" aria-label={text.mediaSection}>
          <div className="db-panel-head">
            <h2 className="db-kicker">{text.mediaSection}</h2>
            <span className="db-sub">{text.mediaSelected(selectedMediaCount, mediaItems.length)}</span>
          </div>
          <div className="db-media-grid">
            {mediaItems.map((item) => {
              const included = isMediaIncluded(item.id);
              const previewSrc = item.isData ? undefined : previews[item.id];
              return (
                <div key={item.id} className="db-media-card" data-included={included ? 'true' : 'false'}>
                  <div className="db-media-thumb">
                    {item.isData ? (
                      <DataScreenshotGraphic model={dataCardModel} compact />
                    ) : previewSrc ? (
                      <img src={previewSrc} alt={item.title} />
                    ) : null}
                    <div className="db-media-overlay">
                      <span className="db-badge">{item.isData ? text.dataBadge : item.title}</span>
                      <button
                        type="button"
                        className="db-zoom-trigger"
                        onClick={() => setZoomMediaId(item.id)}
                      >
                        {text.zoom}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="checkbox"
                    className="db-media-check"
                    aria-checked={included}
                    aria-label={`${item.title}: ${included ? text.saveImage : text.discardImage}`}
                    data-media-title={item.title}
                    disabled={uploading}
                    onClick={() => toggleMedia(item.id)}
                  >
                    <span>{included ? text.saveImage : text.discardImage}</span>
                    <span className="db-check-box" aria-hidden="true">
                      ✓
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3. Compact Two-Column Row: Upload Destinations + Non-Repeating Peak Efforts */}
        <div className="db-columns">
          <section className="db-panel" aria-label={text.destinationsSection}>
            <div className="db-panel-head">
              <h2 className="db-kicker">{text.destinationsSection}</h2>
              <span className="db-sub">{text.thisRide}</span>
            </div>
            <div className="db-dest-list">
              <div className="db-dest-row">
                <div className="db-dest-info">
                  <span className="db-dest-name">{text.thisDevice}</span>
                  <span className="db-dest-state">{text.alwaysSaved}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  className="db-switch"
                  aria-checked="true"
                  aria-label={text.thisDevice}
                  disabled
                >
                  <span aria-hidden="true">{text.switchOn}</span>
                </button>
              </div>
              {allAccounts.map((account) => {
                const label = labelOf(account);
                const enabled = isServiceEnabled(account.service);
                const upload = uploadFor(account.service);
                const stateLine = !enabled
                  ? text.skippedThisRide
                  : upload?.state === 'uploaded'
                    ? `✓ ${text.uploadedDone}`
                    : upload?.state === 'uploading'
                      ? text.uploading(label)
                      : upload?.state === 'failed' && upload.reason
                        ? text.failure(label, upload.reason)
                        : account.state === 'connected'
                          ? (account.athleteName ?? label)
                          : text.failure(label, 'not-connected');
                const tone =
                  enabled && upload?.state === 'uploaded'
                    ? 'ok'
                    : enabled && upload?.state === 'failed'
                      ? 'warn'
                      : undefined;
                return (
                  <div key={account.service} className="db-dest-row">
                    <div className="db-dest-info">
                      <span className="db-dest-name">{label}</span>
                      <span className="db-dest-state" data-tone={tone}>
                        {stateLine}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      className="db-switch"
                      aria-checked={enabled}
                      aria-label={text.uploadSwitch(label)}
                      disabled={uploading}
                      onClick={() => toggleService(account.service)}
                    >
                      <span aria-hidden="true">{enabled ? text.switchOn : text.switchOff}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="db-panel" aria-label={text.peaksSection}>
            <div className="db-panel-head">
              <h2 className="db-kicker">{text.peaksSection}</h2>
              {summary?.aerobicDecoupling !== undefined ? (
                <span className="db-sub">
                  {text.decoupling(
                    `${summary.aerobicDecoupling >= 0 ? '+' : ''}${numbers.one.format(summary.aerobicDecoupling)}`,
                  )}
                </span>
              ) : null}
            </div>
            <dl className="db-peaks-grid">
              {peakTiles.map(({ key, watts }) => (
                <div key={key} className="db-peak-tile" data-peak={key}>
                  <dt>{key}</dt>
                  <dd data-value="">{watts === undefined ? '–' : `${numbers.whole.format(watts)} W`}</dd>
                  {watts !== undefined && athleteWeight !== undefined && athleteWeight > 0 ? (
                    <span className="db-peak-wkg">{text.wattsPerKg(numbers.one.format(watts / athleteWeight))}</span>
                  ) : null}
                </div>
              ))}
            </dl>
            {summary?.targetCompliance !== undefined ? (
              <div className="db-peaks-foot">
                <span>{text.compliance(numbers.whole.format(summary.targetCompliance))}</span>
              </div>
            ) : null}
          </section>
        </div>
      </div>

      {/* 4. Drivetrain-Editor DialogFooter (.pv-dialog-foot) */}
      {confirmDelete ? (
        <DialogFooter
          start={
            <div className="db-confirm-inline" role="group" aria-label={text.deleteQuestion}>
              <strong>{text.deleteQuestion}</strong>
              <span className="db-warn">{text.deleteWarning}</span>
            </div>
          }
        >
          <Button ref={noButton} onClick={() => setConfirmDelete(false)}>
            {text.no}
          </Button>
          <Button variant="danger" onClick={onDelete}>
            {text.yes}
          </Button>
        </DialogFooter>
      ) : (
        <DialogFooter
          start={
            <Button
              variant="danger"
              className="db-delete-small"
              disabled={uploading || deleting}
              onClick={() => setConfirmDelete(true)}
            >
              {text.delete}
            </Button>
          }
        >
          {errorNode ? (
            <div role="status" data-testid="debriefing-status" className="db-foot-status">
              {errorNode}
            </div>
          ) : null}
          {reconnectTargets.map(({ target, status }) => (
            <Button
              key={target.service}
              disabled={target.state === 'connecting'}
              onClick={() =>
                ctx
                  .call(trainingConnectService, { key: target.service })
                  .catch((error: unknown) => ctx.logger.warn(`${target.service}: connecting was refused`, error))
              }
            >
              {status.reason === 'token-rejected' ? text.reconnect(labelOf(target)) : text.connect(labelOf(target))}
            </Button>
          ))}
          {tryAgain ? <Button onClick={() => ctx.navigate(MAIN)}>{text.withoutUpload}</Button> : null}
          <Button
            ref={save}
            variant="primary"
            className="db-save-hero"
            disabled={saveDisabled}
            onClick={onSave}
          >
            {uploading ? <span className="db-spin" aria-hidden="true" /> : null}
            <span>{saveLabel}</span>
          </Button>
        </DialogFooter>
      )}

      {zoomedItem ? (
        <div className="db-zoom-layer" role="dialog" aria-label={zoomedItem.title}>
          <div className="db-zoom-head">
            <span className="db-kicker">{zoomedItem.title}</span>
            <Button size="sm" onClick={() => setZoomMediaId(undefined)}>
              {text.close}
            </Button>
          </div>
          <div className="db-zoom-frame">
            {zoomedItem.isData ? (
              <DataScreenshotGraphic model={dataCardModel} />
            ) : previews[zoomedItem.id] ? (
              <img src={previews[zoomedItem.id]} alt={zoomedItem.title} />
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}

export const DebriefingScreen: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<DebriefingView ctx={ctx} />);
  return () => root.unmount();
};
