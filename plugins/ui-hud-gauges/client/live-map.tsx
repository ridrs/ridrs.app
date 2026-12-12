// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideWorld, WorldPosition } from '@ridrs/contracts';
import type { TrackPosition } from '@ridrs/ride';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import {
  boundsOf,
  headingAt,
  indexAtDistance,
  type MeasuredPlace,
  measureTrack,
  type OtherMapTrack,
  type PickedMapTarget,
  type Place,
  pickMapTarget,
  thin,
} from './route.ts';

/**
 * OpenFreeMap's dark blue style (ADR 0097), in the colours of the ride cards: free, no key, from
 * OpenStreetMap through OpenMapTiles.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/fiord';
/** What the style asks to be shown with the map. */
export const MAP_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap';
/** How far the map leans back, in degrees from straight down. */
const PITCH = 52;
/** How close the camera follows the rider: a few hundred metres of road ahead. */
const ZOOM = 14.5;
/** Points of the track the map draws at most. */
const MAX_POINTS = 2000;
/** ms between two camera moves: the position comes often, the map glides between them. */
const CAMERA_EVERY = 1000;

const LIME = '#ccff00';

/** Whether this page can draw a WebGL map at all; the headless scenarios cannot. */
export function canDrawMap(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** The rules MapLibre's own stylesheet would give the map; the box does without the whole file. */
const MAP_CSS = `
.rb-live.maplibregl-map { overflow: hidden; }
.rb-live .maplibregl-canvas-container, .rb-live .maplibregl-canvas { position: absolute; inset: 0; }
.rb-live .maplibregl-canvas { outline: none; }
`;

/** A GeoJSON line, as MapLibre takes it. */
interface Line {
  readonly type: 'Feature';
  readonly properties: Record<string, never>;
  readonly geometry: { readonly type: 'LineString'; readonly coordinates: number[][] };
}

/** A GeoJSON point, as MapLibre takes it. */
interface Spot {
  readonly type: 'Feature';
  readonly properties: Record<string, never>;
  readonly geometry: { readonly type: 'Point'; readonly coordinates: number[] };
}

const line = (places: readonly Place[]): Line => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: places.map((p) => [p.longitude, p.latitude]) },
});

const spot = (place: Place): Spot => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Point', coordinates: [place.longitude, place.latitude] },
});

/**
 * Shows the rider and the part ridden on `target`, and moves its camera at most once per
 * `CAMERA_EVERY` (`now` moves it at once, without a glide): centred low on the rider, turned to the
 * direction of travel. `lastCamera` keeps the time of the last move.
 */
function follow(
  target: MapLibreMap,
  places: readonly MeasuredPlace[],
  at: WorldPosition | undefined,
  height: number,
  cover: number,
  lastCamera: { current: number },
  now = false,
): void {
  // Before the first position the rider is at the start: the map faces the way the route begins.
  const start = places[0];
  const known = at ?? (start ? { distance: 0, latitude: start.latitude, longitude: start.longitude } : undefined);
  if (!known) return;
  const here = indexAtDistance(places, known.distance);
  const ridden = at ? [...places.slice(0, here + 1), at] : places.slice(0, here + 1);
  (target.getSource('ridden') as GeoJSONSource | undefined)?.setData(line(ridden));
  if (at) (target.getSource('rider') as GeoJSONSource | undefined)?.setData(spot(at));
  const time = performance.now();
  if (!now && time - lastCamera.current < CAMERA_EVERY) return;
  lastCamera.current = time;
  target.easeTo({
    center: [known.longitude, known.latitude],
    bearing: headingAt(places, here),
    pitch: PITCH,
    zoom: ZOOM,
    // The rider sits low in the part of the view the profile leaves free, with the road ahead above.
    offset: [0, (height - cover) * 0.72 - height / 2],
    duration: now ? 0 : CAMERA_EVERY,
    easing: (t) => t,
  });
}

/**
 * The route on a real map (ADR 0097): OpenFreeMap's tiles under the track, the part ridden and the
 * rider, leaning back, always turned to the direction of travel: at the start before the first
 * position, then following the rider. `cover` px at the map's foot lie under the elevation
 * profile; the rider stays above them. `onFail` hands over to the track alone
 * when the map cannot be drawn: no style (offline), or the library does not load.
 */
