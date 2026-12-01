<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0130: The Briefing as a Dialog

Status: proposed on 2026-11-30, asked for by the maintainer with a picture of the redesigned briefing. Builds on [ADR 0071](0071-global-screens-in-a-dialog-over-the-page.md) and [ADR 0083](0083-ui-capabilities-with-typed-input.md).

## Decision

- **A page that looks like a dialog.** The shell has one dialog over the page. Were the briefing in it, opening the pairing would replace the briefing and lose the rider's choices. So it stays a page (`screens`) and draws its own dialog. The layout names it in `modals`: the main screen then makes its bar inert, so the focus never goes behind the dialog (AGENTS.md rule 12), and keeps its backdrop. The pairing still opens over the briefing.
- **Route and workout, no bicycle.** Each has one row with its preview. The maintainer removed the bicycle's row: the bicycle is chosen in the garage, before the briefing. The briefing still remembers its name with the last choice. AGENTS.md rule 12 names the garage for choosing the bicycle on the ride path.
- **A profile for a panel.** `ui.route-profile` has a third variant, `panel`: the real elevations fill the container, with a pin on each categorised summit. The workout's chart is `micro`, its height set by `--wc-micro-height`, so it brings no figures of its own.
- **Difficulty.** A workout is rated by its TSS (moderate from 50, hard from 100, extreme from 150), as it sets the effort. Without a workout the route's own level counts, else its km plus a km per 25 m climbed (from 40, 100 and 250). Where nothing is known there is a dash.
- **Only what configures or starts the ride.** Below the summary there is nothing. TSS, the time per zone and the note about a workout and a route of different lengths are gone; TSS and the zones stay in the workout's details. Only a refused start (no FTP, no power zones) is still explained there, as the rider could not start otherwise. The devices and the download stand in the footer.
- **The whole row is pressed.** Each row has one button, Change, whose `::after` covers the row. So a click anywhere in the row is a click on it, and keyboard, controller and assistive technology meet one control. The rows, the items of a selection and Remove draw their own highlight (`data-highlight="delegate"`, ADR 0107): the focus rings the whole row, and a pointer only brightens what is under it, while it is in use. Over a row and Remove it shows the hand, an exception to the app's arrow (`boot.css`).
- **Remove workout.** A button beside Change, above its `::after` and not inside it, so its click never reaches the row. It clears the workout at once through the same path as choosing "No workout", leaves the route alone, and moves the focus to the row's Change.
- **The window sizes the frame, never the content.** The dialog had only a greatest height, so an open list made its panel, and with it the dialog, taller. Now the frame's height comes from the window, and its header, content and footer are grid rows of their own: header and footer have fixed heights, the content takes the rest. The panels and the selections swap in that same place.
- **One selection for routes and workouts.** `SelectionView` takes the place of the panels and the footer. It has a search, filters from the data there is (on this device, difficulty; planned, library, its folders) and rows of one height. The two kinds differ only in their items.
- **A selection is a draft until Confirm.** The draft lives in `SelectionView` alone and is gone with it; Cancel and Back change nothing. Enter on a row selects it and moves the focus to Confirm, so Enter, Enter selects and confirms (AGENTS.md rule 12); a double click does both. While a first answer is missing the button is Back and leaves the briefing, as before. Volt with a check is selected, a brighter panel is hover, cyan is the focus alone.
- **A double click stays with its control.** The views swap in one place, so Start Ride stands where Confirm stood, Back where Cancel stood, and a list where its row was. The dialog gives the later clicks of a double click only to the control the first one hit, so a double click on Confirm never starts the ride.
- **Long lists without a virtualisation library.** The arrows need every row in the document. The rows stay there, `content-visibility` skips painting those out of view, and a row's metrics and preview are made only once it comes near.
- **Credits.** The routes' pictures come with their credits at the end of the list (LICENSING.md, section 6a).
- **Own picture.** The header is a crop of ridrs' own hero picture, so it needs no credits.

## Consequences

- The briefing no longer shows the large, graded route profile or the workout chart whose steps the arrows walk through; both stay in the details.
- Choosing takes one step more: Confirm. The scenarios that choose in the briefing confirm, and check the panels and the devices once the selection is closed.
- `briefing.feature` proves the draft (Confirm, Cancel, Back, double click), the search and the filters, the dialog, the inert bar, Close, the summary following the route with nothing below it, and Remove workout. The start button is now called "Start Ride".
