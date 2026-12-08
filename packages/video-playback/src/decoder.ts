// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FrameDecoder } from './frame-player.ts';
import type { VideoSource } from './video-source.ts';

/** The WebCodecs decoder configuration of a video. */
export const decoderConfig = (video: VideoSource): VideoDecoderConfig => ({
  codec: video.codec,
  codedWidth: video.width,
  codedHeight: video.height,
  ...(video.description ? { description: video.description } : {}),
  optimizeForLatency: true,
});

/** Whether this system decodes `video` with WebCodecs: not without them (the headless scenarios). */
export async function canDecode(video: VideoSource): Promise<boolean> {
  return (
    typeof VideoDecoder !== 'undefined' &&
    (await VideoDecoder.isConfigSupported(decoderConfig(video))).supported === true
  );
}

/** A WebCodecs `VideoDecoder` for the frame player. */
export function webCodecsDecoder(video: VideoSource) {
  return (output: (frame: VideoFrame) => void, error: (error: unknown) => void): FrameDecoder => {
    const decoder = new VideoDecoder({ output, error });
    const open = () => decoder.state !== 'closed';
    return {
      get decodeQueueSize() {
        return decoder.decodeQueueSize;
      },
      configure: () => open() && decoder.configure(decoderConfig(video)),
      decode: ({ data, timestamp, key }) =>
        open() &&
        decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data })),
      flush: () => (decoder.state === 'configured' ? decoder.flush() : Promise.resolve()),
      reset: () => open() && decoder.reset(),
      close: () => open() && decoder.close(),
    };
  };
}
