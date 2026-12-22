// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  athleteProfileState,
  athleteProfileUpdateService,
  type DataSource,
  type DataWriteResult,
  DEFAULT_PROVIDER,
  dataSourceState,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useStateEntries } from '@ridrs/ui-sdk/react';
import { useState } from 'react';

/** What an editor may change: the profile but its read-only name. */
export type ProfileChange = Partial<Omit<AthleteProfile, 'name'>>;
export type ProfileField = keyof ProfileChange;
export type Zones = NonNullable<AthleteProfile['powerZones']>;

/** Me's views (ADR 0142): the read-only overview and the one editor of all its values. */
export type MeView = 'overview' | 'edit';

/** An open editor: its view and its draft, the changed fields only. */
export interface OpenEditor {
  readonly view: MeView;
  readonly draft: ProfileChange;
}

const OVERVIEW: OpenEditor = { view: 'overview', draft: {} };

/**
 * Open editors by provider, held while Me is closed (ADR 0140): the rider who goes to Data &
 * connections to connect again finds the editor and its draft on return. Keyed on the host's
 * settings access, the same object for all components of the plugin while the host runs.
 */
const heldEditors = new WeakMap<object, Map<string, OpenEditor>>();
function heldOf(ctx: UiContext): Map<string, OpenEditor> {
  let held = heldEditors.get(ctx.settings);
  if (held === undefined) {
    held = new Map();
    heldEditors.set(ctx.settings, held);
  }
  return held;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields of `draft` that differ from the profile. */
export function changesOf(
  draft: ProfileChange,
  profile: AthleteProfile | undefined,
): ProfileChange {
  return Object.fromEntries(
    Object.entries(draft).filter(
      ([field, value]) => value !== undefined && !same(value, profile?.[field as ProfileField]),
    ),
  ) as ProfileChange;
}

/**
 * The athlete profile of the chosen data source (ADR 0075) and the editor open on it: what can be
 * changed, and a save that sends an editor's changes through `athlete.profile.update` at once, as
 * one call (ADR 0078). Nothing is kept before Save (ADR 0142).
 */
export function useAthleteProfile(ctx: UiContext) {
  const providers = useStateEntries(ctx, athleteProfileState);
  const chosen = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider;
  const provider = chosen ?? DEFAULT_PROVIDER;
  const source: DataSource<AthleteProfile> | undefined = providers.get(provider);
  const held = heldOf(ctx);
  // The open editor belongs to one provider. The chosen provider may arrive after the first render:
  // its held editor comes with it at once, in the same render.
  const [open, setOpen] = useState<{ readonly provider: string; readonly editor: OpenEditor }>(
    () => ({
      provider,
      editor: held.get(provider) ?? OVERVIEW,
    }),
  );
  // An editor without changes stays open when the chosen provider arrives after it was opened.
  const follow = (other: OpenEditor) => (Object.keys(other.draft).length === 0 ? other : OVERVIEW);
  const editor =
    open.provider === provider ? open.editor : (held.get(provider) ?? follow(open.editor));
  // Functional, so that steps pressed faster than a render each count.
  const setEditor = (next: OpenEditor | ((current: OpenEditor) => OpenEditor)) =>
    setOpen((current) => {
      const base =
        current.provider === provider
          ? current.editor
          : (held.get(provider) ?? follow(current.editor));
      const editor = typeof next === 'function' ? next(base) : next;
      if (editor.view === 'overview') held.delete(provider);
      else held.set(provider, editor);
      return { provider, editor };
    });
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<DataWriteResult & { ok: false }>();

  const canWrite = (field: ProfileField): boolean =>
    source === undefined ||
    (source.writable &&
      (source.writableFields === undefined || source.writableFields.includes(field)));

  const changed = changesOf(editor.draft, source?.data);
  const dirty = Object.keys(changed).length > 0;

  return {
    provider,
    source,
    profile: source?.data,
    canWrite,
    weightOnly:
      source?.writable === true &&
      source.writableFields?.length === 1 &&
      source.writableFields[0] === 'weight',
    editor,
    dirty,
    saving,
    refusal,
    open: (view: MeView) => {
      setRefusal(undefined);
      setEditor({ view, draft: {} });
    },
    close: () => {
      setRefusal(undefined);
      setEditor(OVERVIEW);
    },
    /** Changes the draft; `edit` gets the latest draft, so steps faster than a render add up. */
    change: (edit: ProfileChange | ((draft: ProfileChange) => ProfileChange)) =>
      setEditor((current) => ({
        ...current,
        draft: { ...current.draft, ...(typeof edit === 'function' ? edit(current.draft) : edit) },
      })),
    reset: (draft: ProfileChange = {}) => setEditor((current) => ({ ...current, draft })),
    /**
     * Sends the changes, with what follows from them (`along`, such as heart rate zones moved with a
     * new LTHR); the editor closes once the source took them.
     */
    save: (along: ProfileChange = {}) => {
      if (!dirty || saving) return;
      setSaving(true);
      ctx
        .call(athleteProfileUpdateService, {
          key: provider,
          ...changesOf(along, source?.data),
          ...changed,
        })
        .then(
          (answer) => {
            setRefusal(answer.ok ? undefined : answer);
            if (answer.ok) setEditor(OVERVIEW);
          },
          (error: unknown) =>
            ctx.logger.warn(`Could not change the athlete profile: ${String(error)}`),
        )
        .finally(() => setSaving(false));
    },
  };
}

export type AthleteProfileAccess = ReturnType<typeof useAthleteProfile>;
