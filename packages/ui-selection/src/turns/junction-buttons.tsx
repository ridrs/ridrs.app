// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiContext } from '@ridrs/ui-sdk';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type JunctionCard, type JunctionChoice, STAY } from './junction-choice.ts';
import { isTurnRoundKey } from './turn-round-key.ts';

interface Messages {
  km(km: string): string;
  junction: string;
  straight: string;
  left: string;
  right: string;
  stay: string;
  turnRound(title: string): string;
}

const TURN_CSS = `
.vw-turns { position: absolute; left: 16px; bottom: 22px; display: flex; align-items: center;
  gap: var(--ridrs-space-2); max-width: calc(100% - 16px - var(--ridrs-ride-controls-right, 272px)); }
.vw-junction { display: flex; align-items: center; gap: var(--ridrs-space-2); min-width: 0; }
.vw-turns button { position: relative; display: grid; place-items: center; flex: none; width: 44px; height: 44px;
  padding: 0; border: 0; border-radius: 50%; cursor: pointer; color: var(--ridrs-text);
  background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge), var(--ridrs-shadow); }
.vw-turns button[aria-pressed="true"] { background: var(--ridrs-accent); color: var(--ridrs-accent-text); }
.vw-turns button:disabled { opacity: 1; cursor: default; }
/* Anchor the bubble to the row so the first arrow never clips it at the left edge. */
.vw-turn-tip { position: absolute; left: 0; bottom: calc(100% + 12px); pointer-events: none;
  display: flex; align-items: center; gap: var(--ridrs-space-2); box-sizing: border-box;
  width: max-content; min-width: 100%; max-width: min(340px, 100vw - 32px); padding: 8px 12px;
  background: var(--ridrs-surface); color: var(--ridrs-text); border-radius: var(--ridrs-radius-sm);
  box-shadow: var(--ridrs-edge), var(--ridrs-shadow); font: 600 var(--ridrs-size-small)/1.3 var(--ridrs-font-text); }
.vw-turn-tip span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vw-turn-tip small { margin-left: auto; white-space: nowrap; color: var(--ridrs-text-muted);
  font: 500 var(--ridrs-size-label) var(--ridrs-font-text); }
.vw-turns button[data-tip]::after { content: ''; position: absolute; bottom: calc(100% + 7px);
  width: 10px; height: 10px; transform: rotate(45deg); background: var(--ridrs-surface); pointer-events: none; }
`;

const paths = {
  left: 'M18 20v-7a5 5 0 0 0-5-5H4m5-5L4 8l5 5',
  straight: 'M12 21V3m-7 7 7-7 7 7',
  right: 'M6 20v-7a5 5 0 0 1 5-5h9m-5-5 5 5-5 5',
  round: 'M18 18V9a6 6 0 0 0-12 0v10m-4-4 4 4 4-4',
};

function Arrow({ side }: { side: keyof typeof paths }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[side]} />
    </svg>
  );
}

function Tip({ name, detail }: { name: string; detail: string }) {
  return (
    <span role="tooltip" className="vw-turn-tip">
      <span>{name}</span>
      <small>{detail}</small>
    </span>
  );
}

interface JunctionProps {
  readonly card: JunctionCard;
  readonly choice: JunctionChoice;
  readonly title: string;
  readonly text: Messages;
  readonly onBack: UiContext['onBack'];
}

export function VideoTurnControls({
  roundTitle,
  onTurn,
  ...props
}: JunctionProps & {
  readonly roundTitle?: string;
  readonly onTurn: () => void;
}) {
  const { card, text } = props;
  if (card.phase === 'none' && roundTitle === undefined) return null;
  return (
    <div className="vw-turns" data-ride-controls="bottom-left">
      <style>{TURN_CSS}</style>
      {roundTitle !== undefined ? (
        <TurnRoundView text={text} title={roundTitle} onTurn={onTurn} />
      ) : null}
      {card.phase !== 'none' ? <JunctionButtons key={card.at} {...props} card={card} /> : null}
    </div>
  );
}

function JunctionButtons({
  card,
  choice,
  title,
  text,
  onBack,
}: JunctionProps & {
  readonly card: Exclude<JunctionCard, { phase: 'none' }>;
}) {
  const group = useRef<HTMLFieldSetElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const [tip, setTip] = useState<string>();
  const choosing = card.phase === 'choosing';
  useLayoutEffect(() => {
    if (!choosing) return;
    const before =
      document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const controls = group.current;
    stay.current?.focus();
    // Initial focus gives the controller a starting point. Only a rider action opens the tip.
    setTip(undefined);
    const stop = onBack(() => {
      choice.dismiss();
      before?.focus();
    });
    return () => {
      stop();
      if (controls?.contains(document.activeElement)) before?.focus();
    };
  }, [choice, choosing, onBack]);

  const select = (way: string) => {
    choice.choose(way);
    setTip(way);
  };
  return (
    <fieldset
      ref={group}
      style={{ border: 0, margin: 0, padding: 0 }}
      className="vw-junction"
      data-testid="junction-card"
      data-phase={card.phase}
      aria-label={text.junction}
    >
      {card.choices.map((way) => {
        const option = card.options.get(way);
        const side = option?.side ?? card.staySide;
        const name = option?.title ?? title;
        const detail = option ? text.km((option.remaining / 1000).toFixed(1)) : text.stay;
        const showTip = choosing && tip === way;
        return (
          <div key={way} className="vw-way">
            <button
              type="button"
              ref={way === STAY ? stay : undefined}
              data-testid={`junction-${way}`}
              data-side={side}
              data-route={name}
              data-tip={showTip || undefined}
              aria-pressed={way === card.chosen}
              aria-label={`${text[side]} · ${name} · ${detail}`}
              disabled={!choosing}
              onFocus={() => select(way)}
              onBlur={() => setTip(undefined)}
              onClick={(event) => {
                event.currentTarget.focus();
                select(way);
              }}
            >
              <Arrow side={side} />
            </button>
            {showTip && <Tip name={name} detail={detail} />}
          </div>
        );
      })}
    </fieldset>
  );
}

/** Only activation or R turns the ride round. Focus reveals the other video's name. */
function TurnRoundView({
  text,
  title,
  onTurn,
}: {
  readonly text: Messages;
  readonly title: string;
  readonly onTurn: () => void;
}) {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTurnRoundKey(event)) return;
      event.preventDefault();
      onTurn();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onTurn]);
  return (
    <>
      <button
        type="button"
        className="vw-round"
        data-testid="turn-round"
        onClick={onTurn}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        data-tip={focused || undefined}
        aria-label={text.turnRound(title)}
        aria-keyshortcuts="R"
      >
        <Arrow side="round" />
      </button>
      {focused && <Tip name={text.turnRound(title)} detail="R" />}
    </>
  );
}
