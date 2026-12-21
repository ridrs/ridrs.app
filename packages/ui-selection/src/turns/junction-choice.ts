// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideWorld, RouteJunction, RouteReversal } from '@ridrs/contracts';
import { reversalEntry } from '@ridrs/ride';

/** When the card of a junction shows and when its choice is locked (ADR 0169, T5). */
export const TURNING = Object.freeze({
  /** m ahead of a junction from which its card shows, at the least. */
  showMetres: 300,
  /** s ahead of a junction, at the presented speed, from which its card shows, if that is more. */
  showSeconds: 30,
  /** m ahead of a junction from which the choice holds. */
  lockMetres: 50,
  /** A backward move of a track sample is a new approach. Ignore smaller presentation jitter. */
  rewindMetres: 5,
});

/** A way at a junction onto another route, as the card shows it. */
export interface TurnOption {
  /** The other route's offer. */
  readonly offer: string;
  readonly title: string;
  readonly side: RouteJunction['options'][number]['side'];
  /** m of it left from the junction. */
  readonly remaining: number;
  /** What the turn asks for: the other route's world, joined at its entry. */
  readonly world: RideWorld;
  /** m the route runs, where known: what is left of it after turning round onto it. */
  readonly length?: number;
}

/** Stay on this video, even if its road bends. */
export const STAY = 'stay';

/** A choice on the card: an option's offer, or staying. */
export type Choice = string;

export type JunctionCard =
  | { readonly phase: 'none' }
  | {
      readonly phase: 'choosing' | 'locked';
      /** m along this route of the junction. */
      readonly at: number;
      readonly staySide: TurnOption['side'];
      /** The ways in screen order, left to right, staying among them. */
      readonly choices: readonly Choice[];
      readonly options: ReadonlyMap<string, TurnOption>;
      readonly chosen: Choice;
    };

const ORDER = { left: 0, straight: 1, right: 2 } as const;

/**
 * The card of the next junction ahead and the turn it asks for (ADR 0169): shown from
 * `TURNING.showMetres` m or `showSeconds` s ahead, whichever is more, with the current video chosen;
 * the choice holds from `lockMetres` m ahead; when the rider passes the junction, a choice other
 * than staying is the turn. Only options the `usable` test keeps are shown; a junction without
 * one shows no card. A backward jump starts a new approach.
 */
export class JunctionChoice {
  private junctions: readonly RouteJunction[] = [];
  private usable: (offer: string) => TurnOption | undefined = () => undefined;
  private reversals: readonly RouteReversal[] = [];
  /** Used to distinguish a new approach from a few metres of presentation jitter. */
  private furthest = 0;
  /** m along the route of the junction the rider passed last: those up to it are behind. */
  private passed = Number.NEGATIVE_INFINITY;
  /** The junction the card is of, and what is chosen there. */
  private current: { at: number; chosen: Choice; dismissed: boolean } | undefined;
  private shown: JunctionCard = { phase: 'none' };

  /**
   * The junctions of the route, where it can be turned round onto another (ADR 0170), and the
   * routes that can be turned onto now.
   */
  set(
    junctions: readonly RouteJunction[],
    usable: (offer: string) => TurnOption | undefined,
    reversals: readonly RouteReversal[] = [],
  ): void {
    this.junctions = junctions;
    this.usable = usable;
    this.reversals = reversals;
  }

  /** The route to turn round onto at `distance` m, joined where the rider is (ADR 0170); none where no other runs this road the other way. */
  round(distance: number): RoundOption | undefined {
    return roundAt(this.reversals, this.usable, distance);
  }

  /** The card as it stands. */
  get card(): JunctionCard {
    return this.shown;
  }

  /** The rider chose a way on the card; nothing once the choice holds. */
  choose(choice: Choice): void {
    if (this.current && this.shown.phase === 'choosing') this.current.chosen = choice;
  }

  /** The rider left the card with Back: they stay on this video, and the card goes. */
  dismiss(): void {
    if (this.current && this.shown.phase === 'choosing') {
      this.current.chosen = STAY;
      this.current.dismissed = true;
    }
  }

