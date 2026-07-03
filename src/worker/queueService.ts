import { randomUUID } from "node:crypto";
import type { DownloadJob, HostedTorrent, SeedJob } from "../domain/types.js";
import { buildMagnet, parseMagnet } from "../torrent/magnet.js";
import { MemoryQueueStore, type QueueStore } from "./queueStore.js";
import type { HostEngineInput, TorrentEngine, TorrentStats } from "./torrentEngine.js";

export interface QueueServiceConfig {
  engine: TorrentEngine;
  defaultDownloadDir: string;
  store?: QueueStore;
}

export interface DownloadInput {
  magnet: string;
  title?: string;
  destination?: string;
  selectedFiles?: string[];
  labels?: string[];
  seedAfterComplete?: boolean;
}

export interface HostInput extends HostEngineInput {
  seedImmediately?: boolean;
}

export interface SeedInput {
  magnet: string;
  title?: string;
  path?: string;
}

export class QueueService {
  private readonly engine: TorrentEngine;
  private readonly defaultDownloadDir: string;
  private readonly store: QueueStore;
  private readonly jobs = new Map<string, DownloadJob>();
  private readonly seedJobs = new Map<string, SeedJob>();
  private readonly hosted = new Map<string, HostedTorrent>();

  constructor(config: QueueServiceConfig) {
    this.engine = config.engine;
    this.defaultDownloadDir = config.defaultDownloadDir;
    this.store = config.store ?? new MemoryQueueStore();
    const state = this.store.load();
    for (const raw of state.jobs) {
      const job: DownloadJob = { ...raw, executionMode: "local", locality: "local" };
      if (job.status === "downloading") {
        job.status = "paused";
        job.speedBytesPerSecond = 0;
        job.uploadSpeedBytesPerSecond = 0;
        job.error = "Torrential restarted; resume this job to continue.";
      }
      this.jobs.set(job.jobId, job);
    }
    for (const raw of state.seeds) {
      this.seedJobs.set(raw.seedJobId, { ...raw, executionMode: "local", locality: "local" });
    }
    for (const raw of state.hosted) {
      this.hosted.set(raw.hostedTorrentId, {
        ...raw,
        status: raw.status ?? "hosted",
        executionMode: "local",
        locality: "local",
        seedImmediately: raw.seedImmediately ?? true,
        updatedAt: raw.updatedAt ?? raw.createdAt,
      });
    }
  }

  defaultDestination(): string {
    return this.defaultDownloadDir;
  }

  async download(input: DownloadInput): Promise<DownloadJob> {
    const parsed = parseMagnet(input.magnet);
    if (!parsed) throw new Error("Invalid magnet URI");

    const now = new Date().toISOString();
    const job: DownloadJob = {
      jobId: `job_${randomUUID()}`,
      title: input.title ?? parsed.name,
      magnet: input.magnet,
      infoHash: parsed.infoHash,
      destination: input.destination ?? this.defaultDownloadDir,
      executionMode: "local",
      locality: "local",
      status: "downloading",
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      speedBytesPerSecond: 0,
      uploadSpeedBytesPerSecond: 0,
      peers: 0,
      selectedFiles: input.selectedFiles,
      labels: input.labels ?? [],
      seedAfterComplete: input.seedAfterComplete ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.jobId, job);
    this.persist();

    await this.engine.download(
      job.jobId,
      {
        magnet: job.magnet,
        title: job.title,
        destination: job.destination,
        selectedFiles: job.selectedFiles,
      },
      {
        onProgress: (stats) => this.applyStats(job.jobId, stats),
        onDone: () => this.complete(job.jobId),
        onError: (message) => this.fail(job.jobId, message),
      },
    );

    return { ...job };
  }

  status(jobId: string): DownloadJob | undefined {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : undefined;
  }

  jobsList(): DownloadJob[] {
    return [...this.jobs.values()].map((job) => ({ ...job }));
  }

  seeds(): SeedJob[] {
    return [...this.seedJobs.values()].map((seed) => ({ ...seed }));
  }

  hostedList(): HostedTorrent[] {
    return [...this.hosted.values()].map((torrent) => ({ ...torrent }));
  }

  hostedStatus(hostedTorrentId: string): HostedTorrent | undefined {
    const hosted = this.hosted.get(hostedTorrentId);
    return hosted ? { ...hosted } : undefined;
  }

  async pause(jobId: string): Promise<DownloadJob> {
    const job = this.requireJob(jobId);
    job.status = "paused";
    job.speedBytesPerSecond = 0;
    job.updatedAt = new Date().toISOString();
    await this.engine.pause(jobId);
    this.persist();
    return { ...job };
  }

  async resume(jobId: string): Promise<DownloadJob> {
    const job = this.requireJob(jobId);
    job.status = "downloading";
    job.updatedAt = new Date().toISOString();
    await this.engine.resume(jobId);
    this.persist();
    return { ...job };
  }

  async cancel(jobId: string): Promise<DownloadJob> {
    const job = this.requireJob(jobId);
    job.status = "cancelled";
    job.updatedAt = new Date().toISOString();
    await this.engine.cancel(jobId);
    this.persist();
    return { ...job };
  }

  async retry(jobId: string): Promise<DownloadJob> {
    const job = this.requireJob(jobId);
    if (job.status !== "failed") throw new Error("Only failed jobs can be retried");
    job.status = "downloading";
    job.error = undefined;
    job.updatedAt = new Date().toISOString();
    await this.engine.download(
      job.jobId,
      { magnet: job.magnet, title: job.title, destination: job.destination },
      {
        onProgress: (stats) => this.applyStats(job.jobId, stats),
        onDone: () => this.complete(job.jobId),
        onError: (message) => this.fail(job.jobId, message),
      },
    );
    this.persist();
    return { ...job };
  }

