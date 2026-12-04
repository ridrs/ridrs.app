<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Rules for Documentation

The structure and its reasons: [ADR 0145](../decisions/0145-documentation-for-developers-and-for-agents.md).

## What a Feature Updates

A feature is done only when its documentation is (rule "Done means all checks pass" in [`AGENTS.md`](../../AGENTS.md)):

- **The architecture page** of its topic in `docs/architecture/`, by topic, not by phase.
- **A manual check** in `docs/testing/manual-checks/` if the feature needs real hardware or a real display to be checked, with what to record. Link it from the index there.
- **A new ADR** for every decision, and a line in [the ADR index](../decisions/README.md) in the same commit (`tests/unit/adr-index.test.ts` fails without it).
- **The feature page** in `docs/features/` when what riders get, the reasons or the numbers change; a new feature gets a page and a line in [the index](../features/README.md).
- **The README** only if the quick start or the repository map changes. No feature sections, no phase sections, no manual checks there.
- A new agent pitfall or recipe goes to `docs/agents/`, not only to an agent's private notes.

## Form

- English. Every Markdown file starts with `<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->`.
- Relative links, never absolute paths. `pnpm lint` checks every relative link and heading anchor (`pnpm docs:check`, [ADR 0146](../decisions/0146-documentation-link-check-remark.md)). A moved page means rewriting the links to it in the same commit.
- Pages in `docs/archive/` are not maintained. Do not update them; move a page there when later work replaces it, with a note at its top and a line in [the archive's index](../archive/README.md).
- Proposals in `docs/ideas/` state their status in their first lines. Update the status when an ADR accepts or replaces them.
