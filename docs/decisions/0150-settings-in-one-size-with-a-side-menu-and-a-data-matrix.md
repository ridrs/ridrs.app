<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0150: The Settings in One Size, with a Side Menu and a Data Matrix

Status: proposed on 2026-12-04, on the maintainer's request. Changes the tabs of [ADR 0098](0098-controller-buttons-as-keys.md) and [ADR 0140](0140-the-data-source-in-the-me-header-and-connections-in-the-settings.md); builds on [ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md) and [ADR 0116](0116-strava-integration-and-upload-targets.md).

## Context

The settings dialog took the size of its tab: switching from General to Controller made it jump. The tabs were a row of chips above the page. Data & connections held only the account cards, while the choice of the sources, the library and the uploads sat in General under Data sources, as one row of chips each. The maintainer asked for a dialog that keeps one size, the tabs in a menu on the left, and Data & connections as one table: the services as columns, what is read and what is sent as rows, with the same switch for including a workout library and for uploading rides, and that switch shown, switched on and disabled, where this device always keeps the rides. The maintainer asked for the account cards of the services to stay, restyled, as the heads of their columns.

## Decision

- **One size.** The settings page asks the main screen's dialog for one fixed size with `data-dialog-fixed` (`min(1120px, 100%)` × `min(760px, 100%)`), on every tab and on Licenses & credits. The menu stays put; only the page beside it scrolls.
- **A menu on the left.** The tabs are a vertical `tablist` (`aria-orientation="vertical"`) on the left: General, Data & connections, Controller, Plugins. About sits at the foot of the menu, so the settings still end with it on every tab.
- **Data & connections is one matrix.** Its columns are this device (ridrs) and then every provider of a data type or service with an account (`athlete.profile`, `training.calendar`, `training.library`, `training.account`), by their label. Its rows:
  - *Read from (primary source):* Athlete profile and Planned workouts, each a `radiogroup` with one radio per provider that offers the type, the chosen one checked and its status ("Ready", "Offline · last loaded 08:00") below it; `data.select` as before. A provider that does not offer the type shows a dash.
  - *Workout library:* a switch per provider of the library, on while its workouts are included. ridrs's is on and disabled: the rider's own workouts are always there.
  - *Upload to (auto-sync):* Finished rides, a switch per service with an account (`data.toggle-upload`, ADR 0116). This device's is on and disabled, named "Always saved": every ride is kept here whatever the switches say.
  The switches are buttons with `role="switch"` and `aria-checked`, named "<row>: <provider>"; arrows move the focus between them and Enter flips one, like every control.
- **The cards are the column heads.** A contribution may name the key it stands for with `for` in the manifest (`"for": "strava"`), and `ctx.slot(point, container, { for })` mounts only the contributions for that key. The settings mount `settings/connection` once per column with the provider's id. `ui-strava` and `ui-training-plan` name theirs and draw them as compact heads: mark, name, the state with its dot and the athlete, and the actions (Connect, Refresh, Disconnect) as quiet links whose visible text starts their accessible name. A column with no card for its key shows the provider's label and status instead.
- **Including a library.** The host side of `ui-settings` owns the app state `data.library-sources` (key `sources`: `{ excluded: ProviderId[] }`) and the service `data.toggle-library` (`{ provider, included }`), kept in the user document `data-sources` beside the switched-off uploads. ridrs cannot be excluded. A provider of `training.library` watches the state: while it is excluded it removes its entry and reads nothing of its library; switched on again, it offers it again and reads it when it is shown. `planner-intervals-icu` does so. Plans already made from it keep their workouts.

## Consequences

- `settings-layout.feature` proves the side menu, the fixed size on every tab and Licenses & credits, the matrix's columns and rows, the disabled switches of this device, the switch of the library (left out of the Training area, no request to intervals.icu, kept across a restart, back when switched on) and the cards in their columns. `ui-registry.feature` proves that a slot mounts only the contributions `for` a key.
- The steps of the rows (`the row … offers`, `… has … chosen`, `… shows the status …`) read the matrix and open Data & connections when it is not shown. `I press "Fixture cloud"` in the scenarios that chose a source becomes `I choose "Fixture cloud" in the row "Athlete profile"`, as the same provider is offered in more than one row; `I press the chip … of the row …` becomes `I choose …` for a source and `I switch … off in the row …` for an upload. The row Ride uploads is called Finished rides; the library row no longer says "all providers, read only".
- The section Data sources has left General; the heading names the matrix in Data & connections.
