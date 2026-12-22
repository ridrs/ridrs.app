// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  DataArchive,
  DataFetch,
  DataPicture,
  MediaFiles,
  RouteOffer,
  RoutePictures,
} from '@ridrs/contracts';
import {
  besideControl,
  entryNamed,
  entryUrls,
  findControl,
  makeTile,
  moveToControlFile,
  RIDE_PACKAGE,
  routePicture,
  TILE_FILE,
} from '@ridrs/ride';

export type Availability = RouteOffer['availability'];

/** A route's package as far as its download is concerned. */
export interface Downloadable {
  /** The offer's id, `<pluginId>/<route>`: also its folder below `videos/` in the media storage. */
  readonly id: string;
  readonly url: string;
  readonly size: number;
  readonly etag?: string;
  /**
   * The catalog's files that improve the route's package (ADR 0094), by their paths in its folder:
   * their sizes and hashes, and the URLs ridrs Scenic serves them at.
   */
  readonly overlay?: readonly {
    readonly path: string;
    readonly size: number;
    readonly sha256: string;
    readonly url: string;
  }[];
  /**
   * The media folder where a former source kept this route's download: moved to the route's own
   * folder when that has none, so that the rider need not download it again.
   */
  readonly former?: string;
}

/** The hashes of the overlay files copied into a route's folder, by their paths: hidden, no entry. */
const OVERLAY_FILE = '.overlay.json';

/** What downloading takes; a missing part makes every download fail with a reason. */
export interface DownloadServices {
  readonly media?: MediaFiles;
  readonly fetch?: DataFetch;
  /** Unpacks a package whose video is compressed. */
  readonly archive?: DataArchive;
  /** Makes a route's small picture; without it a card shows the full one. */
  readonly picture?: DataPicture;
}

const folderOf = (id: string) => `videos/${id}`;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The downloads of the packages of one source: which route is on the device, which is on its way
 * and which failed. A route needs its download first (docs/ideas/video-sources.md): `data.fetch` brings the
 * package into the media storage, and it becomes the route's folder `videos/<offer id>/` (ADR
 * 0094): kept as `route.ride` where its video is stored, unpacked there otherwise. Nothing is
 * renamed. `changed` is called with the route's id after every change of its state (ADR 0068: one
 * offer at a time).
 */
export class VideoDownloads {
  private routes: readonly Downloadable[];
  private connected = false;
  private readonly states = new Map<string, Availability>();
  /** The pictures of the routes on the device. */
  private readonly pictures = new Map<string, RoutePictures>();
  /** The downloads on their way, to cancel them. */
  private readonly running = new Map<string, AbortController>();
  private services: DownloadServices = {};

  constructor(
    routes: readonly Downloadable[],
    private readonly changed: (id: string) => void,
  ) {
    this.routes = routes;
  }

  /** Connects the services and finds the routes already on the device. */
  async connect(services: DownloadServices): Promise<void> {
    this.services = services;
    this.connected = true;
    await this.discover(this.routes);
  }

  /**
   * The routes of a new catalog. Once connected, finds those new to it on the device; a route on
   * its way or on the device keeps its state.
   */
  async setRoutes(routes: readonly Downloadable[]): Promise<void> {
    const known = new Set(this.routes.map((route) => route.id));
    this.routes = routes;
    if (!this.connected) return;
    await this.discover(routes.filter((route) => !known.has(route.id)));
  }

  private async discover(routes: readonly Downloadable[]): Promise<void> {
    if (!routes.length) return;
    const active = await this.services.fetch?.active?.().catch(() => undefined);
    // Take over all live transfers before scanning the folders. A slow download must not
    // hold up the catalog, and only its current page may import the finished package.
    for (const route of routes) {
      const attach = active?.get(`${folderOf(route.id)}.zip`);
      if (attach) void this.fetch(route.id, attach);
    }
    for (const route of routes) {
      if (!active?.has(`${folderOf(route.id)}.zip`)) await this.findOnDevice(route);
    }
  }

