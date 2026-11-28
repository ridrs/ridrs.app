// SPDX-License-Identifier: AGPL-3.0-or-later

// Developer build only (imported behind VITE_DUMMY_DEVICES): dummy BLE devices for manual tests.

import {
  DUMMY_PROFILES,
  DUMMY_RPM_RANGE,
  DUMMY_WATTS_RANGE,
  type DummyDevice,
  DummyDevices,
  type DummyProfile,
  mergeBleCentrals,
} from '@ridrs/ble-simulator';
import type { BleCentral } from '@ridrs/contracts';
import { useEffect, useState } from 'react';

/** Marker a test looks for to prove release bundles leave this module out. */
export const DUMMY_DEVICES_MARKER = 'ridrs-companion-dummy-devices';

/** Merges dummy devices into the forwarded central; the panel adds and removes them. */
export function withDummyDevices(real: BleCentral): { central: BleCentral; dummies: DummyDevices } {
  const dummies = new DummyDevices();
  const central = mergeBleCentrals(real, dummies.central, (id) => dummies.owns(id));
  return { central, dummies };
}

/** One slider with ± buttons; shows "profile" until the developer sets a value. */
function ValueControls({
  device,
  label,
  unit,
  value,
  fallback,
  min,
  max,
  step,
  buttonStep,
  set,
}: {
  readonly device: DummyDevice;
  readonly label: string;
  readonly unit: string;
  readonly value: number | undefined;
  /** Where the slider starts before the developer sets a value: the steady profile's. */
  readonly fallback: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly buttonStep: number;
  readonly set: (value: number) => void;
}) {
  const current = value ?? fallback;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0 8px' }}>
      <button
        type="button"
        aria-label={`${device.name} −${buttonStep} ${unit}`}
        onClick={() => set(current - buttonStep)}
      >
        −{buttonStep}
      </button>
      <input
        type="range"
        aria-label={`${device.name} ${label}`}
        min={min}
        max={max}
        step={step}
        value={current}
        onChange={(e) => set(Number(e.target.value))}
        style={{ flex: 1, minWidth: 0 }}
      />
      <button
        type="button"
        aria-label={`${device.name} +${buttonStep} ${unit}`}
        onClick={() => set(current + buttonStep)}
      >
        +{buttonStep}
      </button>
      <span
        style={{ minWidth: '4.5em', textAlign: 'right', opacity: value === undefined ? 0.7 : 1 }}
      >
        {value === undefined ? 'profile' : `${value} ${unit}`}
      </span>
    </div>
  );
}

function DeviceControls({
  dummies,
  device,
}: {
  readonly dummies: DummyDevices;
  readonly device: DummyDevice;
}) {
  return (
    <>
      <ValueControls
        device={device}
        label="power"
        unit="W"
        value={device.watts}
        fallback={220}
        min={DUMMY_WATTS_RANGE.min}
        max={1000}
        step={5}
        buttonStep={10}
        set={(v) => dummies.setWatts(device.peripheralId, v)}
      />
      <ValueControls
        device={device}
        label="cadence"
        unit="rpm"
        value={device.rpm}
        fallback={92}
        min={DUMMY_RPM_RANGE.min}
        max={150}
        step={1}
        buttonStep={5}
        set={(v) => dummies.setRpm(device.peripheralId, v)}
      />
    </>
  );
}

export function DummyPanel({ dummies }: { readonly dummies: DummyDevices }) {
  const [devices, setDevices] = useState<readonly DummyDevice[]>(() => dummies.list());
  const [profile, setProfile] = useState<DummyProfile>('steady');
  useEffect(() => dummies.onChange(setDevices), [dummies]);
  return (
    <div data-testid={DUMMY_DEVICES_MARKER}>
      <strong>Dummy devices</strong>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
        <select
          aria-label="Dummy profile"
          value={profile}
          onChange={(e) => setProfile(e.target.value as DummyProfile)}
          style={{ flex: '1 1 12em', minWidth: 0 }}
        >
          {Object.entries(DUMMY_PROFILES).map(([id, description]) => (
            <option key={id} value={id}>
              {id}: {description}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => dummies.add(profile)}>
          Add trainer
        </button>
      </div>
      {devices.length === 0 && <div style={{ opacity: 0.7 }}>No dummy devices yet.</div>}
      {devices.map((d) => (
        <div key={d.peripheralId}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ flex: 1 }}>
              {d.name} · {d.profile}
            </span>
            <button type="button" onClick={() => dummies.remove(d.peripheralId)}>
              Remove
            </button>
          </div>
          <DeviceControls dummies={dummies} device={d} />
        </div>
      ))}
    </div>
  );
}
