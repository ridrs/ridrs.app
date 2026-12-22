// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { VideoGap } from './gap-hud.tsx';
import type { GodotShown } from './godot-view.ts';
import type { Hint, RouteFrame } from './route-frame.ts';
import type { VideoWindow } from './route-videos.ts';

export interface RouteSurface {
  area: RefObject<HTMLDivElement | null>;
  videoCanvas: RefObject<HTMLCanvasElement | null>;
  turns: RefObject<((distance: number, speed: number, jump: number) => void) | undefined>;
  placed: RefObject<readonly VideoWindow[]>;
  setNative: (open: boolean) => void;
  setFinished: (done: boolean) => void;
  setHintShown: (hint: Hint | undefined) => void;
  setGodot: (view: GodotShown) => void;
  setRiding: (running: boolean) => void;
  setGap: Dispatch<SetStateAction<VideoGap | undefined>>;
  setVideoKey: (key: string | undefined) => void;
}

/** Update React and the debug bridge only when the displayed values change. */
export function createRouteOverlay(surface: RouteSurface, length: number) {
  const { area, setVideoKey, setHintShown, setFinished, setGap } = surface;
  let shownVideo = '';
  let hint = '';
  let active: string | undefined;
  let done = false;

  let previousDistance = Number.NaN;
  return (plan: RouteFrame, gap: VideoGap | undefined) => {
    const { distance } = plan;
    const element = area.current;
    const { now, key, hint: next } = plan;
    if (key !== active) {
      active = key;
      setVideoKey(key);
    }
    const said =
      now.showing === 'video'
        ? `video ${now.window.placed.stretch.offer} ${now.time.toFixed(1)}`
        : 'road';
    if (element && said !== shownVideo) {
      shownVideo = said;
      element.setAttribute('data-showing', now.showing);
      if (now.showing === 'video') {
        element.setAttribute('data-video', now.window.placed.stretch.offer);
        element.setAttribute('data-video-time', now.time.toFixed(1));
      } else {
        element.removeAttribute('data-video');
        element.removeAttribute('data-video-time');
      }
    }

    setGap((prev) =>
      prev?.metres === gap?.metres &&
      prev?.end === gap?.end &&
      prev?.following === gap?.following &&
      !!prev?.skip === !!gap?.skip
        ? prev
        : gap,
    );
    const nextSaid = next ? `${next.kind} ${next.kind === 'next' ? next.km : ''}` : '';
    if (nextSaid !== hint) {
      hint = nextSaid;
      setHintShown(next);
    }

    if (distance !== previousDistance) {
      previousDistance = distance;
      element?.setAttribute('data-distance', distance.toFixed(2));
    }
    if (!done && distance >= length) {
      done = true;
      setFinished(true);
    }
  };
}
