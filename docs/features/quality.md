<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Quality You Can Check

## What Riders Get

- **Features that work as described.** Every use case starts as scenarios in plain language that fail first, and those scenarios are never weakened to make the code pass.
- **Fewer surprises with real hardware.** Trainers, straps, phones and platforms are simulated faithfully enough that most problems appear in a test, not on the bike, and what only real hardware can show has a written manual check.
- **An app that can be trusted with its licences.** Every dependency and every piece of third-party content is listed with its licence, and a test keeps the list complete.

## Why It Is Hard

- **The interesting parts need hardware or the outside world:** Bluetooth trainers, a phone over Wi-Fi, OAuth in a browser, intervals.icu and Strava, the file system of a Mac or an Android phone.
- **Time is everywhere.** Timers, sensor rates, freshness, liveness pings and retries make tests slow and flaky when they run on real time.
- **UI behaviour must be proven without a screen,** including the rule that the ride path works by keyboard alone.
- **Rules decay unless they are checked.** An architecture, a licence policy or a documentation link is only as good as the check that keeps it.

## How ridrs Solves It

**Test first, strictly** ([AGENTS.md](../../AGENTS.md), rule 1, [ADR 0002](../decisions/0002-testing-cucumber-vitest-execa.md)):
- **Cucumber** in strict mode is the specification: 241 feature files, every phase ending with a vertical use case through the real architecture. Undefined or pending steps fail.
- **Vitest** covers edge cases of the contracts, the core, the packages and the plugins.
- **End-to-end scenarios** start the headless CLI as a real process (`execa`) and the app's real composition with real timers.

**Everything outside is simulated, at the boundary:**
- **Time:** fake timers ([ADR 0011](../decisions/0011-fake-timers-sinon.md)), and the logical clock itself ([every ride replays identically](deterministic-replay.md)).
- **The native layer:** a simulated Tauri bridge with the same commands ([ADR 0017](../decisions/0017-simulated-tauri-bridge.md)).
- **Devices:** a simulated trainer with a control-point model (Feature bits, a power range, refusals, the Zwift handshake), a simulated companion with dummy trainers.
- **The network:** a simulated bridge network running the real protocol and plugins ([ADR 0020](../decisions/0020-simulated-bridge-network.md)); simulated intervals.icu, Strava, mailbox, downloads, file dialogs and drops (`tests/support/`).
- **The UI:** scenarios render the real plugins into a headless DOM ([ADR 0015](../decisions/0015-ui-tests-happy-dom.md)) and drive them with keys, as a rider would.

**Rules are code, not prose:**
- `dependency-cruiser` with 55 boundary rules and Biome, including the ban on wall-clock time in simulation code ([everything is a plugin](plugin-architecture.md)).
- Unit tests over every manifest: physics plugins subscribe only to lifecycle events, simulation plugins declare no app state, no UI publishes a `physics.*` event.
- `scripts/check-native-bundle.mjs` checks the built app for what must never ship: Garmin's FIT SDK and the Node-only providers.
- `tests/unit/licenses.test.ts` checks that the generated licence list matches `NOTICE` row by row.
- The link check (remark) validates every relative link and heading anchor in the documentation ([ADR 0146](../decisions/0146-documentation-link-check-remark.md)).
- `@consistent` scenarios of the companion bridge check after every step that both sides agree on the state.

**Decisions are written down.** About 150 Architecture Decision Records state the context, the decision and its consequences, and often the alternatives not chosen and what is still open. Every library has one ([AGENTS.md](../../AGENTS.md), rule 2).

**Studies before features.** Where a parameter cannot be guessed, a simulation study chooses it and decides what not to ship: the [freewheel](../research/freewheel-parameter-study.md), [descent pedalling](../research/descent-pedalling-study.md) and the workout halt ([structured workouts](structured-workouts.md)).

**The real app is inspectable.** In development, a debug bridge runs JavaScript in the real WebKit view, reads its log, takes native snapshots without screen-recording permission, and judges the layout: cut-off text, overflow, overlap, targets under 24 px and contrast ([debugging](../agents/debugging.md), [ADR 0077](../decisions/0077-native-snapshot-for-the-debug-bridge.md)).

**Hardware has a checklist.** What only a real trainer or phone can show has a [manual check](../testing/manual-checks/README.md) with what to record.

## Measured

On the branch of this page, all checks pass:

| Check | Result |
|---|---|
| `pnpm typecheck` | no errors |
| `pnpm lint`: Biome, 55 `dependency-cruiser` rules over 1144 modules, the link check | no findings |
| Vitest | 1774 tests in 168 files |
| Cucumber | 1128 scenarios |
| Cucumber, `ui` profile | 850 scenarios |

A feature is done only when all of them pass, with no skipped or weakened scenarios.

## Try It

```bash
pnpm typecheck
```

```bash
pnpm lint
```

```bash
pnpm test
```

`pnpm test` runs Vitest and both Cucumber profiles; the `ui` profile alone takes about six minutes ([environment notes](../agents/environment.md)).

## Further

- [Manual checks](../testing/manual-checks/README.md), [research](../research/).
- [The handbook for agents](../agents/README.md): recipes for plugins, contracts and scenarios.
- Decisions:
  - [ADR 0002](../decisions/0002-testing-cucumber-vitest-execa.md): Cucumber, Vitest and execa;
  - [ADR 0008](../decisions/0008-quality-biome-and-dependency-cruiser.md): Biome and dependency-cruiser;
  - [ADR 0011](../decisions/0011-fake-timers-sinon.md): fake timers;
  - [ADR 0015](../decisions/0015-ui-tests-happy-dom.md): UI tests;
  - [ADR 0017](../decisions/0017-simulated-tauri-bridge.md): the simulated Tauri bridge;
  - [ADR 0020](../decisions/0020-simulated-bridge-network.md): the simulated bridge network;
  - [ADR 0077](../decisions/0077-native-snapshot-for-the-debug-bridge.md): native snapshots for the debug bridge;
  - [ADR 0146](../decisions/0146-documentation-link-check-remark.md): the link check.
- Code: `tests/features/`, `tests/support/`, `tests/unit/`, `.dependency-cruiser.cjs`, `apps/native/debug-bridge/`.
