import { describe, expect, it } from "vitest";
import { createHttpJsonSource } from "../src/sources/httpJson";

describe("HTTP JSON sources", () => {
  it("searches a configurable JSON endpoint and maps results into torrent source records", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const source = createHttpJsonSource({
      id: "json-index",
      label: "JSON Index",
      searchUrl: "https://index.example.test/api/search",
      queryParam: "term",
      type: "privateTracker",
      headers: { "x-api-key": "secret" },
      resultsPath: "payload.items",
      fieldMap: {
        title: "name",
        infoHash: "torrent.hash",
        sizeBytes: "stats.bytes",
        seeders: "stats.seeders",
        leechers: "stats.leechers",
        addedAt: "publishedAt",
        filesCount: "stats.files",
        category: "kind",
        sourceUrl: "links.web",
      },
      fetchImpl: async (url, init) => {
        seen.push({ url: String(url), init });
        return Response.json({
          payload: {
            items: [
              {
                name: "Archive Dataset",
                torrent: { hash: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
                stats: { bytes: "123456", seeders: "42", leechers: 3, files: "9" },
                publishedAt: "2026-06-30T10:00:00Z",
                kind: "datasets",
                links: { web: "https://index.example.test/t/1" },
              },
            ],
          },
        });
      },
    });

    const results = await source.search("archive dataset");

    expect(source).toMatchObject({
      id: "json-index",
      type: "privateTracker",
      enabled: true,
      capabilities: ["search"],
    });
    expect(seen[0]?.url).toBe("https://index.example.test/api/search?term=archive+dataset");
    expect(seen[0]?.init?.headers).toEqual({ "x-api-key": "secret" });
    expect(results[0]).toMatchObject({
      title: "Archive Dataset",
      infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      sizeBytes: 123456,
      seeders: 42,
      leechers: 3,
      filesCount: 9,
      category: "datasets",
      sourceUrl: "https://index.example.test/t/1",
    });
    expect(results[0]?.magnet).toContain("magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(results[0]?.addedAt).toBe(Math.floor(new Date("2026-06-30T10:00:00Z").getTime() / 1000));
  });

  it("supports search URL templates when sources do not use a query parameter", async () => {
    const seenUrls: string[] = [];
    const source = createHttpJsonSource({
      id: "template-index",
      label: "Template Index",
      searchUrl: "https://index.example.test/find/{query}/json",
      resultsPath: "results",
      fieldMap: {
        title: "title",
        magnet: "magnet",
        sizeBytes: "size",
        seeders: "seeders",
        leechers: "leechers",
      },
      fetchImpl: async (url) => {
        seenUrls.push(String(url));
        return Response.json({
          results: [
            {
              title: "Linux ISO",
              magnet: "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=Linux%20ISO",
              size: 2048,
              seeders: 10,
              leechers: 1,
            },
          ],
        });
      },
    });

    const results = await source.search("linux iso");

    expect(seenUrls[0]).toBe("https://index.example.test/find/linux%20iso/json");
    expect(results[0]).toMatchObject({
      title: "Linux ISO",
      infoHash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      magnet: "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=Linux%20ISO",
    });
  });
});
