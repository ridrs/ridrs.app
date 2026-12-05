<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0140: The Data Source in the Me Header, Connections in the Settings

Status: proposed on 2026-12-03, asked for by the maintainer. Changes the connected services of [ADR 0132](0132-the-me-page-as-a-performance-profile.md); builds on [ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md), [ADR 0078](0078-drafts-for-external-data-sources-and-request-budget.md) and [ADR 0116](0116-strava-integration-and-upload-targets.md).

## Context

Me ended in a full-width `Connected services` section with a card per service and **Manage connections**. The page repeated where its profile came from in the note "From …" under Progress and FTP. The maintainer asked for an uncluttered Me page that only names its one data source in the header, and for connecting and disconnecting the services in a tab of their own in the settings.

## Decision

- **One data source in the Me header.** On the right of the header, between the title and the dialog's Close, `ui-area-me` shows the provider chosen for `athlete.profile` (`data.source`; ridrs when none is chosen): a neutral mark (no service logos, ADR 0132), its label (`ridrs (this device)` for ridrs, else the provider's own `label`), a dot and a state, a thin divider and a cog. The state is `Local` for ridrs; for a service it follows its account in `training.account` where there is one (`Connected`, `Offline` while a cache stands in, `Connecting…`, `Not connected`), else the provider's status. The header never shows when the data last synced. It wraps below the title in a narrow dialog.
- **The cog opens Data & connections.** It is a button of its own, named and titled **Data & connections**, and navigates to `settings-connections` when that screen is there, else to `settings`, else it is not shown.
  *Amended by ADR 0142:* the header shows no mark and no separator dot, only the state's dot; the whole oval is the one button named **Data & connections**, and the cog at its end is only a sign.
- **No connection section in Me.** `Connected services`, **Manage connections**, the `me/connection` extension point and the "From …" note are gone; the read-only and weight-only notes stay. Me ends after the training zones.
- **A Data & connections tab in the settings.** `ui-settings` adds the tab between General and Controller with the extension point `settings/connection`; `ui-strava` and `ui-training-plan` contribute their unchanged account cards there. A second screen of `ui-settings`, `settings-connections`, is the same settings opened on that tab; `ui-main-screen` lists it among its dialogs. The choice of the sources stays in General under Data sources.
  *Amended by ADR 0150:* the tabs are a menu on the left of a dialog of one size; Data & connections is one matrix of the sources, the libraries and the uploads, each service's card heading its column (`for` its provider id).
- The debriefing's hint to connect a service names Settings → Data & connections instead of Me.

## Consequences

- `me-profile-dashboard.feature` proves the header for intervals.icu, Strava and ridrs, that the page shows no connection section, no Manage connections and no sync, and that the cog opens `settings-connections` on its tab. Scenarios that used the accounts in Me use them in Data & connections (`… in the settings`, `Data & connections shows …`); their steps open the tab when it is not shown.
- An open draft of a remote profile (ADR 0078) is kept while the rider is away from Me, per provider and for as long as the host runs, so the rider who goes to Data & connections to connect again finds it on return and can save it. It is held only in the UI's memory, never written; Save sends it and Discard throws it away, as before. "Connecting again allows the change, and the draft is still there" proves it by way of the cog.
