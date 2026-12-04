<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0146: Documentation Link Check (`remark-cli` & `remark-validate-links`)

Status: proposed on 2026-12-04, on the maintainer's request (the documentation drive, ADR 0145).

## Context

The documentation drive (ADR 0145) moves and splits many pages. The Markdown files link to each other, to ADRs, to headings and to code. Nothing checks these links today. On 2026-12-04, 6 of them were broken: renamed ADRs, a removed heading, and files that never were in the repository.

## Decision

- **remark-cli** (12.0.1, MIT) with **remark-validate-links** (13.1.0, MIT), both pure ESM devDependencies of the root workspace. remark-validate-links checks relative links to files and folders and the heading anchors in Markdown files, offline.
- `pnpm docs:check` runs `remark . --quiet --frail --no-stdout`. It only reports problems and never rewrites a file. `pnpm lint` runs it after Biome and dependency-cruiser, so a dead link fails the checks.
- `.remarkrc.mjs` configures the plugin with `repository: false`: links are checked as files, not as GitHub URLs. `.remarkignore` skips copies and build output (`.claude/`, `target/`, `dist/`, `build/`, `gen/`, `.pytest_cache/`) and vendored code (`crates/vendor/`).
- External links (`https://…`) are not checked: that needs the network, and the result would change with the weather.

**Not chosen:**
- `markdown-link-check`: it checks links by fetching them and does not check heading anchors in other files offline.
- `lychee`: a Rust binary, not a JS library (rule 2).
- An own script: link and anchor rules (GitHub slugs, folders, `#L` lines) are generic, not ridrs domain logic (rule 2).

## Consequences

- Moving a page means rewriting the links to it in the same commit, or `pnpm lint` fails.
- Links into HTML files (the archived prototypes) are checked as files only, without anchors.