  /**
   * A route already on the device: in its own folder, or in the folder of a former source, moved
   * into its own (`former`).
   */
  private async findOnDevice(route: Downloadable): Promise<void> {
    const { media } = this.services;
    if (!media) return;
    const folder = folderOf(route.id);
    if (
      route.former &&
      !(await media.exists(folder).catch(() => true)) &&
      (await media.exists(route.former).catch(() => false))
    ) {
      await media.move(route.former, folder).catch(() => undefined);
    }
    // A route downloaded before ADR 0094 gets its control file; one without is a broken route
    // and can be downloaded again.
    await moveToControlFile(media, folder).catch(() => false);
    if (!(await this.ready(media, route.id).catch(() => undefined))) return;
    // A route downloaded before the catalog changed gets its current overlay; its offer then
    // names the overlay's files too.
    await this.improve(media, route).catch(() => undefined);
    const ready = await this.ready(media, route.id).catch(() => undefined);
    if (ready) {
      this.set(route.id, ready);
    }
  }

  /** The pictures of a route on the device, where it has them; none for one to download. */
  picturesOf(id: string): RoutePictures {
    return this.pictures.get(id) ?? {};
  }

  availability(id: string): Availability {
    const route = this.routes.find((candidate) => candidate.id === id);
    return this.states.get(id) ?? { state: 'fetchable', size: route?.size ?? 1 };
  }

  /** Why a download of the route cannot start now; none when it can (or needs none). */
  refusal(id: string): string | undefined {
    const route = this.routes.find((candidate) => candidate.id === id);
    if (!route) {
      return `There is no route "${id}"`;
    }
    const { media, fetch } = this.services;
    if (!media || !fetch) {
      return 'This app cannot download routes yet';
    }
    return undefined;
  }

  /** Downloads a route that is not on the device and not on its way; resolves when done or failed. */
  async fetch(id: string, attach?: DataFetch['fetch']): Promise<void> {
    const route = this.routes.find((candidate) => candidate.id === id);
    const state = this.availability(id).state;
    if (!route || state === 'ready' || state === 'fetching' || state === 'importing') {
      return;
    }
    this.set(id, { state: 'fetching', received: 0, size: route.size });
    const controller = new AbortController();
    this.running.set(id, controller);
    try {
      const { media, fetch } = this.services;
      if (!media || !fetch) {
        throw new Error('This app cannot download routes yet');
      }
      const pack = `${folderOf(route.id)}.zip`;
      let percent = 0;
      const transfer = attach ?? fetch.fetch.bind(fetch);
      await transfer(
        { url: route.url, target: pack, expected: { size: route.size, etag: route.etag } },
        (progress) => {
          const size = progress.size ?? route.size;
          const now = Math.floor((progress.received / size) * 100);
          if (now !== percent && !controller.signal.aborted) {
            percent = now;
            this.set(id, { state: 'fetching', received: Math.min(progress.received, size), size });
          }
        },
        controller.signal,
      );
      if (controller.signal.aborted) {
        // Cancelled as the last bytes arrived: the package goes, the route was not imported.
        await media.remove(pack);
        throw controller.signal.reason;
      }
      const folder = folderOf(route.id);
      await media.remove(folder);
      let ready: Availability | undefined;
      try {
        await this.store(media, id, pack);
        // The catalog's overlay and the small picture improve the route; without them it still plays.
        await this.improve(media, route).catch(() => undefined);
        ready = await this.ready(media, id);
        if (!ready) {
          throw new Error(
            'The downloaded package has no control file that names its video and track',
          );
        }
      } catch (error) {
        await media.remove(folder);
        await media.remove(pack);
        throw error;
      }
      this.set(id, ready);
    } catch (error) {
      if (controller.signal.aborted) {
        // Cancelled: as before the download; the part stays, a new download goes on from it.
        this.states.delete(id);
        this.changed(id);
        return;
      }
      this.set(id, { state: 'failed', reason: reasonOf(error), size: route.size });
    } finally {
      this.running.delete(id);
    }
  }

  /**
   * Makes the downloaded package `pack` the route's folder: moved in as `route.ride`, and where its
   * video is not stored, unpacked beside it and removed, its progress the offer's (ADR 0094).
   */
  private async store(media: MediaFiles, id: string, pack: string): Promise<void> {
    const folder = folderOf(id);
    const ride = `${folder}/${RIDE_PACKAGE}`;
    await media.move(pack, ride);
    const entries = await media.entries(folder);
    const paths = entries.map((entry) => entry.path);
    const found = await findControl(paths, (path) => media.read(`${folder}/${path}`));
    if (!found) return;
    const video = entryNamed(paths, besideControl(found.path, found.control.video));
    if (entries.find((entry) => entry.path === video)?.stored !== false) return;
    const { archive } = this.services;
    if (!archive) throw new Error('This app cannot unpack the package: its video is compressed');
    let percent = -1;
    this.set(id, { state: 'importing' });
    await archive.extract(ride, folder, ({ received, size }) => {
      const now = size ? Math.floor((received / size) * 100) : 0;
      if (now > percent) {
        percent = now;
        this.set(id, { state: 'importing', progress: Math.min(now, 100) / 100 });
      }
    });
    await media.remove(ride);
  }

