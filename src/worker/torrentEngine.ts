import { createHash } from "node:crypto";
import { buildMagnet, parseMagnet } from "../torrent/magnet.js";

export interface TorrentStats {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSecond: number;
  uploadSpeedBytesPerSecond: number;
  uploadedBytes: number;
  peers: number;
  etaSeconds?: number;
}

export interface TorrentEngineEvents {
  onDone?: () => void;
  onError?: (message: string) => void;
  onProgress?: (stats: TorrentStats) => void;
}

export interface DownloadEngineInput {
  magnet: string;
  destination: string;
  title: string;
  selectedFiles?: string[];
}

export interface HostEngineInput {
  path: string;
  name: string;
  trackers?: string[];
  private?: boolean;
  comment?: string;
  pieceLength?: number;
}

export interface HostEngineResult {
  infoHash: string;
  magnet: string;
  torrentFilePath?: string;
}

export interface SeedEngineInput {
  magnet: string;
  path?: string;
}

export interface TorrentEngine {
  download(jobId: string, input: DownloadEngineInput, events: TorrentEngineEvents): Promise<void>;
  pause(jobId: string): Promise<void>;
  resume(jobId: string): Promise<void>;
  cancel(jobId: string): Promise<void>;
  seed(seedJobId: string, input: SeedEngineInput, events: TorrentEngineEvents): Promise<void>;
  unseed(seedJobId: string): Promise<void>;
  host(hostedTorrentId: string, input: HostEngineInput): Promise<HostEngineResult>;
  unhost(hostedTorrentId: string): Promise<void>;
  stats(id: string): TorrentStats | undefined;
}

function deterministicHash(value: string): string {
  return createHash("sha1").update(value).digest("hex");
}

function initialStats(): TorrentStats {
  return {
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    speedBytesPerSecond: 0,
    uploadSpeedBytesPerSecond: 0,
    uploadedBytes: 0,
    peers: 0,
  };
}

export class FakeTorrentEngine implements TorrentEngine {
  private readonly events = new Map<string, TorrentEngineEvents>();
  private readonly liveStats = new Map<string, TorrentStats>();

  async download(jobId: string, _input: DownloadEngineInput, events: TorrentEngineEvents): Promise<void> {
    this.events.set(jobId, events);
    this.liveStats.set(jobId, initialStats());
  }

  async pause(jobId: string): Promise<void> {
    const stats = this.liveStats.get(jobId);
    if (stats) stats.speedBytesPerSecond = 0;
  }

  async resume(jobId: string): Promise<void> {
    if (!this.liveStats.has(jobId)) this.liveStats.set(jobId, initialStats());
  }

  async cancel(jobId: string): Promise<void> {
    this.events.delete(jobId);
    this.liveStats.delete(jobId);
  }

  async seed(seedJobId: string, _input: SeedEngineInput, events: TorrentEngineEvents): Promise<void> {
    this.events.set(seedJobId, events);
    this.liveStats.set(seedJobId, { ...initialStats(), progress: 100 });
  }

  async unseed(seedJobId: string): Promise<void> {
    await this.cancel(seedJobId);
  }

  async host(hostedTorrentId: string, input: HostEngineInput): Promise<HostEngineResult> {
    const infoHash = deterministicHash(`${input.path}:${input.name}`);
    this.liveStats.set(hostedTorrentId, { ...initialStats(), progress: 100 });
    return { infoHash, magnet: buildMagnet(infoHash, input.name) };
  }

  async unhost(hostedTorrentId: string): Promise<void> {
    await this.cancel(hostedTorrentId);
  }

  stats(id: string): TorrentStats | undefined {
    const stats = this.liveStats.get(id);
    return stats ? { ...stats } : undefined;
  }

  complete(id: string): void {
    const stats = this.liveStats.get(id) ?? initialStats();
    stats.progress = 100;
    this.liveStats.set(id, stats);
    this.events.get(id)?.onProgress?.({ ...stats });
    this.events.get(id)?.onDone?.();
  }

  fail(id: string, message: string): void {
    this.events.get(id)?.onError?.(message);
  }
}

export function infoHashFromMagnet(magnet: string): string {
  const parsed = parseMagnet(magnet);
  if (!parsed) throw new Error("Invalid magnet URI");
  return parsed.infoHash;
}