export function LiveMap({
  track,
  position,
  height,
  cover = 0,
  onFail,
}: {
  readonly track: TrackPosition[];
  readonly position?: WorldPosition;
  readonly height: number;
  readonly cover?: number;
  readonly onFail: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap>(undefined);
  const ready = useRef(false);
  const shown = useRef<MeasuredPlace[]>([]);
  const lastCamera = useRef(0);
  const latest = useRef(position);
  latest.current = position;
  const fail = useRef(onFail);
  fail.current = onFail;

  // One map per track: it loads its style and the layers once.
  useEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    let cancelled = false;
    shown.current = thin(measureTrack(track), MAX_POINTS);
    // MapLibre finds its worker beside its own file only on an http page; the native app is not
    // one. The bundler builds the worker and names its URL (ADR 0097).
    Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url')])
      .then(([{ Map, setWorkerUrl }, { default: workerUrl }]) => {
        if (cancelled) return;
        setWorkerUrl(workerUrl);
        const created = new Map({
          container: element,
          style: STYLE,
          attributionControl: false,
          interactive: false,
          pitch: PITCH,
          center: [shown.current[0]?.longitude ?? 0, shown.current[0]?.latitude ?? 0],
          zoom: ZOOM,
        });
        map.current = created;
        let styled = false;
        created.on('error', () => {
          // A missing tile is no reason to give up the map; a missing style is.
          if (!styled && !cancelled) fail.current();
        });
        created.on('load', () => {
          styled = true;
          created.addSource('track', { type: 'geojson', data: line(shown.current) });
          created.addSource('ridden', { type: 'geojson', data: line([]) });
          created.addSource('rider', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          created.addLayer({
            id: 'track-casing',
            type: 'line',
            source: 'track',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#0d1626', 'line-width': 9, 'line-opacity': 0.85 },
          });
          created.addLayer({
            id: 'track',
            type: 'line',
            source: 'track',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            // Wider than any road and edged dark, so the route stands out from the roads beside it.
            paint: { 'line-color': '#f2f5fa', 'line-width': 5 },
          });
          created.addLayer({
            id: 'ridden',
            type: 'line',
            source: 'ridden',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': LIME, 'line-width': 5.5 },
          });
          created.addLayer({
            id: 'rider-halo',
            type: 'circle',
            source: 'rider',
            paint: { 'circle-radius': 12, 'circle-color': LIME, 'circle-opacity': 0.25 },
          });
          created.addLayer({
            id: 'rider',
            type: 'circle',
            source: 'rider',
            paint: {
              'circle-radius': 6,
              'circle-color': LIME,
              'circle-stroke-color': '#0d1626',
              'circle-stroke-width': 2,
            },
          });
          ready.current = true;
          follow(created, shown.current, latest.current, height, cover, lastCamera, true);
        });
      })
      .catch(() => {
        if (!cancelled) fail.current();
      });
    return () => {
      cancelled = true;
      ready.current = false;
      map.current?.remove();
      map.current = undefined;
    };
  }, [track, height, cover]);

  useEffect(() => {
    if (map.current && ready.current) follow(map.current, shown.current, position, height, cover, lastCamera);
  }, [position, height, cover]);

  return (
    <>
      <style>{MAP_CSS}</style>
      <div ref={container} className="rb-live" style={{ position: 'absolute', inset: 0 }} />
    </>
  );
}

const OTHER_GLOW = 'rgb(56, 189, 248)';
const DARK_CASING = 'rgb(13, 22, 38)';
const TRACK_LIGHT = 'rgb(242, 245, 250)';

const linesCollection = (tracks: readonly { readonly places: readonly Place[] }[]) => ({
  type: 'FeatureCollection' as const,
  features: tracks
    .filter((t) => t.places.length >= 2)
    .map((t) => line(t.places)),
});

function updateBigProgress(
  target: MapLibreMap,
  places: readonly MeasuredPlace[],
  at: WorldPosition | undefined,
): void {
  if (places.length === 0 || !at) {
    (target.getSource('ridden') as GeoJSONSource | undefined)?.setData(line([]));
    (target.getSource('rider') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: [],
    });
    return;
  }
  const here = indexAtDistance(places, at.distance);
  (target.getSource('ridden') as GeoJSONSource | undefined)?.setData(line([...places.slice(0, here + 1), at]));
  (target.getSource('rider') as GeoJSONSource | undefined)?.setData(spot(at));
}

/**
 * The maximized north-up overview map (ADR 0179): interactive pan and zoom with OpenFreeMap tiles,
 * showing the ride's route, the part ridden and the rider on top of all other downloaded video
 * routes on the device, and picking a clicked or hovered track to teleport or switch onto.
 */
