// SPDX-License-Identifier: AGPL-3.0-or-later

/** The ride area's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Ride',
  intro: 'Ride freely: worlds, routes and Scenic videos. Pick a route, then Go.',
  filters: 'Filters',
  filter: {
    flat: 'Flat',
    hilly: 'Hilly',
    short: 'Under 45 min',
    favourites: 'Favourites',
    downloaded: 'Downloaded',
  },
  worlds: 'Worlds and routes',
  noWorld: 'No world offers a route.',
  videos: 'Scenic',
  noVideo: 'No video source offers a route.',
  noMatch: 'No route matches the filters.',
  video: 'Video',
  route: 'Route',
  /** A route ridden by its GPX, with videos along stretches of it (ADR 0153). */
  gpxRoute: 'GPX route',
  videosAlong: (count: number, share: number) =>
    count === 0
      ? 'No video yet'
      : `${count} ${count === 1 ? 'video' : 'videos'} · ${share} % with video`,
  /** How many of a GPX route's videos are on the device (ADR 0159). */
  videosLoaded: (loaded: number, total: number) => `${loaded} of ${total} videos loaded`,
  /** Downloads the missing videos of a downloaded GPX route (ADR 0159). */
  online: 'Online',
  cached: 'Fully cached',
  offlineReady: 'Available offline',
  offline: 'Make available offline',
  streamFailed: 'Stream unavailable',
  connecting: 'Connecting…',
  loadVideos: 'Load videos',
  /** Of a GPX route some of whose videos are streamed. */
  streamedVideos: 'Streamed videos need the internet while riding',
  /** Of a video that is streamed. */
  streamed: 'Streamed: needs the internet while riding',
  routeSources: (sources: string) => `Sources of the route: ${sources}`,
  part: (tour: string, part: number) => `${tour}, part ${part}`,
  /** A country of a route's tags, by its English name; others as they are. */
  countries: { France: 'France', Germany: 'Germany' } as Readonly<Record<string, string>>,
  /** A level of a route's tags, by its English name; others as they are. */
  levels: { Easy: 'Easy', Moderate: 'Moderate', Hard: 'Hard' } as Readonly<Record<string, string>>,
  favourite: 'Favourite',
  favouriteOf: (title: string) => `Favourite ${title}`,
  profileOf: (title: string) => `Elevation profile of ${title}`,
  details: (title: string) => `${title} details`,
  distance: 'Distance',
  climb: 'Climb',
  duration: 'Duration',
  level: 'Level',
  go: 'Go',
  download: 'Download',
  downloadOf: (title: string) => `Download ${title}`,
  chooseQuality: 'Choose a quality',
  qualities: 'Qualities',
  recommendedQuality: (label: string) => `Recommended: ${label}`,
  readingQualities: 'Reading the qualities…',
  qualitiesFailed: (reason: string) => `The qualities could not be read: ${reason}`,
  tryAgain: 'Try again',
  cancel: 'Cancel',
  fps: (fps: number) => `${fps} fps`,
  cancelDownload: 'Cancel download',
  cancelDownloadOf: (title: string) => `Cancel download of ${title}`,
  remove: 'Remove from this device',
  notHere: (size: string) => `Not on this device yet: ${size} to download`,
  downloading: (percent: number) => `Downloading: ${percent} %`,
  failed: 'Download failed',
  failedBecause: (reason: string) => `Download failed: ${reason}`,
  importingRoute: 'Importing: it can be ridden once it is on this device',
  importingPercent: (percent: number) => `Importing: ${percent} %`,
  onDevice: 'On this device',
  refinementWaiting: 'In-between frames for slow riding: waiting for their turn',
  refinementRefining: (percent: number) =>
    `Computing in-between frames for slow riding: ${percent} %`,
  refinementDone: 'With in-between frames for slow riding',
  refinementCancelled: 'In-between frames for slow riding: cancelled',
  refinementFailed: (reason: string) => `In-between frames could not be computed: ${reason}`,
  cancelRefinement: 'Cancel in-between frames',
  startRefinement: 'Compute in-between frames',
  importVideo: 'Import video',
  importKind: 'Import',
  importAbout: 'An Incyclist package (.zip or .ride) with video, GPX track and control file',
  importRoute: 'Import GPX route',
  importRouteAbout: 'A GPX file of a route; its elevations give the ride its climbs',
  importing: 'Importing',
  importFailed: 'Import failed',
  importFailedBecause: (reason: string) => `Import failed: ${reason}`,
  profile: 'Profile',
  climbs: 'Climbs',
  gradients: 'Gradients',
  /** A picture made by AI (ADR 0133): on a card, and in the details. */
  aiPictureShort: 'AI picture',
  aiPicture: 'AI-generated picture, not a photo of the route',
  /** The credit of summit names from OpenStreetMap. */
  osmNames: 'Names of summits: © OpenStreetMap contributors, ODbL',
  credits: (author: string, source: string, license: string, url: string) =>
    `By ${author}, ${source}, ${license}. ${url}`,
  /** m along the route as the rider reads it: `14.3`. */
  km: (metres: number) => (metres / 1000).toFixed(1),
  kmAt: (km: string) => `km ${km}`,
  metres: (metres: number) => `${Math.round(metres)} m`,
  /** A categorised climb's name: `HC` or `Cat 1` to `Cat 4` (ADR 0070). */
  category: (category: string) => (category === 'HC' ? 'HC' : `Cat ${category}`),
  /** A climb in the details: `Cat 1: summit 1244 m at km 14.3 · 702 m of climbing over 14.3 km at 4.9 %`. */
  describeClimb: (
    category: string,
    summit: number,
    at: string,
    gain: number,
    length: string,
    grade: number,
  ) =>
    `${category}: summit ${Math.round(summit)} m at km ${at} · ${Math.round(gain)} m of climbing over ${length} km at ${grade.toFixed(1)} %`,
  /** How long a ride takes about: `about 2 h 53 min`, `about 44 min`. */
  about: (minutes: number) =>
    minutes < 60
      ? `about ${minutes} min`
      : `about ${Math.floor(minutes / 60)} h ${minutes % 60} min`,
  /** A download's size: `11.2 GB`, `770 MB`. */
  size: (bytes: number) =>
    bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`,
  /** The gradient bands of the profile, flattest first (`GRADES`). */
  grades: ['below 2 %', '2–4 %', '4–6 %', '6–8 %', '8–10 %', '10 % and more'] as readonly string[],
};

export type Messages = typeof en;
