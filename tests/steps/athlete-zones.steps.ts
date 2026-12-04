// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type AthleteProfile,
  athleteProfileUpdateService,
  DEFAULT_PROVIDER,
} from '@ridrs/contracts';
import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { ATHLETE_DOCUMENT, type AthleteDocument } from '../../plugins/profile-local/athlete.ts';
import type { RidrsWorld } from '../support/world.ts';

/** "55, 75, open" as zones: the last, open one has no bound. */
export function zonesOf(text: string): { upTo?: number }[] {
  return text.split(',').map((part) => {
    const value = part.trim();
    return value === 'open' ? {} : { upTo: Number(value) };
  });
}

function boundsOf(zones: readonly { upTo?: number }[] | undefined): string {
  return (zones ?? []).map((zone) => zone.upTo ?? 'open').join(', ');
}

function localProfile(world: RidrsWorld): AthleteProfile {
  const entry = world.ensureHost().getState('athlete.profile').get(DEFAULT_PROVIDER) as
    | { data?: AthleteProfile }
    | undefined;
  assert.ok(entry?.data, 'The profile on this device is published');
  return entry.data;
}

async function update(world: RidrsWorld, change: Partial<AthleteProfile>) {
  const answer = await world.ensureHost().callService(athleteProfileUpdateService.id, {
    key: DEFAULT_PROVIDER,
    ...change,
  });
  assert.deepEqual(answer, { ok: true });
  await world.settle();
}

When(
  'the rider sets the LTHR of the local athlete profile to {int}',
  async function (this: RidrsWorld, lthr: number) {
    await update(this, { lthr });
  },
);

When(
  'the rider sets the local heart rate zones to {string}',
  async function (this: RidrsWorld, bounds: string) {
    await update(this, { heartRateZones: zonesOf(bounds) });
  },
);

When(
  'the rider sets the local power zones to {string}',
  async function (this: RidrsWorld, bounds: string) {
    await update(this, { powerZones: zonesOf(bounds) });
  },
);

When(
  'the rider writes the default zones to the local athlete profile',
  async function (this: RidrsWorld) {
    const { lthr } = localProfile(this);
    await update(this, {
      powerZones: defaultPowerZones(),
      ...(lthr ? { heartRateZones: defaultHeartRateZones(lthr) } : {}),
    });
  },
);

Then(
  'the local athlete profile has {int} power zones with the upper bounds {string}',
  function (this: RidrsWorld, count: number, bounds: string) {
    const zones = localProfile(this).powerZones;
    assert.equal(zones?.length, count);
    assert.equal(boundsOf(zones), bounds);
  },
);

Then(
  'the local athlete profile has {int} heart rate zones with the upper bounds {string}',
  function (this: RidrsWorld, count: number, bounds: string) {
    const zones = localProfile(this).heartRateZones;
    assert.equal(zones?.length, count);
    assert.equal(boundsOf(zones), bounds);
  },
);

Then('the local athlete profile has no heart rate zones', function (this: RidrsWorld) {
  assert.equal(localProfile(this).heartRateZones, undefined);
});

// ---- The Me page -------------------------------------------------------------------------

const ATHLETE_PATH = `config/user/profile-local/${ATHLETE_DOCUMENT.name}.json`;

async function keepAthlete(world: RidrsWorld, values: Omit<AthleteDocument, 'changedAt'>) {
  const text = `${JSON.stringify({ version: ATHLETE_DOCUMENT.version, value: { ...values, changedAt: 1 } })}\n`;
  await world.settingsFiles.write(ATHLETE_PATH, new TextEncoder().encode(text));
}

Given(
  'the athlete profile on this device holds an FTP of {int} W and an LTHR of {int} bpm',
  async function (this: RidrsWorld, ftp: number, lthr: number) {
    await keepAthlete(this, { ftp, lthr });
  },
);

Given(
  'the athlete profile on this device holds an FTP of {int} W, an LTHR of {int} bpm and a maximum heart rate of {int} bpm',
  async function (this: RidrsWorld, ftp: number, lthr: number, maxHeartRate: number) {
    await keepAthlete(this, { ftp, lthr, maxHeartRate });
  },
);

Given(
  'the athlete profile on this device holds an LTHR of {int} bpm only',
  async function (this: RidrsWorld, lthr: number) {
    await keepAthlete(this, { lthr });
  },
);