export function BigLiveMap({
  track,
  measured,
  others,
  position,
  onPick,
  onHover,
  onFail,
}: {
  readonly track?: TrackPosition[];
  readonly measured?: readonly MeasuredPlace[];
  readonly others: readonly OtherMapTrack<RideWorld>[];
  readonly position?: WorldPosition;
  readonly onPick: (picked: PickedMapTarget<RideWorld>) => void;
  readonly onHover?: (picked: PickedMapTarget<RideWorld> | undefined) => void;
  readonly onFail: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap>(undefined);
  const ready = useRef(false);
  const shown = useRef<MeasuredPlace[]>([]);
  const fittedKey = useRef('');
  const trackRef = useRef(track);
  trackRef.current = track;
  const measuredRef = useRef(measured);
  measuredRef.current = measured;
  const othersRef = useRef(others);
  othersRef.current = others;
  const latestPos = useRef(position);
  latestPos.current = position;
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;
  const fail = useRef(onFail);
  fail.current = onFail;

  useEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    let cancelled = false;
    shown.current = trackRef.current ? thin(measureTrack(trackRef.current), MAX_POINTS) : [];
    Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url')])
      .then(([{ Map, setWorkerUrl }, { default: workerUrl }]) => {
        if (cancelled) return;
        setWorkerUrl(workerUrl);
        const start = shown.current[0] ?? othersRef.current[0]?.places[0];
        const created = new Map({
          container: element,
          style: STYLE,
          attributionControl: false,
          interactive: true,
          pitch: 0,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          center: [start?.longitude ?? 0, start?.latitude ?? 0],
          zoom: 12,
        });
        map.current = created;
        let styled = false;
        created.on('error', () => {
          if (!styled && !cancelled) fail.current();
        });
        const pickAt = (x: number, y: number) =>
          pickMapTarget(
            { x, y },
            (place) => {
              const projected = created.project([place.longitude, place.latitude]);
              return { x: projected.x, y: projected.y };
            },
            measuredRef.current,
            othersRef.current,
          );
        created.on('mousemove', (event) => {
          const hit = pickAt(event.point.x, event.point.y);
          created.getCanvas().style.cursor = hit ? 'pointer' : '';
          hoverRef.current?.(hit);
        });
        created.getCanvas().addEventListener('mouseleave', () => {
          hoverRef.current?.(undefined);
        });
        created.on('click', (event) => {
          const hit = pickAt(event.point.x, event.point.y);
          if (hit) pickRef.current(hit);
        });
        created.on('load', () => {
          styled = true;
          created.addSource('others', { type: 'geojson', data: linesCollection(othersRef.current) });
          created.addSource('track', { type: 'geojson', data: line(shown.current) });
          created.addSource('ridden', { type: 'geojson', data: line([]) });
          created.addSource('rider', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          created.addLayer({
            id: 'others-glow',
            type: 'line',
            source: 'others',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': OTHER_GLOW, 'line-width': 11, 'line-opacity': 0.32 },
          });
          created.addLayer({
            id: 'others-casing',
            type: 'line',
            source: 'others',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': DARK_CASING, 'line-width': 6.5, 'line-opacity': 0.8 },
          });
          created.addLayer({
            id: 'others',
            type: 'line',
            source: 'others',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': OTHER_GLOW, 'line-width': 3.5, 'line-opacity': 0.92 },
          });
          created.addLayer({
            id: 'track-casing',
            type: 'line',
            source: 'track',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': DARK_CASING, 'line-width': 8.5, 'line-opacity': 0.88 },
          });
          created.addLayer({
            id: 'track',
            type: 'line',
            source: 'track',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': TRACK_LIGHT, 'line-width': 4.5 },
          });
          created.addLayer({
            id: 'ridden',
            type: 'line',
            source: 'ridden',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': LIME, 'line-width': 5 },
          });
          created.addLayer({
            id: 'rider-halo',
            type: 'circle',
            source: 'rider',
            paint: { 'circle-radius': 12, 'circle-color': LIME, 'circle-opacity': 0.25 },
          });
          created.addLayer({
            id: 'rider',
            type: 'circle',
            source: 'rider',
            paint: {
              'circle-radius': 6,
              'circle-color': LIME,
              'circle-stroke-color': DARK_CASING,
              'circle-stroke-width': 2,
            },
          });
          ready.current = true;
          const basis = shown.current.length > 0 ? shown.current : othersRef.current.flatMap((o) => o.places);
          const bounds = boundsOf(basis);
          if (bounds) {
            fittedKey.current = shown.current.length > 0 ? `track:${shown.current.length}:${shown.current[0]?.latitude}` : 'others';
            created.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 0 });
          }
          updateBigProgress(created, shown.current, latestPos.current);
        });
      })
      .catch(() => {
        if (!cancelled) fail.current();
      });
    return () => {
      cancelled = true;
      ready.current = false;
      fittedKey.current = '';
      map.current?.remove();
      map.current = undefined;
    };
  }, []);

  useEffect(() => {
    shown.current = track ? thin(measureTrack(track), MAX_POINTS) : [];
    const current = map.current;
    if (!current || !ready.current) return;
    (current.getSource('track') as GeoJSONSource | undefined)?.setData(line(shown.current));
    updateBigProgress(current, shown.current, latestPos.current);
    const key = shown.current.length > 0 ? `track:${shown.current.length}:${shown.current[0]?.latitude}` : '';
    if (key && key !== fittedKey.current) {
      const bounds = boundsOf(shown.current);
      if (bounds) {
        fittedKey.current = key;
        current.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 0 });
      }
    }
  }, [track]);

  useEffect(() => {
    const current = map.current;
    if (!current || !ready.current) return;
    (current.getSource('others') as GeoJSONSource | undefined)?.setData(linesCollection(others));
    if (shown.current.length === 0 && !fittedKey.current && others.length > 0) {
      const bounds = boundsOf(others.flatMap((o) => o.places));
      if (bounds) {
        fittedKey.current = 'others';
        current.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 0 });
      }
    }
  }, [others]);

  useEffect(() => {
    if (map.current && ready.current) updateBigProgress(map.current, shown.current, position);
  }, [position]);

  return (
    <>
      <style>{MAP_CSS}</style>
      <div ref={container} className="rb-live" style={{ position: 'absolute', inset: 0 }} />
    </>
  );
}
