<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# No Pointer Needed on the Bike

## What Riders Get

- **Everything on the bike works with arrows, Enter and Back:**
  - pairing devices;
  - choosing the bicycle, the route and the workout;
  - starting, riding, pausing, continuing an interrupted ride;
  - finishing, the debriefing, saving and uploading.
- **Retry a failed briefing with Enter.** If the app cannot open your selection from a route, Next Ride or workout details, it shows an error beside the action. Press Enter again to retry with your selection. Back leaves the view even while the app is waiting.
- **Connect a trainer before starting.** If the trainer is disconnected, choose **Connect** in the briefing. Back returns from Devices with the route and workout intact. Once connected, the space between Back and Start Ride stays clear.
- **An interrupted ride waits at the bottom of the main screen.** After the start, Enter continues it. Finish ride and Later are one and two steps to the right. Later offers it again at the next start ([ADR 0268](../decisions/0268-notifications-at-the-bottom.md)).
- **Or with the controller on the handlebar.** The d-pad moves, A confirms, B goes back, Z skips the step of a workout. The buttons can be rebound in the settings, as in a game.
- **The focus is always visible, and nothing else looks focused.** One ring, the same on every screen. A toggle that is on is filled, never ringed, so "on" is never mistaken for "here".
- **Arrows go where the eye goes.** On a grid of routes, Down goes to the card below, not to the next one in the list.
- **The mouse gets out of the way.** In fullscreen the pointer hides after 2.5 s, and at once when a key or a button is pressed.

## Why It Is Hard

- **Hands are on the handlebar.** A rider on a trainer has a controller or a remote at best, and a ride path that needs one click is a ride path that needs a mouse.
- **Web views assume a pointer.** `:focus-visible` is a heuristic: WebKit kept it off for focus moved by script or by synthetic keys, so two of four round buttons showed a ring and two did not.
- **Layouts are two-dimensional,** and tab order is not. Grids, sidebars beside content and controls in corners all break "Down means next".
- **Screens change under the focus.** A button that disappears, gets disabled or goes behind a dialog must not take the focus somewhere surprising, such as onto Remove.
- **Some controls trap the keys.** A native dropdown keeps the arrows to itself.
- **Not every screen should be a console screen.** A workout editor that drags interval edges gets worse if it must work by controller alone.

## How ridrs Solves It

**One rule, two kinds of screens** ([AGENTS.md](../../AGENTS.md), rule 12, [ADR 0080](../decisions/0080-ride-path-and-workbench.md)):
- **The ride path** is everything a rider does on the trainer. It must work with arrows, Enter and Back alone, and its scenarios prove it with nothing else.
- **The workbench** is everything at a desk: editing workouts and the calendar, importing files, the profile, the settings. It may need a pointer, but keeps the standard keyboard behaviour of its controls.

**Everything lives in the shell, so every plugin behaves the same** ([ADR 0107](../decisions/0107-spatial-navigation-modality-and-fullscreen-cursor.md)):
- **Spatial navigation.** The focusable elements are found live with `tabbable` ([ADR 0045](../decisions/0045-keyboard-navigation-tabbable.md)). An arrow picks the closest one in its direction by the distance metric of the W3C CSS Spatial Navigation draft. Without layout, as in the headless UI scenarios, it falls back to reading order.
- **A focus that survives change.** A `MutationObserver` keeps the focused element's place and rectangle current. When it disappears or is disabled, the focus is never moved onto a neighbour by itself; the next arrow continues from where it was.
- **Input modality.** The app knows whether the rider uses keys or a pointer. With keys, only the focus is highlighted; with a pointer, only the hover, with the same ring. A mouse that only seems to move, because the page scrolled, does not count.
- **One focus ring** (3 px cyan, 2 px offset) from one stylesheet, the same for every plugin.
- **Back is a stack:** each screen decides what Back means. During a ride, Back never finishes the ride; it offers Finish ride.

**The controller becomes keys** ([ADR 0098](../decisions/0098-controller-buttons-as-keys.md)):
- Seven commands (up, down, left, right, confirm, back, and next step, which presses S: [ADR 0175](../decisions/0175-s-skips-the-workout-step.md)) are bound to buttons, not keys. Every command has exactly one button, and binding a taken button swaps the two. Bindings kept before a command existed get it on its default button, or the first free one.
- Shift, power-up and on/off buttons keep their ride functions and cannot be bound, so a binding never shifts a gear or changes the ERG target by surprise.
- The shell turns a button press into the bound key on the focused element. A component can take the press first.
- The bindings are app state, not part of the ride, so they are not recorded.

**Controls built for the keys.** Where a native control would trap the arrows, ridrs builds its own: the make in the drivetrain editor is a button that opens a group of toggles, moved with the arrows and closed with Back ([ADR 0138](../decisions/0138-gear-suitability-in-the-drivetrain-editor.md)).

## Measured

- **Ride-path scenarios use the keyboard alone:** the device setup, Back during a ride, the focus staying put when a control disappears, and "Connect does not turn into Remove under the focus" (`tests/features/ui/keyboard-navigation.feature`, `ride-controls-keyboard.feature`).
- **The controller:** the d-pad moves, A activates, B goes back, Z skips a workout step (`workout-skip-step-key.feature`); rebinding, swapping and the buttons that cannot be taken (`controller-bindings.feature`).
- **Modality and spatial navigation** have scenarios of their own (`input-modality-and-navigation.feature`).
- **In the real app,** the debug bridge judges the geometry: cut-off text, overlap, targets under 24 px and contrast ([debugging](../agents/debugging.md)).

## Try It

In the native app, put the mouse away: arrows, Enter and Escape or Backspace for Back, from the Ride screen to a saved ride. With a Zwift Ride paired, use its d-pad and A and B. Settings › Controller rebinds the buttons.

## Further

- Rule 12 in [AGENTS.md](../../AGENTS.md).
- Architecture: [UI and activity](../architecture/ui-and-activity.md), [the design language](../design/unified/README.md).
- Decisions:
  - [ADR 0045](../decisions/0045-keyboard-navigation-tabbable.md): keyboard navigation;
  - [ADR 0080](../decisions/0080-ride-path-and-workbench.md): the ride path and the workbench;
  - [ADR 0098](../decisions/0098-controller-buttons-as-keys.md): controller buttons as keys;
  - [ADR 0107](../decisions/0107-spatial-navigation-modality-and-fullscreen-cursor.md): spatial navigation, modality and the fullscreen cursor.
- Code: `packages/ui-shell/src/keyboard.ts`, `spatial-nav.ts`, `input-modality.ts`, `interaction-style.ts`, `fullscreen-cursor.ts`.