/** The screen shown: the innermost one. */
function screen(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  const shown = [...view.root.querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(shown, 'No screen is shown');
  return shown;
}

/** Types into the field of a zone's end in the table and leaves it, as a rider does. */
async function setBound(world: RidrsWorld, kind: RegExp, value: string) {
  // The field in the table, which has the same name as the handle on the bar.
  const field = (await within(screen(world)).findAllByLabelText(kind)).find(
    (element) => element instanceof HTMLInputElement,
  );
  assert.ok(field, 'No field for the bound');
  field.focus();
  fireEvent.change(field, { target: { value } });
  fireEvent.focusOut(field);
  await world.settle();
}

When(
  'I set the bound of power zone {int} to {string}',
  async function (this: RidrsWorld, n: number, value: string) {
    await setBound(
      this,
      new RegExp(`^(Power zone|Leistungszone) ${n} (upper bound|Obergrenze)`),
      value,
    );
  },
);

When(
  'I set the bound of heart rate zone {int} to {string}',
  async function (this: RidrsWorld, n: number, value: string) {
    await setBound(
      this,
      new RegExp(`^(Heart rate zone|Herzfrequenzzone) ${n} (upper bound|Obergrenze)`),
      value,
    );
  },
);

When(
  /^I set the share of (power|heart rate) zone (\d+) to "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, n: string, value: string) {
    const name =
      kind === 'power' ? '(Power zone|Leistungszone)' : '(Heart rate zone|Herzfrequenzzone)';
    const field = await within(screen(this)).findByLabelText(
      new RegExp(`^${name} ${n} (upper bound|Obergrenze) in %`),
    );
    (field as HTMLInputElement).focus();
    fireEvent.change(field, { target: { value } });
    fireEvent.focusOut(field);
    await this.settle();
  },
);

Then(
  /^the share of (power|heart rate) zone (\d+) reads "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, n: string, value: string) {
    const name =
      kind === 'power' ? '(Power zone|Leistungszone)' : '(Heart rate zone|Herzfrequenzzone)';
    await waitFor(() => {
      const field = within(screen(this)).getByLabelText(
        new RegExp(`^${name} ${n} (upper bound|Obergrenze) in %`),
      );
      assert.equal((field as HTMLInputElement).value, value);
    });
  },
);

When(
  'I name power zone {int} {string}',
  async function (this: RidrsWorld, n: number, name: string) {
    const field = await within(screen(this)).findByLabelText(`Power zone ${n} name`);
    fireEvent.change(field, { target: { value: name } });
    await this.settle();
  },
);

/** A zone of the editor's list: its name and its range of watts or bpm. */
async function zoneReads(
  world: RidrsWorld,
  kind: 'power' | 'heart rate',
  n: number | 'last',
  name: string,
  range: string,
) {
  await waitFor(() => {
    const id = kind === 'power' ? 'power' : 'heartRate';
    const zones = within(screen(world)).getByTestId(`${id}-zones`);
    const rows = [...zones.querySelectorAll<HTMLElement>('.me-zone:not(.me-zone-unconfigured)')];
    const zone = n === 'last' ? rows.at(-1) : rows[n - 1];
    assert.ok(zone, `No ${kind} zone ${n}`);
    assert.deepEqual(
      [
        (within(zone).getByLabelText(/name$|Name$/) as HTMLInputElement).value,
        zone.querySelector('.me-zone-range')?.textContent ?? '',
      ],
      [name, range],
    );
  });
}

Then(
  'power zone {int} reads {string} and {string}',
  async function (this: RidrsWorld, n: number, name: string, range: string) {
    await zoneReads(this, 'power', n, name, range);
  },
);

Then(
  'the last power zone reads {string} and {string}',
  async function (this: RidrsWorld, name: string, range: string) {
    await zoneReads(this, 'power', 'last', name, range);
  },
);

Then(
  'heart rate zone {int} reads {string} and {string}',
  async function (this: RidrsWorld, n: number, name: string, range: string) {
    await zoneReads(this, 'heart rate', n, name, range);
  },
);

Then('the power zones number {int}', async function (this: RidrsWorld, count: number) {
  await waitFor(() =>
    assert.equal(
      within(screen(this))
        .getByTestId('power-zones')
        .querySelectorAll('.me-zone:not(.me-zone-unconfigured)').length,
      count,
    ),
  );
});

const kindId = (kind: string) => (kind === 'power' ? 'power' : 'heartRate');

