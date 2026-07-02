import WebTorrent, { type Torrent } from "webtorrent";
import type {
  DownloadEngineInput,
  HostEngineInput,
  HostEngineResult,
  SeedEngineInput,
  TorrentEngine,
  TorrentEngineEvents,
  TorrentStats,
} from "./torrentEngine.js";

interface LiveTorrent {
  torrent: Torrent;
  input: DownloadEngineInput | SeedEngineInput;
  events: TorrentEngineEvents;
  poll: ReturnType<typeof setInterval>;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stats(torrent: Torrent): TorrentStats {
  return {
    progress: Math.round(torrent.progress * 100),
    downloadedBytes: torrent.downloaded,
    totalBytes: torrent.length,
    speedBytesPerSecond: torrent.downloadSpeed,
    uploadSpeedBytesPerSecond: torrent.uploadSpeed,
    uploadedBytes: torrent.uploaded,
    peers: torrent.numPeers,
    etaSeconds:
      Number.isFinite(torrent.timeRemaining) && torrent.timeRemaining > 0
        ? Math.round(torrent.timeRemaining / 1000)
        : undefined,
  };
}

export class WebTorrentEngine implements TorrentEngine {
  private readonly client: WebTorrent;
  private readonly live = new Map<string, LiveTorrent>();

  constructor(client = new WebTorrent()) {
    this.client = client;
    this.client.on("error", () => {});
  }

  async download(jobId: string, input: DownloadEngineInput, events: TorrentEngineEvents): Promise<void> {
    this.replace(jobId);
    const torrent = this.client.add(input.magnet, { path: input.destination });
    this.attach(jobId, torrent, input, events);
    torrent.once("metadata", () => {
      if (!input.selectedFiles?.length) return;
      const selected = new Set(input.selectedFiles.map((file) => file.replace(/\\/g, "/")));
      for (const file of torrent.files ?? []) {
        const path = file.path.replace(/\\/g, "/");
        if (selected.has(path)) file.select?.();
        else file.deselect?.();
      }
    });
  }

  async pause(jobId: string): Promise<void> {
    const live = this.live.get(jobId);
    live?.torrent.pause?.();
    if (live) clearInterval(live.poll);
  }

  async resume(jobId: string): Promise<void> {
    const live = this.live.get(jobId);
    if (!live) return;
    live.torrent.resume?.();
    if (!this.live.has(jobId)) return;
    const poll = this.startPolling(live.torrent, live.events);
    this.live.set(jobId, { ...live, poll });
  }

  async cancel(jobId: string): Promise<void> {
    this.replace(jobId);
  }

  async seed(seedJobId: string, input: SeedEngineInput, events: TorrentEngineEvents): Promise<void> {
    this.replace(seedJobId);
    const torrent = this.client.add(input.magnet, { path: input.path });
    this.attach(seedJobId, torrent, input, events);
  }

  async unseed(seedJobId: string): Promise<void> {
    this.replace(seedJobId);
  }

  async host(hostedTorrentId: string, input: HostEngineInput): Promise<HostEngineResult> {
    this.replace(hostedTorrentId);
    return await new Promise((resolve, reject) => {
      let settled = false;
      const torrent = this.client.seed(
        input.path,
        {
          name: input.name,
          announce: input.trackers,
          private: input.private,
          comment: input.comment,
          pieceLength: input.pieceLength,
        },
        (seeded) => {
          settled = true;
          this.attach(hostedTorrentId, seeded, { magnet: seeded.magnetURI, path: input.path }, {});
          resolve({ infoHash: seeded.infoHash, magnet: seeded.magnetURI });
        },
      );
      torrent.once("error", (error) => {
        if (!settled) reject(error);
      });
    });
  }

  async unhost(hostedTorrentId: string): Promise<void> {
    this.replace(hostedTorrentId);
  }

  stats(id: string): TorrentStats | undefined {
    const torrent = this.live.get(id)?.torrent;
    return torrent ? stats(torrent) : undefined;
  }

  destroy(): void {
    for (const id of [...this.live.keys()]) this.replace(id);
    this.client.destroy();
  }

  private attach(
    id: string,
    torrent: Torrent,
    input: DownloadEngineInput | SeedEngineInput,
    events: TorrentEngineEvents,
  ): void {
    const poll = this.startPolling(torrent, events);
    this.live.set(id, { torrent, input, events, poll });
    torrent.once("done", () => events.onDone?.());
    torrent.once("error", (error) => {
      events.onError?.(message(error));
      this.replace(id);
    });
  }

  private startPolling(torrent: Torrent, events: TorrentEngineEvents): ReturnType<typeof setInterval> {
    const poll = setInterval(() => events.onProgress?.(stats(torrent)), 500);
    poll.unref();
    return poll;
  }

  private replace(id: string): void {
    const existing = this.live.get(id);
    this.live.delete(id);
    if (!existing) return;
    clearInterval(existing.poll);
    try {
      existing.torrent.destroy();
    } catch {}
  }
}
