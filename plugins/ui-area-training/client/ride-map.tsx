// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideAnalysis } from '@ridrs/contracts';
import {
  canDrawMap,
  iconStyle,
  loadMapLibre,
  MAP_ATTRIBUTION,
  MAP_STYLE,
  type MapInstance,
} from '@ridrs/ui-preview';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';

type Positions = RideAnalysis['positions'];
type Point = Positions[number] & { x: number; y: number };
const ROUTE = new URL('./assets/icons/route.svg', import.meta.url).href;

// North-up Web Mercator in world pixels at zoom zero. The same camera works with
// or without tiles, including while the first map request is still in flight.
function project(positions: Positions, width: number, height: number) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  let previous: number | undefined;
  const points = positions.map((p) => {
    const lat = (Math.min(85.051129, Math.max(-85.051129, p.latitude)) * Math.PI) / 180;
    let x = (p.longitude * 512) / 360;
    if (previous !== undefined) x += 512 * Math.round((previous - x) / 512);
    previous = x;
    const y = (-Math.asinh(Math.tan(lat)) * 256) / Math.PI;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    return { ...p, x, y };
  });
  const cx = (left + right) / 2;
  const fit = (padding: number) =>
    Math.min((width - 54) / (right - left), (height - padding - 30) / (bottom - top), 2 ** 17);
  // Reserve extra room only when the track actually crosses the title or expand button.
  const middle = (top + bottom) / 2;
  const initial = fit(20);
  const overlaps = points.some((point) => {
    const y = height / 2 - 5 + (point.y - middle) * initial;
    const x = width / 2 + (point.x - cx) * initial;
    return y < 58 && (x < 222 || x > width - 58);
  });
  const inset = overlaps ? 58 : 20;
  const scale = fit(inset);
  const cy = middle - (inset - 30) / (2 * scale);
  for (const point of points) {
    point.x = width / 2 + (point.x - cx) * scale;
    point.y = height / 2 + (point.y - cy) * scale;
  }
  const center: [number, number] = [
    (cx * 360) / 512,
    (Math.atan(Math.sinh((-cy * Math.PI) / 256)) * 180) / Math.PI,
  ];
  return { points, center, zoom: Math.log2(scale), path: line(points) };
}

function line(points: Point[]) {
  return points
    .map(
      (p, i) =>
        (points[i - 1]?.segment === p.segment ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1),
    )
    .join('');
}

function nearest(points: Point[], at: number) {
  let lo = 0,
    hi = points.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((points[mid]?.second ?? Infinity) < at) lo = mid + 1;
    else hi = mid;
  }
  const before = points[lo - 1],
    after = points[lo];
  const fix = before && (!after || at - before.second <= after.second - at) ? before : after;
  return fix && Math.abs(fix.second - at) <= 5 ? fix : undefined;
}

function Background({ camera }: { camera: ReturnType<typeof project> }) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapInstance>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = container.current;
    if (!element || !canDrawMap()) return;
    let disposed = false;
    let instance: MapInstance | undefined;
    loadMapLibre()
      .then(({ Map: MapView }) => {
        if (disposed) return;
        instance = new MapView({
          container: element,
          style: MAP_STYLE,
          interactive: false,
          attributionControl: false,
          trackResize: false,
          fadeDuration: 0,
        });
        instance.on('load', () => {
          if (disposed || !instance) return;
          const tokens = getComputedStyle(element);
          for (const layer of instance.getStyle().layers) {
            if (layer.type !== 'symbol' || layer['source-layer'] !== 'place') continue;
            instance.setPaintProperty(
              layer.id,
              'text-color',
              tokens.getPropertyValue('--ridrs-text-muted').trim(),
            );
            instance.setPaintProperty(
              layer.id,
              'text-halo-color',
              tokens.getPropertyValue('--ridrs-surface').trim(),
            );
          }
          setReady(true);
        });
        instance.on('error', () => {
          if (!disposed) setReady(false);
        });
        setMap(instance);
      })
      .catch(() => {
        if (!disposed) setReady(false);
      });
    return () => {
      disposed = true;
      instance?.remove();
    };
  }, []);
  useLayoutEffect(() => {
    if (!map) return;
    map.resize();
    map.jumpTo({ center: camera.center, zoom: camera.zoom });
  }, [map, camera]);
  return (
    <>
      <div
        className="rh-tiles"
        aria-hidden="true"
        ref={container}
        style={{ opacity: ready ? 1 : 0 }}
      />
      {ready && <span className="rh-credit">{MAP_ATTRIBUTION}</span>}
    </>
  );
}

export function RideMap({
  positions,
  selected,
  at,
  title,
  text,
}: {
  positions: Positions;
  selected?: RideAnalysis['intervals'][number];
  at?: number;
  title?: string;
  text: Messages['history'];
}) {
  const [expanded, setExpanded] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const [{ width, height }, resize] = useState({ width: 640, height: 180 });
  useLayoutEffect(() => {
    const element = container.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 60 && element.clientHeight > 90)
        resize({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const camera = useMemo(() => project(positions, width, height), [positions, width, height]);
  const { points, path } = camera;
  const highlight = useMemo(
    () =>
      selected && line(points.filter((p) => p.second >= selected.from && p.second <= selected.to)),
    [points, selected],
  );
  const start = points[0],
    end = points.at(-1);
  const marker = at === undefined ? undefined : nearest(points, at);
  const toggle = expanded ? text.shrink : text.expand;
  return (
    <div className="rh-map" ref={container} data-expanded={expanded}>
      <Background camera={camera} />
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={text.map}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} stroke="var(--ridrs-bg)" strokeWidth="7" />
        <path d={path} stroke="var(--ridrs-accent)" strokeWidth="3.5" />
        {highlight && (
          <path d={highlight} data-route-highlight="" stroke="var(--ridrs-info)" strokeWidth="5" />
        )}
        {start && (
          <g transform={`translate(${start.x} ${start.y})`}>
            <title>{text.start}</title>
            <circle r="8" fill="var(--ridrs-accent)" stroke="var(--ridrs-bg)" strokeWidth="2" />
            <path d="M-2 -4L4 0L-2 4Z" fill="var(--ridrs-bg)" />
          </g>
        )}
        {end && (
          <g transform={`translate(${end.x} ${end.y}) scale(1 ${end.y < 76 ? -1 : 1})`}>
            <title>{text.finish}</title>
            <path
              d="M0 0V-21H15V-11H0"
              fill="var(--ridrs-text)"
              stroke="var(--ridrs-bg)"
              strokeWidth="2.5"
            />
            <path d="M0 -21h5v5H0zM10 -21h5v5h-5zM5 -16h5v5H5z" fill="var(--ridrs-bg)" />
          </g>
        )}
        {marker && (
          <circle
            data-position={marker.second}
            cx={marker.x}
            cy={marker.y}
            r="6"
            fill="var(--ridrs-text)"
            stroke="var(--ridrs-bg)"
            strokeWidth="3"
          />
        )}
      </svg>
      <div className="rh-map-title">
        <i className="pv-glyph" style={iconStyle(ROUTE)} aria-hidden="true" />
        <span>{title ?? text.map}</span>
      </div>
      <button
        type="button"
        className="pv-icon"
        aria-label={toggle}
        title={toggle}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path
            d={
              expanded
                ? 'M14 4v6h6M14 10l7-7M4 14h6v6M10 14l-7 7'
                : 'M14 3h7v7M21 3l-7 7M3 14v7h7M3 21l7-7'
            }
          />
        </svg>
      </button>
    </div>
  );
}