/** Where each zone but the last ends, as the scale of the shown page has it (overview or editor). */
Then(
  /^the (power|heart rate) zones end at "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, ends: string) {
    await waitFor(() => {
      // The editor's bar, whose handles carry the end of the zone below them; on Me, the table's rows.
      const page = within(screen(this));
      const scale = page.queryByTestId(`${kindId(kind)}-scale`);
      if (!scale) {
        const rows = [
          ...page
            .getByTestId(`${kindId(kind)}-zones-overview`)
            .querySelectorAll<HTMLElement>('.me-zone:not(.me-zone-unconfigured)'),
        ];
        assert.equal(rows.map((row) => row.dataset.end ?? 'open').join(', '), `${ends}, open`);
        return;
      }
      const shown = [...scale.querySelectorAll<HTMLElement>('.zs-handle')].map(
        (handle) => handle.dataset.end ?? '',
      );
      assert.equal(shown.join(', '), ends);
      // The last zone is open: one zone more than ends.
      assert.ok(
        scale.querySelector(`[data-testid="${kindId(kind)}-scale-zone-${shown.length + 1}"]`),
      );
      assert.equal(
        scale.querySelector(`[data-testid="${kindId(kind)}-scale-zone-${shown.length + 2}"]`),
        null,
      );
    });
  },
);

Then(
  /^the (power|heart rate) zone model is "([^"]*)", "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, title: string, status: string) {
    await waitFor(() => {
      const page = within(screen(this));
      assert.equal(page.getByTestId(`${kindId(kind)}-model-title`).textContent, title);
      assert.equal(page.getByTestId(`${kindId(kind)}-model-status`).textContent, status);
    });
  },
);

function handle(world: RidrsWorld, kind: string, n: number): Promise<HTMLElement> {
  return within(screen(world)).findByRole('slider', {
    name: new RegExp(
      `^(${kind === 'power' ? 'Power zone|Leistungszone' : 'Heart rate zone|Herzfrequenzzone'}) ${n} `,
    ),
  });
}

When(
  /^I press "([^"]*)" on the handle of (power|heart rate) zone (\d+)$/,
  async function (this: RidrsWorld, key: string, kind: string, n: string) {
    fireEvent.keyDown(await handle(this, kind, Number(n)), { key });
    await this.settle();
  },
);

Then(
  /^the handle of (power|heart rate) zone (\d+) is at (\d+)$/,
  async function (this: RidrsWorld, kind: string, n: string, value: string) {
    await waitFor(async () =>
      assert.equal(
        (await handle(this, kind, Number(n))).getAttribute('aria-valuenow'),
        String(value),
      ),
    );
  },
);

When(
  /^I move the focus to the bound of (power|heart rate) zone (\d+)$/,
  async function (this: RidrsWorld, kind: string, n: string) {
    const name =
      kind === 'power' ? '(Power zone|Leistungszone)' : '(Heart rate zone|Herzfrequenzzone)';
    const field = (
      await within(screen(this)).findAllByLabelText(
        new RegExp(`^${name} ${n} (upper bound|Obergrenze) \\(`),
      )
    ).find((element) => element instanceof HTMLInputElement);
    assert.ok(field, 'No field for the bound');
    field.focus();
    fireEvent.focusIn(field);
    await this.settle();
  },
);

/** The value at the centre of the ride's dial beside a zone editor. */
Then(
  /^the ride's (power|heart rate) dial shows (\d+)$/,
  async function (this: RidrsWorld, kind: string, value: number) {
    await waitFor(() => {
      const dial = within(screen(this)).getByTestId(`${kindId(kind)}-ride-gauge`);
      assert.equal(within(dial).getByTestId('value').textContent, String(value));
    });
  },
);

/** A zone in the read-only table of the Me overview: its name and its range. */
async function overviewZoneReads(
  world: RidrsWorld,
  kind: string,
  n: number | 'last',
  cells: readonly string[],
) {
  await waitFor(() => {
    const table = within(screen(world)).getByTestId(`${kindId(kind)}-zones-overview`);
    const rows = [...table.querySelectorAll<HTMLElement>('.me-zone:not(.me-zone-unconfigured)')];
    const row = n === 'last' ? rows.at(-1) : rows[n - 1];
    assert.ok(row, `No ${kind} zone ${n} on Me`);
    assert.deepEqual(
      ['.me-zone-plain', '.me-zone-range'].map((cell) =>
        (row.querySelector(cell)?.textContent ?? '').trim(),
      ),
      cells,
    );
  });
}

Then(
  /^(power|heart rate) zone (\d+) on Me reads "([^"]*)" and "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, n: string, name: string, range: string) {
    await overviewZoneReads(this, kind, Number(n), [name, range]);
  },
);

