<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0145: Documentation for Developers and for Agents

Status: proposed on 2026-12-04, on the maintainer's request (the documentation drive).

## Context

The documentation grew phase by phase.

- **README.md** is a log of the phases. It mixes four things: the repository map, explanations of features ("Since Phase 5…"), manual check protocols with hardware ("Manual check… Record…"), and build steps with local pitfalls that `AGENTS.md` points agents to.
- **`docs/architecture/`** is dense and accurate, but its pages are cut by phase, not by topic, and they are written for readers who already know the project.
- **`docs/decisions/`** holds about 150 ADRs without an index. Some numbers are used twice (0052–0057, 0088, 0098).
- **`docs/ideas/`** holds proposals, some accepted and built, some open. **`docs/ux-draft/`**, **`docs/design/assessment/`**, **`docs/design/concepts/`** and **`docs/web-tiles.html`** are drafts that later work replaced. Without a label they read as current.
- Many of the project's features have no page that a developer new to ridrs can read: the video routes, the workouts, the training platforms, the garage, persistence and recovery, keyboard and controller use. Their knowledge sits in ADRs.
- Knowledge that agents need on every task (pitfalls of the local environment, recipes such as registering a capability) partly lives outside the repository, in agents' private notes.

The documentation has two audiences with different needs. Developers want to know what ridrs does, why it is hard and how it is solved. The documentation is also the project's showcase: it shows what was done to make the features good. Agents want to know what they must and must not do, and where they stumble.

## Decision

1. **Two audiences, two entry points.**
   - Humans enter at `README.md` (what ridrs is, a quick start, where to go next) and `docs/README.md` (a map of the documentation).
   - Agents enter at `AGENTS.md`: the standing rules and links to `docs/agents/` (workflow, recipes, environment, debugging, documentation rules).
   - Agents may read everything. Humans never need `docs/agents/` to understand the project.
2. **Target structure of `docs/`.**

   | Folder | Audience | Content |
   |---|---|---|
   | `guide/` | humans | getting started, a tour of the app, the repository map, writing a plugin |
   | `features/` | humans | one page per feature, the showcase (template below) |
   | `architecture/` | humans, agents | reference by topic, with `overview.md` |
   | `decisions/` | both | ADRs, with `README.md` as the index |
   | `formats/` | both | file formats |
   | `research/` | humans | studies and measurements |
   | `testing/` | both | test strategy; `manual-checks/` with the hardware protocols |
   | `ideas/` | both | proposals before an ADR; each states its status at the top |
   | `design/` | both | the design language that is built (`unified/`) |
   | `agents/` | agents | workflow, recipes, environment, debugging, documentation rules |
   | `archive/` | nobody by default | drafts that later work replaced, kept for their reasoning, not maintained |
   | `history.md` | humans | how ridrs grew, phase by phase |

3. **The README has no phase sections and no manual checks.** What a feature does goes to its feature page, how it grew to `history.md`, how to check it with hardware to `docs/testing/manual-checks/`.
4. **Feature pages follow one template.**
   1. *What riders get*: a few sentences and a picture.
   2. *Why it is hard*: the real problem.
   3. *How ridrs solves it*: the idea and a diagram.
   4. *Measured*: numbers from ADRs, studies and checks.
   5. *Try it*: a command or a feature file without hardware, and the manual check.
   6. *Further*: architecture pages, ADRs, code paths.
5. **Architecture pages by topic, not by phase.** Phases go to `history.md`.
6. **English, Markdown in the repository, `CC-BY-SA-4.0`.** The Markdown files are the source. A website (for example under ridrs.app) may render them later; it is a separate decision.
7. **Links are checked.** `pnpm lint` checks every relative link and heading anchor in the project's Markdown (ADR 0146). Archived pages are checked too, so moving a page never leaves a dead link.
8. **Documentation is part of done.** A feature is complete when its feature page, its manual check and, for a new decision, the ADR index are updated. The rule is written down in `docs/agents/` and referenced from `AGENTS.md`.

## Consequences

- The drive runs in steps, one commit each:
  1. this ADR and the link check;
  2. moving and archiving, without rewriting;
  3. the agent documentation;
  4. the entry pages;
  5. the feature pages, in waves;
  6. the architecture pages by topic, `overview.md` and the ADR index.
- Moved pages keep their content. Links to them are rewritten in the same commit.
- `docs/ideas/` stays where it is: several proposals there are still open, so they are not archived.
- Code comments that point at `docs/design/unified` stay valid: that folder does not move.

## The Numbers Used Twice

ADRs 0052–0057, 0088 and 0098 each have two files. They **keep their numbers**: between 14 and 44 tracked files cite each of these numbers (`git grep "ADR 0054"`), many of them code comments that say "ADR 0054" without a title, and commit messages cite them too, which cannot be rewritten. Instead:
- the ADR index marks the numbers and lists both ADRs of each;
- a unit test (`tests/unit/adr-index.test.ts`) fails when the index misses an ADR or when a number is used twice beyond these eight;
- a new ADR takes the next number not used on any branch ([recipes](../agents/recipes.md)).

## Open

- Whether `apps/video2gpx/docs/` stays on its own, with one feature page in `docs/features/`, or moves into `docs/`.
- Which knowledge from agents' private notes moves to `docs/agents/`.
