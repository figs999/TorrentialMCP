import { describe, expect, it } from "vitest";
import { createRssSource } from "../src/sources/rss";
import { SourceRegistry } from "../src/sources/registry";

describe("RSS sources", () => {
  it("searches a configured RSS endpoint and parses magnet links", async () => {
    const seenUrls: string[] = [];
    const source = createRssSource({
      id: "rss-fixture",
      label: "RSS Fixture",
      feedUrl: "https://example.test/feed",
      fetchImpl: async (url) => {
        seenUrls.push(String(url));
        return new Response(
          `<?xml version="1.0"?><rss><channel><item>
            <title>Example Dataset</title>
            <pubDate>Tue, 30 Jun 2026 10:00:00 GMT</pubDate>
            <link>https://example.test/item/1</link>
            <enclosure url="magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&amp;dn=Example%20Dataset" />
          </item></channel></rss>`,
          { status: 200 },
        );
      },
    });

    const results = await source.search("dataset");

    expect(seenUrls[0]).toBe("https://example.test/feed?q=dataset");
    expect(results[0]).toMatchObject({
      title: "Example Dataset",
      infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      magnet: "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=Example%20Dataset",
      sourceUrl: "https://example.test/item/1",
    });
  });

  it("keeps configured disabled sources out of active adapters", () => {
    const source = createRssSource({
      id: "off",
      label: "Off",
      feedUrl: "https://example.test/feed",
      enabled: false,
    });
    const registry = new SourceRegistry([source]);

    expect(registry.enabled()).toHaveLength(0);
    expect(registry.all()).toHaveLength(1);
  });
});