  /**
   * The card at `distance` m along the route at `speed` m/s, and the turn when the rider just
   * passed a junction with another way chosen.
   */
  update(
    distance: number,
    speed: number,
  ): { card: JunctionCard; turn?: TurnOption & { entry: number }; passed?: true } {
    let turn: (TurnOption & { entry: number }) | undefined;
    let passed = false;
    if (this.furthest - distance >= TURNING.rewindMetres) {
      this.current = undefined;
      this.passed = Number.NEGATIVE_INFINITY;
      this.furthest = distance;
    }
    this.furthest = Math.max(this.furthest, distance);
    if (this.current && distance >= this.current.at) {
      const { at, chosen } = this.current;
      const junction = this.junctions.find((j) => j.at === at);
      const option = chosen === STAY ? undefined : this.usable(chosen);
      const entry = junction?.options.find((o) => o.offer === chosen)?.entry;
      if (option && entry !== undefined) turn = { ...option, entry };
      this.passed = at;
      this.current = undefined;
      if (turn) {
        this.shown = { phase: 'none' };
        return { card: this.shown, turn, passed: true };
      }
      passed = true;
    }
    const showFrom = Math.max(TURNING.showMetres, speed * TURNING.showSeconds);
    // Keep an active choice through changes of speed and readiness of earlier junctions.
    const available = (j: RouteJunction) => j.options.some((o) => this.usable(o.offer));
    const active =
      this.current && this.junctions.find((j) => j.at === this.current?.at && available(j));
    const next =
      active ??
      this.junctions.find(
        (j) => j.at > distance && j.at > this.passed && j.at <= distance + showFrom && available(j),
      );
    const ahead = next ? next.at - distance : Number.POSITIVE_INFINITY;
    const options = new Map<string, TurnOption>();
    for (const option of next?.options ?? []) {
      const usable = this.usable(option.offer);
      // The side and what is left are this junction's.
      if (usable)
        options.set(option.offer, { ...usable, side: option.side, remaining: option.remaining });
    }
    if (!next) {
      this.current = undefined;
      if (this.shown.phase !== 'none') this.shown = { phase: 'none' };
      return { card: this.shown, ...(passed ? { passed: true as const } : {}) };
    }
    if (this.current?.at !== next.at)
      this.current = { at: next.at, chosen: STAY, dismissed: false };
    const current = this.current;
    if (current.chosen !== STAY && !options.has(current.chosen)) current.chosen = STAY;
    const phase = ahead <= TURNING.lockMetres ? 'locked' : 'choosing';
    if (current.dismissed) {
      if (this.shown.phase !== 'none') this.shown = { phase: 'none' };
    } else {
      const staySide = next.staySide;
      const ways = [{ offer: STAY, side: staySide }, ...options.values()];
      ways.sort((a, b) => ORDER[a.side] - ORDER[b.side]);
      const choices = phase === 'locked' ? [current.chosen] : ways.map((way) => way.offer);
      const old = this.shown;
      const same =
        old.phase === phase &&
        old.at === current.at &&
        old.chosen === current.chosen &&
        old.staySide === staySide &&
        old.choices.length === choices.length &&
        choices.every((id, i) => {
          const a = old.options.get(id);
          const b = options.get(id);
          return (
            old.choices[i] === id &&
            a?.title === b?.title &&
            a?.side === b?.side &&
            a?.remaining === b?.remaining
          );
        });
      if (!same)
        this.shown = { phase, at: current.at, staySide, choices, options, chosen: current.chosen };
    }
    return { card: this.shown, ...(passed ? { passed: true as const } : {}) };
  }
}

/** A way to turn round onto, as the world offers it at the rider's place (ADR 0170). */
export interface RoundOption extends TurnOption {
  /** m along the other route where the rider joins it, turning round here. */
  readonly entry: number;
}

/**
 * The route to turn round onto at `distance` m along this one (ADR 0170): of the stretches where
 * another runs this road the other way and is usable, the one with the most of it left; none
 * outside every stretch.
 */
export function roundAt(
  reversals: readonly RouteReversal[],
  usable: (offer: string) => TurnOption | undefined,
  distance: number,
): RoundOption | undefined {
  let best: { option: RoundOption; left: number } | undefined;
  for (const reversal of reversals) {
    const option = usable(reversal.offer);
    if (!option) continue;
    const entry = reversalEntry({ route: reversal.offer, knots: reversal.knots }, distance);
    if (entry === undefined) continue;
    const left = option.length === undefined ? entry : option.length - entry;
    if (!best || left > best.left)
      best = { option: { ...option, side: 'straight', remaining: left, entry }, left };
  }
  return best?.option;
}
