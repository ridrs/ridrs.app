// SPDX-License-Identifier: AGPL-3.0-or-later
// One YouTube player (youtube-nocookie.com) with a smooth time between polls.
// Trimmed copy of ytPlayer in web/scenic/site/player.js; move both into a shared package once stable.

let apiPromise = null;
export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { apiPromise = null; reject(new Error('YouTube API not reachable')); };
    document.head.append(s);
  });
  return apiPromise;
}

export const YTS = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

export function ytPlayer(host, { videoId, start = 0, pollMs = 250, onReady = () => {}, onState = () => {} }) {
  let alive = true, player = null, timer = null, ready = false, state = YTS.UNSTARTED;
  let last = { s: start, at: performance.now(), playing: false, rate: 1 };
  const poll = () => {
    if (!alive || !player?.getCurrentTime) return;
    state = player.getPlayerState?.() ?? state;
    last = { s: player.getCurrentTime(), at: performance.now(), playing: state === YTS.PLAYING, rate: player.getPlaybackRate?.() || 1 };
  };
  const whenReady = loadYouTubeApi().then((YT) => new Promise((resolve) => {
    if (!alive) return;
    player = new YT.Player(host, {
      host: 'https://www.youtube-nocookie.com', videoId, width: '100%', height: '100%',
      playerVars: { playsinline: 1, rel: 0, start: Math.floor(start), autoplay: 1 },
      events: {
        onReady: () => { ready = true; timer = setInterval(poll, pollMs); poll(); resolve(); onReady(); },
        onStateChange: (e) => { state = e.data; poll(); onState(e.data); },
        onPlaybackRateChange: poll,
      },
    });
  }));
  return {
    ready: whenReady,
    time: () => last.s + (last.playing ? ((performance.now() - last.at) / 1000) * last.rate : 0),
    playing: () => state === YTS.PLAYING,
    seek: (s) => { if (!ready) return; player.seekTo?.(s, true); last = { ...last, s, at: performance.now() }; },
    destroy() { alive = false; clearInterval(timer); try { player?.destroy?.(); } catch { /* gone */ } },
  };
}
