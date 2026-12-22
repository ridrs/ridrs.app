// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideSummary } from '@ridrs/contracts';
import { clock } from './dashboard-model.ts';

export interface DataScreenshotModel {
  readonly title: string;
  readonly subtitle: string;
  readonly distanceLabel: string;
  readonly durationLabel: string;
  readonly elevationLabel: string;
  readonly powerLabel: string;
  readonly heartRateLabel: string;
  readonly loadLabel: string;
  readonly powerSeries: readonly (number | null)[];
  readonly targetSeries: readonly (number | null)[];
}

/** Minimal valid JPEG (SOI + EOI) in base64 for DOM test runtimes without a 2D canvas. */
const FALLBACK_JPEG_BASE64 = '/9j/2Q==';

function sparklinePoints(
  values: readonly (number | null)[],
  x0: number,
  y0: number,
  width: number,
  height: number,
  topValue: number,
): { readonly x: number; readonly y: number }[] {
  const count = Math.max(values.length, 1);
  const peak = Math.max(topValue, 100);
  const out: { readonly x: number; readonly y: number }[] = [];
  values.forEach((value, index) => {
    if (value === null) return;
    const x = x0 + ((index + 0.5) / count) * width;
    const y = y0 + height - (Math.min(value, peak) / peak) * height;
    out.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  });
  return out;
}

