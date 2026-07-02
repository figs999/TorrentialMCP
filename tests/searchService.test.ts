import { describe, expect, it } from "vitest";
import { SearchService } from "../src/search/searchService";
import type { SourceAdapter } from "../src/sources/types";

const adapter = (id: string, results: Array<Record<string, unknown>>): SourceAdapter => ({
  id,
  label: id.toUpperCase(),
  type: "publicIndex",
  capabilities: ["search"],
  enabled: true,
  async search(query) {
    return results.map((result) => ({ ...result, title: `${query} ${String(result.title)}` }));
  },
});

describe("SearchService", () => {
  it("returns a direct magnet result for a bare info hash query", async () => {
    const service = new SearchService([]);

    const response = await service.search({
      query: "611021834B8EE3D75B68752E9FDC6388CC727C69",
      limit: 5,
    });

    expect(response.results).toHaveLength(1);
    expect(response.results[0]).toMatchObject({
      resultId: "direct:611021834b8ee3d75b68752e9fdc6388cc727c69",
      title: "611021834b8ee3d75b68752e9fdc6388cc727c69",
      source: "direct",
      sourceLabel: "Direct Info Hash",
      infoHash: "611021834b8ee3d75b68752e9fdc6388cc727c69",
      sizeBytes: 0,
      seeders: 0,
      leechers: 0,
      category: "Info Hash",
    });
    expect(response.results[0]?.magnet).toContain(
      "magnet:?xt=urn:btih:611021834b8ee3d75b68752e9fdc6388cc727c69",
    );
  });

  it("fans out across enabled sources, dedupes by info hash, and ranks healthiest results", async () => {
    const service = new SearchService([
      adapter("slow", [
        {
          title: "duplicate",
          infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          magnet: "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          sizeBytes: 20,
          seeders: 2,
          leechers: 1,
        },
      ]),
      adapter("fast", [
        {
          title: "duplicate",
          infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          magnet: "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          sizeBytes: 20,
          seeders: 50,
          leechers: 4,
        },
        {
          title: "fresh",
          infoHash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          magnet: "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          sizeBytes: 10,
          seeders: 10,
          leechers: 0,
          addedAt: 200,
        },
      ]),
    ]);

    const response = await service.search({ query: "linux", limit: 10 });

    expect(response.results).toHaveLength(2);
    expect(response.results[0]).toMatchObject({
      source: "fast",
      infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      seeders: 50,
    });
    expect(response.sourceStatus.fast.count).toBe(2);
    expect(response.sourceStatus.slow.count).toBe(1);
  });

  it("filters by source, minimum seeders, and maximum size", async () => {
    const service = new SearchService([
      adapter("alpha", [
        {
          title: "small",
          infoHash: "cccccccccccccccccccccccccccccccccccccccc",
          magnet: "magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc",
          sizeBytes: 5,
          seeders: 3,
          leechers: 0,
        },
      ]),
      adapter("beta", [
        {
          title: "large",
          infoHash: "dddddddddddddddddddddddddddddddddddddddd",
          magnet: "magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd",
          sizeBytes: 500,
          seeders: 99,
          leechers: 0,
        },
      ]),
    ]);

    const response = await service.search({
      query: "dataset",
      sources: ["alpha"],
      minSeeders: 2,
      maxSizeBytes: 10,
    });

    expect(response.results.map((result) => result.source)).toEqual(["alpha"]);
  });
});
