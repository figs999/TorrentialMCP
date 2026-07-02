import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QueueService } from "../src/worker/queueService";
import { JsonQueueStore, MemoryQueueStore } from "../src/worker/queueStore";
import { FakeTorrentEngine } from "../src/worker/torrentEngine";

describe("QueueService", () => {
  it("starts, pauses, resumes, and completes a download job", async () => {
    const engine = new FakeTorrentEngine();
    const queue = new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" });

    const job = await queue.download({
      magnet: "magnet:?xt=urn:btih:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&dn=Example",
      title: "Example",
      seedAfterComplete: true,
    });

    expect(job).toMatchObject({ status: "downloading", executionMode: "local", locality: "local" });

    await queue.pause(job.jobId);
    expect(queue.status(job.jobId)?.status).toBe("paused");

    await queue.resume(job.jobId);
    engine.complete(job.jobId);

    const completed = queue.status(job.jobId);
    expect(completed?.status).toBe("completed");
    expect(queue.seeds()).toHaveLength(1);
  });

  it("hosts a local path and exposes a seed job", async () => {
    const engine = new FakeTorrentEngine();
    const queue = new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" });

    const hosted = await queue.host({
      path: "C:/tmp/torrential/my-dataset",
      name: "my-dataset",
      seedImmediately: true,
    });

    expect(hosted).toMatchObject({ status: "hosted", executionMode: "local", locality: "local" });
    expect(hosted.infoHash).toMatch(/^[a-f0-9]{40}$/);
    expect(hosted.magnet).toContain("magnet:?xt=urn:btih:");
    expect(queue.seeds()[0]?.infoHash).toBe(hosted.infoHash);
  });

  it("stops hosted torrents and their linked seed jobs without a process restart", async () => {
    const engine = new FakeTorrentEngine();
    const queue = new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" });
    const hosted = await queue.host({
      path: "C:/tmp/torrential/my-dataset",
      name: "my-dataset",
      seedImmediately: true,
    });

    expect(engine.stats(hosted.hostedTorrentId)).toBeDefined();
    expect(engine.stats(hosted.seedJobId!)).toBeDefined();

    const stopped = await queue.unhost(hosted.hostedTorrentId);

    expect(stopped).toMatchObject({
      hostedTorrentId: hosted.hostedTorrentId,
      status: "paused",
    });
    expect(queue.seeds()).toContainEqual(
      expect.objectContaining({
        seedJobId: hosted.seedJobId,
        status: "paused",
      }),
    );
    expect(engine.stats(hosted.hostedTorrentId)).toBeUndefined();
    expect(engine.stats(hosted.seedJobId!)).toBeUndefined();
  });

  it("stops a hosted torrent handle when unseeding its linked seed job", async () => {
    const engine = new FakeTorrentEngine();
    const queue = new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" });
    const hosted = await queue.host({
      path: "C:/tmp/torrential/my-dataset",
      name: "my-dataset",
      seedImmediately: true,
    });

    await queue.unseed(hosted.seedJobId!);

    expect(queue.hostedList()).toContainEqual(
      expect.objectContaining({
        hostedTorrentId: hosted.hostedTorrentId,
        status: "paused",
      }),
    );
    expect(engine.stats(hosted.hostedTorrentId)).toBeUndefined();
    expect(engine.stats(hosted.seedJobId!)).toBeUndefined();
  });

  it("persists jobs, seeds, and hosted torrents across service restarts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "torrential-queue-"));
    const statePath = join(dir, "queue-state.json");

    const first = new QueueService({
      engine: new FakeTorrentEngine(),
      defaultDownloadDir: join(dir, "downloads"),
      store: await JsonQueueStore.open(statePath),
    });
    const job = await first.download({
      magnet: "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=Persistent",
      title: "Persistent",
      seedAfterComplete: false,
    });
    await first.pause(job.jobId);
    const seed = await first.seed({
      magnet: "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=Seed",
      title: "Seed",
      path: join(dir, "downloads"),
    });
    const hosted = await first.host({
      path: join(dir, "hosted"),
      name: "hosted",
      seedImmediately: false,
    });

    const second = new QueueService({
      engine: new FakeTorrentEngine(),
      defaultDownloadDir: join(dir, "downloads"),
      store: await JsonQueueStore.open(statePath),
    });

    expect(second.status(job.jobId)).toMatchObject({ title: "Persistent", status: "paused", locality: "local" });
    expect(second.seeds()).toContainEqual(expect.objectContaining({ seedJobId: seed.seedJobId, locality: "local" }));
    expect(second.hostedList()).toContainEqual(
      expect.objectContaining({ hostedTorrentId: hosted.hostedTorrentId, locality: "local" }),
    );
  });

  it("loads legacy persisted jobs as local execution jobs", () => {
    const queue = new QueueService({
      engine: new FakeTorrentEngine(),
      defaultDownloadDir: "C:/tmp/torrential",
      store: new MemoryQueueStore({
        jobs: [
          {
            jobId: "job_legacy",
            title: "Legacy",
            magnet: "magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&dn=Legacy",
            infoHash: "dddddddddddddddddddddddddddddddddddddddd",
            destination: "C:/tmp/torrential",
            status: "paused",
            progress: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            speedBytesPerSecond: 0,
            uploadSpeedBytesPerSecond: 0,
            peers: 0,
            labels: [],
            seedAfterComplete: true,
            createdAt: "2026-06-30T12:00:00.000Z",
            updatedAt: "2026-06-30T12:00:00.000Z",
          } as never,
        ],
        seeds: [],
        hosted: [],
      }),
    });

    expect(queue.status("job_legacy")).toMatchObject({
      executionMode: "local",
      locality: "local",
      status: "paused",
    });
  });
});