export function buildDataScreenshotModel(options: {
  readonly title: string;
  readonly subtitle: string;
  readonly summary: RideSummary | undefined;
  readonly distanceMeters: number | undefined;
  readonly durationMs: number | undefined;
  readonly locale: string;
}): DataScreenshotModel {
  const whole = new Intl.NumberFormat(options.locale, { maximumFractionDigits: 0 });
  const one = new Intl.NumberFormat(options.locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const { summary } = options;
  const dist = summary?.distance ?? options.distanceMeters;
  const dur = summary && summary.rideTimeMs > 0 ? summary.rideTimeMs : (options.durationMs ?? 0);
  const power = summary?.normalizedPower ?? summary?.averagePower;
  const hrEntries = Object.entries(summary?.heartRateSeconds ?? {});
  const hrSeconds = hrEntries.reduce((acc, [, s]) => acc + s, 0);
  const avgHr =
    hrSeconds > 0
      ? hrEntries.reduce((acc, [bpm, s]) => acc + Number(bpm) * s, 0) / hrSeconds
      : undefined;

  return {
    title: options.title,
    subtitle: options.subtitle,
    distanceLabel: dist === undefined ? '–' : `${one.format(dist / 1000)} km`,
    durationLabel: clock(dur),
    elevationLabel: summary?.ascent === undefined ? '–' : `${whole.format(summary.ascent)} m`,
    powerLabel: power === undefined ? '–' : `${whole.format(power)} W`,
    heartRateLabel: avgHr === undefined ? '–' : `${whole.format(avgHr)} bpm`,
    loadLabel:
      summary?.trainingLoad === undefined ? '–' : `${whole.format(summary.trainingLoad)} TSS`,
    powerSeries: summary?.series.power ?? [],
    targetSeries: summary?.series.targetPower ?? [],
  };
}

/** Crisp 16:9 vector preview of the ride's Data Screenshot for both thumbnails and zoom. */
export function DataScreenshotGraphic({
  model,
  compact = false,
}: {
  readonly model: DataScreenshotModel;
  readonly compact?: boolean;
}) {
  const maxWatt = Math.max(
    150,
    ...model.powerSeries.filter((v): v is number => v !== null),
    ...model.targetSeries.filter((v): v is number => v !== null),
  );
  const powerPts = sparklinePoints(model.powerSeries, 24, 58, 272, 54, maxWatt);
  const targetPts = sparklinePoints(model.targetSeries, 24, 58, 272, 54, maxWatt);
  const toPath = (pts: readonly { readonly x: number; readonly y: number }[]) =>
    pts.length > 1
      ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ')
      : 'M24 98 L95 88 L170 76 L245 70 L296 64';
  const powerPath = toPath(powerPts);
  const areaPath = `${powerPath} L296 112 L24 112 Z`;

  return (
    <svg
      viewBox="0 0 320 180"
      role="img"
      aria-label={model.title}
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <defs>
        <linearGradient id="db-dc-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgb(22 41 74)" />
          <stop offset="60%" stopColor="rgb(11 19 35)" />
          <stop offset="100%" stopColor="rgb(7 11 20)" />
        </linearGradient>
        <linearGradient id="db-dc-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgb(204 255 0)" stopOpacity={0.32} />
          <stop offset="100%" stopColor="rgb(204 255 0)" stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill="url(#db-dc-bg)" />
      <text
        x="20"
        y="24"
        fill="rgb(0 240 255)"
        fontSize="8"
        fontFamily="monospace"
        fontWeight="700"
        letterSpacing="1.4"
      >
        RIDRS · VIRTUAL RIDE
      </text>
      <text
        x="20"
        y="40"
        fill="rgb(241 245 249)"
        fontSize={compact ? '12' : '13'}
        fontWeight="700"
        fontStyle="italic"
      >
        {model.title.slice(0, 32)}
      </text>
      <rect x="258" y="14" width="44" height="18" rx="4" fill="rgb(204 255 0)" />
      <text
        x="280"
        y="26"
        textAnchor="middle"
        fill="rgb(7 10 0)"
        fontSize="9"
        fontWeight="800"
        fontStyle="italic"
      >
        RIDRS
      </text>

      <rect
        x="18"
        y="50"
        width="284"
        height="68"
        rx="7"
        fill="rgb(0 0 0 / 0.28)"
        stroke="rgb(255 255 255 / 0.1)"
      />
      <path d={areaPath} fill="url(#db-dc-fill)" />
      {targetPts.length > 1 ? (
        <path
          d={toPath(targetPts)}
          fill="none"
          stroke="rgb(169 189 219)"
          strokeWidth="1.3"
          strokeDasharray="4 3"
        />
      ) : null}
      <path
        d={powerPath}
        fill="none"
        stroke="rgb(204 255 0)"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      <rect
        x="18"
        y="126"
        width="284"
        height="40"
        rx="7"
        fill="rgb(0 0 0 / 0.34)"
        stroke="rgb(255 255 255 / 0.1)"
      />
      {(
        [
          ['DIST', model.distanceLabel, 28],
          ['TIME', model.durationLabel, 100],
          ['POWER', model.powerLabel, 168],
          ['LOAD', model.loadLabel, 238],
        ] as const
      ).map(([k, v, x]) => (
        <g key={k}>
          <text
            x={x}
            y="140"
            fill="rgb(0 240 255)"
            fontSize="7"
            fontFamily="monospace"
            fontWeight="600"
          >
            {k}
          </text>
          <text
            x={x}
            y="156"
            fill={k === 'LOAD' ? 'rgb(204 255 0)' : 'rgb(241 245 249)'}
            fontSize="10.5"
            fontWeight="700"
          >
            {v}
          </text>
        </g>
      ))}
    </svg>
  );
}

/**
 * Renders the 1920 × 1080 (16:9) Data Screenshot on a 2D canvas and returns base64 JPEG bytes
 * (without the `data:` prefix). Falls back cleanly in headless DOM tests that have no 2D canvas.
 */
export function renderDataScreenshotJpeg(model: DataScreenshotModel): string {
  if (typeof document === 'undefined') return FALLBACK_JPEG_BASE64;
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  let c: CanvasRenderingContext2D | null = null;
  try {
    c = canvas.getContext('2d');
  } catch {
    c = null;
  }
  if (!c) return FALLBACK_JPEG_BASE64;

  const bg = c.createLinearGradient(0, 0, 1920, 1080);
  bg.addColorStop(0, 'rgb(21, 40, 71)');
  bg.addColorStop(0.6, 'rgb(11, 19, 35)');
  bg.addColorStop(1, 'rgb(7, 11, 20)');
  c.fillStyle = bg;
  c.fillRect(0, 0, 1920, 1080);

  // Header
  c.fillStyle = 'rgb(0, 240, 255)';
  c.font = '700 28px monospace';
  c.fillText('RIDRS · VIRTUAL RIDE', 110, 120);

  c.fillStyle = 'rgb(241, 245, 249)';
  c.font = 'italic 800 68px sans-serif';
  c.fillText(model.title.slice(0, 44), 110, 200);

  c.fillStyle = 'rgb(154, 169, 192)';
  c.font = '500 30px sans-serif';
  c.fillText(model.subtitle, 110, 250);

  // RIDRS volt pill
  c.fillStyle = 'rgb(204, 255, 0)';
  c.fillRect(1610, 90, 200, 74);
  c.fillStyle = 'rgb(7, 10, 0)';
  c.font = 'italic 800 40px sans-serif';
  c.fillText('RIDRS', 1648, 141);

  // Chart panel
  c.fillStyle = 'rgba(0, 0, 0, 0.32)';
  c.fillRect(110, 300, 1700, 410);
  c.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  c.lineWidth = 2;
  c.strokeRect(110, 300, 1700, 410);

  const maxWatt = Math.max(
    150,
    ...model.powerSeries.filter((v): v is number => v !== null),
    ...model.targetSeries.filter((v): v is number => v !== null),
  );
  const pts = sparklinePoints(model.powerSeries, 150, 340, 1620, 330, maxWatt);
  if (pts.length > 1) {
    c.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) c.moveTo(p.x, p.y);
      else c.lineTo(p.x, p.y);
    });
    c.strokeStyle = 'rgb(204, 255, 0)';
    c.lineWidth = 6;
    c.stroke();
  }

  // Stats strip
  c.fillStyle = 'rgba(0, 0, 0, 0.38)';
  c.fillRect(110, 760, 1700, 220);
  c.strokeRect(110, 760, 1700, 220);

  const stats: readonly [string, string, boolean][] = [
    ['DISTANCE', model.distanceLabel, false],
    ['MOVING TIME', model.durationLabel, false],
    ['ELEVATION', model.elevationLabel, false],
    ['NORM. POWER', model.powerLabel, false],
    ['AVG HEART RATE', model.heartRateLabel, false],
    ['TRAINING LOAD', model.loadLabel, true],
  ];
  stats.forEach(([label, value, highlight], idx) => {
    const x = 150 + idx * 275;
    c.fillStyle = 'rgb(0, 240, 255)';
    c.font = '700 22px monospace';
    c.fillText(label, x, 825);
    c.fillStyle = highlight ? 'rgb(204, 255, 0)' : 'rgb(241, 245, 249)';
    c.font = '700 46px sans-serif';
    c.fillText(value, x, 905);
  });

  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const comma = dataUrl.indexOf(',');
  return dataUrl.startsWith('data:image/') && comma > 0
    ? dataUrl.slice(comma + 1)
    : FALLBACK_JPEG_BASE64;
}
