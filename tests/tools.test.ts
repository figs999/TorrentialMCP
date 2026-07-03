import { describe, expect, it } from "vitest";
import { DiscoveryService, InMemoryDiscoveryProvider, createPublishedSource } from "../src/discovery";
import { createToolHandlers } from "../src/mcp/tools";
import { SearchService } from "../src/search/searchService";
import { QueueService } from "../src/worker/queueService";
import { FakeTorrentEngine } from "../src/worker/torrentEngine";

describe("Torrential tool handlers", () => {
  it("initializes as a local open-source MCP", async () => {
    const handlers = createToolHandlers({
      search: new SearchService([]),
      queue: new QueueService({ engine: new FakeTorrentEngine(), defaultDownloadDir: "C:/tmp/torrential" }),
    });

    const initialized = await handlers.initialize({});

    expect(initialized).toMatchObject({
      status: "ready",
      mode: "local",
      message: expect.stringMatching(/local/i),
    });
    expect(Object.keys(initialized).sort()).toEqual(["downloadDir", "message", "mode", "status"]);
  });

  it("searches, downloads, reports status, and stops hosted torrents locally", async () => {
    const engine = new FakeTorrentEngine();
    const search = new SearchService([
      {
        id: "fixture",
        label: "Fixture",
        type: "publicIndex",
        capabilities: ["search"],
        enabled: true,
        async search() {
          return [
            {
              title: "fixture file",
              infoHash: "ffffffffffffffffffffffffffffffffffffffff",
              magnet: "magnet:?xt=urn:btih:ffffffffffffffffffffffffffffffffffffffff&dn=fixture",
              sizeBytes: 42,
              seeders: 7,
              leechers: 1,
            },
          ];
        },
      },
    ]);
    const handlers = createToolHandlers({
      search,
      queue: new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" }),
    });

    const results = await handlers.search({ query: "fixture" });
    const job = await handlers.download({ resultId: results.results[0]!.resultId });
    const hosted = await handlers.host({ path: "C:/tmp/torrential/dataset", name: "dataset", seedImmediately: true });
    const stopped = await handlers.unhost({ hostedTorrentId: hosted.hostedTorrentId });
    const status = await handlers.status({ jobId: job.jobId });

    expect(job).toMatchObject({ status: "downloading", executionMode: "local", locality: "local" });
    expect(status.jobs[0]?.jobId).toBe(job.jobId);
    expect(stopped).toMatchObject({ hostedTorrentId: hosted.hostedTorrentId, status: "paused" });
    expect(engine.stats(job.jobId)).toBeDefined();
  });

  it("downloads from a bare info hash by building a magnet", async () => {
    const engine = new FakeTorrentEngine();
    const handlers = createToolHandlers({
      search: new SearchService([]),
      queue: new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" }),
    });

    const job = await handlers.download({
      infoHash: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      title: "Bare Hash",
    });

    expect(job).toMatchObject({
      title: "Bare Hash",
      infoHash: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      status: "downloading",
      executionMode: "local",
      locality: "local",
    });
    expect(job.magnet).toContain("xt=urn:btih:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee");
    expect(job.magnet).toContain("dn=Bare%20Hash");
    expect(engine.stats(job.jobId)).toBeDefined();
  });

  it("publishes a hosted torrent into configured discovery sources", async () => {
    const engine = new FakeTorrentEngine();
    const discovery = new DiscoveryService([new InMemoryDiscoveryProvider()]);
    const handlers = createToolHandlers({
      search: new SearchService([createPublishedSource(discovery)]),
      queue: new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" }),
      discovery,
    });

    const hosted = await handlers.host({
      path: "C:/tmp/torrential/agent-report",
      name: "agent-report",
      seedImmediately: true,
    });
    const published = await handlers.publish({
      hostedTorrentId: hosted.hostedTorrentId,
      description: "Report shared between agents.",
      tags: ["report", "agent-share"],
    });
    const results = await handlers.search({
      query: "report",
      sources: ["published"],
    });

    expect(published).toMatchObject({
      title: "agent-report",
      infoHash: hosted.infoHash,
      magnet: hosted.magnet,
      published: true,
    });
    expect(results.results[0]).toMatchObject({
      source: "published",
      infoHash: hosted.infoHash,
      title: "agent-report",
      availability: expect.objectContaining({ active: true }),
    });
  });

  it("withdraws active availability when unhosting but preserves exact hash discovery", async () => {
    const engine = new FakeTorrentEngine();
    const discovery = new DiscoveryService([new InMemoryDiscoveryProvider()]);
    const handlers = createToolHandlers({
      search: new SearchService([createPublishedSource(discovery)]),
      queue: new QueueService({ engine, defaultDownloadDir: "C:/tmp/torrential" }),
      discovery,
    });

    const hosted = await handlers.host({
      path: "C:/tmp/torrential/agent-report",
      name: "agent-report",
      seedImmediately: true,
    });
    await handlers.publish({
      hostedTorrentId: hosted.hostedTorrentId,
      tags: ["report", "agent-share"],
    });
    await handlers.unhost({ hostedTorrentId: hosted.hostedTorrentId });

    const nameResults = await handlers.search({ query: "agent-report", sources: ["published"] });
    const hashResults = await handlers.search({ query: hosted.infoHash!, sources: ["published"] });

    expect(nameResults.results).toEqual([]);
    expect(hashResults.results).toEqual([
      expect.objectContaining({
        source: "published",
        infoHash: hosted.infoHash,
        title: "agent-report",
        availability: expect.objectContaining({ active: false }),
      }),
    ]);
  });
});