  /**
   * Cancels the download of a route on its way; it can be downloaded again. Nothing else changes.
   * A downloaded package being unpacked (`importing`) is no longer on its way: it is done in
   * seconds and goes on.
   */
  cancel(id: string): void {
    if (this.availability(id).state !== 'fetching') return;
    this.running.get(id)?.abort(new Error('The download was cancelled'));
  }

  /** Removes a downloaded route from the device; it can be downloaded again. */
  async remove(id: string): Promise<void> {
    const { media } = this.services;
    if (!media || this.availability(id).state !== 'ready') {
      return;
    }
    await media.remove(folderOf(id));
    this.states.delete(id);
    this.pictures.delete(id);
    this.changed(id);
  }

  /**
   * A route on the device, with the URL of each of its entries as the media storage makes them
   * (ADR 0094); none when its folder holds no control file naming a video and a track it holds.
   */
  /**
   * Fetches the catalog's overlay files the route's folder lacks or has older (by their hashes)
   * from ridrs Scenic and removes those the catalog dropped; then finds the route's picture and
   * makes its small one where it has none, or anew after its overlay changed (ADR 0094). Without
   * `data.fetch` the folder keeps the overlay it has.
   */
  private async improve(media: MediaFiles, route: Downloadable): Promise<void> {
    const folder = folderOf(route.id);
    let copied: Record<string, string> = {};
    try {
      copied = JSON.parse(new TextDecoder().decode(await media.read(`${folder}/${OVERLAY_FILE}`)));
    } catch {
      // No overlay copied yet.
    }
    const overlay = route.overlay ?? [];
    let changed = false;
    const { fetch } = this.services;
    for (const file of overlay) {
      if (copied[file.path] === file.sha256 || !fetch) continue;
      const target = `${folder}/${file.path}`;
      await media.remove(target);
      await fetch.fetch({ url: file.url, target, expected: { size: file.size } });
      copied[file.path] = file.sha256;
      changed = true;
    }
    for (const path of Object.keys(copied)) {
      if (overlay.some((file) => file.path === path)) continue;
      await media.remove(`${folder}/${path}`);
      changed = true;
    }
    if (changed || Object.keys(copied).length !== overlay.length) {
      const hashes = Object.fromEntries(
        overlay
          .filter((file) => copied[file.path] === file.sha256)
          .map((file) => [file.path, file.sha256]),
      );
      await media.write(
        `${folder}/${OVERLAY_FILE}`,
        new TextEncoder().encode(`${JSON.stringify(hashes)}\n`),
      );
    }
    const picture = await routePicture(media, folder);
    if (!picture) {
      this.pictures.delete(route.id);
      return;
    }
    const tile = await makeTile(media, this.services.picture, folder, picture, changed).catch(
      () => false,
    );
    this.pictures.set(route.id, {
      thumbnail: media.url(`${folder}/${picture}`),
      ...(tile ? { tile: media.url(`${folder}/${TILE_FILE}`) } : {}),
    });
  }

  /** Reads the files of a route on the device anew (ADR 0110): after its refinement added some. */
  async refresh(id: string): Promise<void> {
    const { media } = this.services;
    if (!media || this.availability(id).state !== 'ready') return;
    const found = await this.ready(media, id);
    if (found) this.set(id, found);
  }

  private async ready(media: MediaFiles, id: string): Promise<Availability | undefined> {
    const folder = folderOf(id);
    const entries = await media.entries(folder);
    const paths = entries.map((entry) => entry.path);
    if (!(await findControl(paths, (path) => media.read(`${folder}/${path}`)))) {
      return undefined;
    }
    return { state: 'ready', files: entryUrls(media, folder, entries), removable: true };
  }

  private set(id: string, availability: Availability): void {
    this.states.set(id, availability);
    this.changed(id);
  }
}
