// SPDX-License-Identifier: AGPL-3.0-or-later

/** The demo landscape's texts in English (ADR 0072): the shape of every language. */
export const en = {
  landscape: 'Landscape',
  /** The instructions of the trainer test course (`cues.ts`). */
  cues: {
    warmUp: 'Warm up easily. Press D for the debug panel: “Shifting” should read “zwift ready”.',
    flat50x17: '50×17, about 120 W, about 85 rpm, steady.',
    flat50x11: 'Shift to 50×11. Hold 150 W to the next instruction, note the cadence.',
    flat50x15: 'Shift to 50×15. Hold 150 W again, note the cadence.',
    spinUpLow: 'Shift to 34×21, pedal easily at about 70 rpm. A sprint follows.',
    sprintLow: 'Now: 5 s all out in 34×21, then ease off.',
    spinUpHigh: 'Shift to 50×11, pedal easily at about 70 rpm. A sprint follows.',
    sprintHigh: 'Now: 5 s all out in 50×11, then ease off.',
    climbAhead: 'Climb ahead (6 %): shift to 34×21.',
    climb: 'Climb at about 200 W, 75–85 rpm.',
    climbShift: 'Shift down 2 sprockets, hold your power.',
    climbShiftBack: 'Shift up 2 sprockets again, hold your power.',
    crest: 'Crest: shift to 50×15 and keep pedalling.',
    descent3Start: 'Descent −3 %: shift to 50×11, settle at 150 W.',
    descent3Top: '50×11: hold 150 W to the next instruction, note the cadence.',
    descent3Mid: 'Shift to 50×15: hold 150 W again, note the cadence.',
    descent3End: 'Shift to 50×11, pedal easily.',
    descent5Push: 'Descent −5 %: 50×11, push hard (about 250 W) and try to accelerate.',
    descent5Shift: 'Shift to 50×12, then back to 50×11, and keep pushing.',
    coastAhead: 'Steep descent ahead: stop pedalling when it starts.',
    coast: 'Stop pedalling. Let it roll (−8 %).',
    resume: 'Pedal again in 50×11 until the chain bites.',
    kickerAhead: 'Kicker ahead (+8 %): stay in your gear and keep pedalling.',
    kicker: 'Keep pedalling; shift down when it gets hard. Note how sudden it is.',
    flatRecover: 'Flat: 50×15, pedal easily at about 150 W.',
    coastDown: 'Stop pedalling. Coast until about 15 km/h.',
    resumeFlat: 'Pedal again in 50×15.',
    lastDescent: 'Descent −5 %: let it roll, do not pedal.',
    lastResume: 'Pedal again in 50×11 until the chain bites.',
    done: 'Test done. Finish the ride and save it.',
  },
  /** The next instruction, announced `metres` ahead. */
  next: (metres: number, what: string) => `In ${metres} m: ${what}`,
};

export type Messages = typeof en;
