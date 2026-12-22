// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The demo landscape's texts in German (ADR 0072). */
export const de: Messages = {
  landscape: 'Landschaft',
  cues: {
    warmUp:
      'Locker einfahren. Taste D öffnet die Debug-Anzeige: „Shifting“ sollte „zwift ready“ zeigen.',
    flat50x17: '50×17, etwa 120 W, etwa 85 rpm, gleichmäßig.',
    flat50x11: 'Auf 50×11 schalten. 150 W bis zur nächsten Anweisung halten, Kadenz merken.',
    flat50x15: 'Auf 50×15 schalten. Wieder 150 W halten, Kadenz merken.',
    spinUpLow: 'Auf 34×21 schalten, locker mit etwa 70 rpm treten. Gleich kommt ein Antritt.',
    sprintLow: 'Jetzt: 5 s voll antreten im 34×21, dann locker.',
    spinUpHigh: 'Auf 50×11 schalten, locker mit etwa 70 rpm treten. Gleich kommt ein Antritt.',
    sprintHigh: 'Jetzt: 5 s voll antreten im 50×11, dann locker.',
    climbAhead: 'Gleich Anstieg (6 %): auf 34×21 schalten.',
    climb: 'Klettern mit etwa 200 W, 75–85 rpm.',
    climbShift: 'Um 2 Ritzel herunterschalten, Leistung halten.',
    climbShiftBack: 'Wieder 2 Ritzel hochschalten, Leistung halten.',
    crest: 'Kuppe: auf 50×15 schalten und weitertreten.',
    descent3Start: 'Abfahrt −3 %: auf 50×11 schalten, auf 150 W einpendeln.',
    descent3Top: '50×11: 150 W bis zur nächsten Anweisung halten, Kadenz merken.',
    descent3Mid: 'Auf 50×15 schalten: wieder 150 W halten, Kadenz merken.',
    descent3End: 'Auf 50×11 schalten, locker treten.',
    descent5Push:
      'Abfahrt −5 %: 50×11, kräftig drücken (etwa 250 W) und versuchen zu beschleunigen.',
    descent5Shift: 'Auf 50×12 schalten, dann zurück auf 50×11, und weiter drücken.',
    coastAhead: 'Gleich steile Abfahrt: Treten einstellen, sobald sie beginnt.',
    coast: 'Nicht mehr treten. Rollen lassen (−8 %).',
    resume: 'Im 50×11 wieder antreten, bis die Kette greift.',
    kickerAhead: 'Gleich Rampe (+8 %): im Gang bleiben und weitertreten.',
    kicker: 'Weitertreten; herunterschalten, wenn es schwer wird. Darauf achten, wie plötzlich.',
    flatRecover: 'Flach: 50×15, locker mit etwa 150 W.',
    coastDown: 'Nicht mehr treten. Ausrollen bis etwa 15 km/h.',
    resumeFlat: 'Wieder treten im 50×15.',
    lastDescent: 'Abfahrt −5 %: rollen lassen, nicht treten.',
    lastResume: 'Im 50×11 wieder antreten, bis die Kette greift.',
    done: 'Test fertig. Fahrt beenden und speichern.',
  },
  next: (metres: number, what: string) => `In ${metres} m: ${what}`,
};
