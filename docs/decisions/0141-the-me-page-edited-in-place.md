<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0141: The Me Page Edited in Place, Saved from a Sticky Bar

Status: proposed on 2026-12-03, asked for by the maintainer. Replaces the edit toggles of [ADR 0132](0132-the-me-page-as-a-performance-profile.md) and moves the Save and Discard of [ADR 0078](0078-drafts-for-external-data-sources-and-request-budget.md) into a bar; builds on [ADR 0082](0082-zones-in-the-athlete-profile.md) and [ADR 0126](0126-the-garage-as-a-studio.md).

## Context

Me showed a read-only overview, and **Edit profile**, **Edit power zones** and **Edit heart rate zones** switched each panel to its editor. Save and Discard stayed at the bottom of the Progress and FTP panel, top right. A rider who changed a zone further down did not see that the change waited there, and left it unsaved. The maintainer asked for a page that is always editable, still reads like the profile, and saves from a bar that sticks to the bottom, as the drivetrain editor of the garage does.

## Decision

- **No edit mode.** The three Edit toggles are gone. Every value the source can change is changed in place.
- **No ride statistics.** The Ride overview with total rides and riding time is gone (asked for by the maintainer the same day); Me no longer reads `training.history`, and its subtitle reads "Your profile and your zones."
- **Progress and FTP.** The panel spans the full width: the large FTP first, then weight, maximum heart rate and W/kg side by side, stacked in a narrow dialog. Each value is changed with round minus and plus buttons (line icons, the accent on hover, a short press on click): weight and maximum heart rate sit in a capsule around their value, the FTP stands alone with a capsule of its two buttons beside it. Buttons are disabled where the source does not write the value. The steps are unchanged.
- **Zones.** Power zones and heart rate zones are their editors at all times, laid out as the overview rows were: number, colour of the zone ramp, name, upper bound (with `%` or `bpm` beside it), watts for power with an FTP, and a remove button. The fields have no frame until the pointer or the focus is on them; a disabled field reads as plain text. Add and reset are text buttons under the rows. The read-only overview table is gone. The two tables stand side by side down to a page of 680 px (the wide dialog is at most 1040 px, so stacking them below 960 px stacked them almost always and left the rows mostly empty); a row follows the width of its own table and leaves out the watts below 400 px.
- **A sticky Save bar.** Save and Discard sit in a bar at the bottom of the page that sticks while it scrolls (`position: sticky`, as `.ga-foot` of the garage): Discard, then Save as the primary button on the right, and on the left "Not saved yet." while a draft is open, or the reason a save was refused. It shows when it showed before (a writable remote source, or an open draft) and keeps every rule of ADR 0078: one Save for the whole draft, enabled only while the draft differs, Back moves the focus to Save. The read-only and weight-only notes stay in the Progress and FTP panel.

## Consequences

- `me-profile-dashboard.feature` proves that Me shows no ride statistics even with rides done, that there are no Edit buttons, that FTP changes in place, that the zone rows are numbered and coloured and edited in place, and that the Save bar is the last part of the page and saves the zones to intervals.icu. The other scenarios that pressed an Edit button no longer do.
- The profile of ridrs on this device still keeps a stepped value at once; its zones are a draft that the bar saves.
- Without the Edit press, a change can come right after Me opens, while the chosen provider arrives. The open draft therefore belongs to its provider in the same render; the effect that reset it once the provider had arrived ran after such a change and threw it away.