Then(
  /^the last (power|heart rate) zone on Me reads "([^"]*)" and "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, name: string, range: string) {
    await overviewZoneReads(this, kind, 'last', [name, range]);
  },
);

Then(
  /^the (power|heart rate) zones on Me have the column headings "([^"]*)"$/,
  async function (this: RidrsWorld, kind: string, headings: string) {
    await waitFor(() => {
      const overview = within(screen(this)).getByTestId(`${kindId(kind)}-zones-overview`);
      const shown = [...overview.querySelectorAll('[role="columnheader"]')].map((cell) =>
        cell.textContent?.trim(),
      );
      assert.deepEqual(shown, headings.split(', '));
    });
  },
);

Then('the zones on Me show no zone model line', async function (this: RidrsWorld) {
  await waitFor(() => {
    for (const kind of ['power', 'heartRate']) {
      const overview = within(screen(this)).getByTestId(`${kind}-zones-overview`);
      assert.equal(within(overview).queryByTestId(`${kind}-model`), null);
    }
  });
});

Then('the LTHR on Me reads {string}', async function (this: RidrsWorld, value: string) {
  await waitFor(() => assert.equal(within(screen(this)).getByTestId('lthr').textContent, value));
});

Then('the zones on Me offer no field', async function (this: RidrsWorld) {
  await waitFor(() => {
    for (const kind of ['power', 'heartRate']) {
      const overview = within(screen(this)).getByTestId(`${kind}-zones-overview`);
      assert.ok(overview.querySelector('[role="table"]'), `No zone table for ${kind}`);
      assert.equal(overview.querySelectorAll('input, [role="slider"]').length, 0);
    }
  });
});

/** The zone model list of the editor shown. */
async function modelList(world: RidrsWorld): Promise<HTMLSelectElement> {
  return (await within(screen(world)).findByRole('combobox', {
    name: /^(Zone model|Zonenmodell)$/,
  })) as HTMLSelectElement;
}

When('I choose the zone model {string}', async function (this: RidrsWorld, title: string) {
  // The list can be chosen from once the profile is there.
  const { list, option } = await waitFor(async () => {
    const list = await modelList(this);
    const option = [...list.options].find((candidate) => candidate.textContent === title);
    assert.ok(option, `No zone model "${title}"`);
    assert.equal(
      list.disabled || option.disabled,
      false,
      `The zone model "${title}" cannot be chosen`,
    );
    return { list, option };
  });
  fireEvent.change(list, { target: { value: option.value } });
  await this.settle();
});

Then('the zone model list offers {string}', async function (this: RidrsWorld, titles: string) {
  const list = await modelList(this);
  assert.equal(
    [...list.options]
      .filter((option) => !option.disabled)
      .map((option) => option.textContent)
      .join(', '),
    titles,
  );
});

Then('the zone model list shows {string}', async function (this: RidrsWorld, title: string) {
  await waitFor(async () => {
    const list = await modelList(this);
    assert.equal(list.selectedOptions[0]?.textContent, title);
  });
});

Then('the zone model list is disabled', async function (this: RidrsWorld) {
  assert.equal((await modelList(this)).disabled, true);
});

Then('the page offers a {string} list', async function (this: RidrsWorld, name: string) {
  assert.ok(await within(screen(this)).findByRole('combobox', { name }));
});

/** The value at the centre of a dial on the Me overview. */
Then(
  /^the ride's (power|heart rate) dial on Me shows (\d+)$/,
  async function (this: RidrsWorld, kind: string, value: number) {
    await waitFor(() => {
      const overview = within(screen(this)).getByTestId(`${kindId(kind)}-zones-overview`);
      const dial = within(overview).getByTestId(`${kindId(kind)}-ride-gauge`);
      assert.equal(within(dial).getByTestId('value').textContent, String(value));
    });
  },
);

When(
  /^I point at (power|heart rate) zone (\d+) on Me$/,
  async function (this: RidrsWorld, kind: string, n: number) {
    const overview = within(screen(this)).getByTestId(`${kindId(kind)}-zones-overview`);
    const row = overview.querySelectorAll<HTMLElement>('.me-zone:not(.me-zone-unconfigured)')[
      n - 1
    ];
    assert.ok(row, `No ${kind} zone ${n} on Me`);
    // React derives pointer enter from pointerover, as a real pointer sends it.
    fireEvent.pointerOver(row);
    await this.settle();
  },
);