  async host(input: HostInput): Promise<HostedTorrent> {
    const hostedTorrentId = `hosted_${randomUUID()}`;
    const now = new Date().toISOString();
    const result = await this.engine.host(hostedTorrentId, input);
    const hosted: HostedTorrent = {
      hostedTorrentId,
      infoHash: result.infoHash,
      name: input.name,
      path: input.path,
      magnet: result.magnet,
      status: "hosted",
      executionMode: "local",
      locality: "local",
      trackers: input.trackers,
      private: input.private,
      comment: input.comment,
      pieceLength: input.pieceLength,
      seedImmediately: input.seedImmediately ?? true,
      torrentFilePath: result.torrentFilePath,
      createdAt: now,
      updatedAt: now,
    };
    this.hosted.set(hostedTorrentId, hosted);
    this.persist();

    if (hosted.seedImmediately) {
      const seed = await this.seed({ magnet: result.magnet, title: hosted.name, path: hosted.path });
      hosted.seedJobId = seed.seedJobId;
      this.persist();
    }

    return { ...hosted };
  }

  async unhost(hostedTorrentId: string): Promise<HostedTorrent> {
    const hosted = this.requireHosted(hostedTorrentId);
    const now = new Date().toISOString();
    hosted.status = "paused";
    hosted.updatedAt = now;
    await this.engine.unhost(hosted.hostedTorrentId);
    if (hosted.seedJobId) {
      const seed = this.seedJobs.get(hosted.seedJobId);
      if (seed) {
        seed.status = "paused";
        seed.updatedAt = now;
        await this.engine.unseed(seed.seedJobId);
      }
    }
    this.persist();
    return { ...hosted };
  }

  async seed(input: SeedInput): Promise<SeedJob> {
    const parsed = parseMagnet(input.magnet);
    if (!parsed) throw new Error("Invalid magnet URI");

    const now = new Date().toISOString();
    const seed: SeedJob = {
      seedJobId: `seed_${randomUUID()}`,
      infoHash: parsed.infoHash,
      title: input.title ?? parsed.name,
      magnet: input.magnet,
      path: input.path,
      executionMode: "local",
      locality: "local",
      status: "seeding",
      uploadedBytes: 0,
      uploadSpeedBytesPerSecond: 0,
      peers: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.seedJobs.set(seed.seedJobId, seed);
    this.persist();
    await this.engine.seed(seed.seedJobId, { magnet: seed.magnet, path: seed.path }, {});
    return { ...seed };
  }

  async unseed(seedJobId: string): Promise<SeedJob> {
    const seed = this.seedJobs.get(seedJobId);
    if (!seed) throw new Error(`Unknown seed job: ${seedJobId}`);
    seed.status = "paused";
    seed.updatedAt = new Date().toISOString();
    await this.engine.unseed(seedJobId);
    const hosted = [...this.hosted.values()].find((torrent) => torrent.seedJobId === seedJobId);
    if (hosted) {
      hosted.status = "paused";
      hosted.updatedAt = seed.updatedAt;
      await this.engine.unhost(hosted.hostedTorrentId);
    }
    this.persist();
    return { ...seed };
  }

  private requireJob(jobId: string): DownloadJob {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Unknown download job: ${jobId}`);
    return job;
  }

  private requireHosted(hostedTorrentId: string): HostedTorrent {
    const hosted = this.hosted.get(hostedTorrentId);
    if (!hosted) throw new Error(`Unknown hosted torrent: ${hostedTorrentId}`);
    return hosted;
  }

  private applyStats(jobId: string, stats: TorrentStats): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.progress = stats.progress;
    job.downloadedBytes = stats.downloadedBytes;
    job.totalBytes = stats.totalBytes;
    job.speedBytesPerSecond = stats.speedBytesPerSecond;
    job.uploadSpeedBytesPerSecond = stats.uploadSpeedBytesPerSecond;
    job.peers = stats.peers;
    job.etaSeconds = stats.etaSeconds;
    job.updatedAt = new Date().toISOString();
    this.persist();
  }

  private complete(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.status = "completed";
    job.progress = 100;
    job.updatedAt = new Date().toISOString();
    this.seedCompletedJob(job);
    this.persist();
  }

  private seedCompletedJob(job: DownloadJob): void {
    if (!job.seedAfterComplete) return;
    const alreadySeeded = [...this.seedJobs.values()].some((seed) => seed.infoHash === job.infoHash && seed.path === job.destination);
    if (alreadySeeded) return;
    const now = new Date().toISOString();
    const seed: SeedJob = {
      seedJobId: `seed_${randomUUID()}`,
      infoHash: job.infoHash,
      title: job.title,
      magnet: buildMagnet(job.infoHash, job.title),
      path: job.destination,
      executionMode: "local",
      locality: "local",
      status: "seeding",
      uploadedBytes: 0,
      uploadSpeedBytesPerSecond: 0,
      peers: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.seedJobs.set(seed.seedJobId, seed);
  }

  private fail(jobId: string, message: string): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.status = "failed";
    job.error = message;
    job.updatedAt = new Date().toISOString();
    this.persist();
  }

  private persist(): void {
    this.store.save({
      jobs: this.jobsList(),
      seeds: this.seeds(),
      hosted: this.hostedList(),
    });
  }
}