Then(
  'the sections of Me are {string}, one below the other',
  async function (this: RidrsWorld, headings: string) {
    await waitFor(() => {
      // The sections with a heading; the performance values above them have none.
      const sections = [...screen(this).querySelectorAll<HTMLElement>('.me-section')].filter(
        (section) => section.querySelector('h2'),
      );
      assert.equal(
        sections.map((section) => section.querySelector('h2')?.textContent ?? '').join(', '),
        headings,
      );
      // Plain headings as in the garage: no numbers, no icons, no boxes.
      for (const section of sections) {
        assert.equal(section.querySelector('.me-sec-index, .me-icon-badge'), null);
        assert.equal(section.closest('.me-panel'), null);
      }
    });
  },
);

Then(
  'the performance values come first, without a heading, in the order {string}',
  async function (this: RidrsWorld, order: string) {
    await waitFor(() => {
      const page = screen(this);
      const performance = within(page).getByTestId('performance-overview');
      assert.equal(performance.querySelector('h2'), null);
      // Before the zone sections.
      const power = within(page).getByTestId('power-zones-overview');
      assert.ok(performance.compareDocumentPosition(power) & Node.DOCUMENT_POSITION_FOLLOWING);
      const keys = [...performance.querySelectorAll('.me-perf-key')].map((key) => key.textContent);
      assert.deepEqual(keys, order.split(', '));
    });
  },
);

Then(
  'the performance picture lies behind the title and the performance values, not behind the zones',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const page = screen(this);
      const picture = page.querySelector<HTMLElement>('[data-testid="me-top-picture"]');
      assert.ok(picture, 'Me shows no performance picture');
      assert.match(picture.style.getPropertyValue('--me-top-picture'), /performance\.webp/);
      const top = picture.closest('.me-top');
      assert.ok(top, 'The picture is not in the top of Me');
      assert.ok(top.contains(within(page).getByTestId('me-header')));
      assert.ok(top.contains(within(page).getByTestId('performance-overview')));
      for (const kind of ['power', 'heartRate']) {
        assert.ok(
          !top.contains(within(page).getByTestId(`${kind}-zones-overview`)),
          `The picture lies behind ${kind}`,
        );
      }
    });
  },
);

Then(
  'Me offers the buttons {string}, each with a pencil',
  async function (this: RidrsWorld, names: string) {
    await waitFor(() => {
      const page = screen(this);
      for (const name of names.split(', ')) {
        const button = within(page).getByRole('button', { name });
        // The name is the button's own text, with the pencil beside it.
        assert.equal(button.textContent?.trim(), name);
        assert.ok(button.querySelector('[data-icon="pencil"]'), `${name} has no pencil`);
      }
    });
  },
);

function overviewDial(world: RidrsWorld, kind: string): HTMLElement {
  const overview = within(screen(world)).getByTestId(`${kindId(kind)}-zones-overview`);
  return within(overview).getByTestId(`${kindId(kind)}-ride-gauge`);
}

Then(
  /^the ride's (power|heart rate) dial on Me draws every zone in full$/,
  async function (this: RidrsWorld, kind: string) {
    await waitFor(() => {
      const dial = overviewDial(this, kind);
      assert.equal(within(dial).queryByTestId('active-arc'), null);
      assert.ok(dial.querySelectorAll('[data-zone-band]').length > 0);
    });
  },
);

Then(
  /^the ride's (power|heart rate) dial on Me is (not )?lit to the end of its scale$/,
  async function (this: RidrsWorld, kind: string, not: string | undefined) {
    await waitFor(() => {
      const dial = overviewDial(this, kind);
      const max = dial.querySelector('[data-testid^="gauge-"]')?.getAttribute('data-max');
      const litTo = within(dial).getByTestId('active-arc').getAttribute('data-lit-to');
      assert.ok(max, 'The dial has no scale');
      if (not) assert.ok(Number(litTo) < Number(max), `The dial is lit to its end at ${max}`);
      else assert.equal(litTo, max);
    });
  },
);

Then(
  /^the ride's (power|heart rate) dial on Me is lit as in the ride up to zone (\d+)$/,
  async function (this: RidrsWorld, kind: string, zone: number) {
    await waitFor(() => {
      const dial = overviewDial(this, kind);
      assert.ok(within(dial).getByTestId('active-arc'), 'The dial is not lit');
      assert.equal(
        dial.querySelector('[data-testid^="gauge-"]')?.getAttribute('data-zone'),
        String(zone),
      );
    });
  },
);
