import { describe, expect, it } from "vitest";
import { createRssSource } from "../src/sources/rss";
import { buildRuntimeSources } from "../src/sources/runtime";

describe("runtime source assembly", () => {
  it("uses default public sources when product config is empty", () => {
    const sources = buildRuntimeSources();

    expect(sources.map((source) => source.id)).toContain("yts");
    expect(sources.map((source) => source.id)).toContain("tpb");
    expect(sources.map((source) => source.id)).toContain("tpb-movies");
    expect(sources.map((source) => source.id)).toContain("x1337-tv");
    expect(sources.map((source) => source.id)).toContain("subsplease");
  });

  it("adds configured sources and lets them override built-in source ids", () => {
    const sources = buildRuntimeSources({
      configured: [
        createRssSource({
          id: "yts",
          label: "Custom YTS Proxy",
          feedUrl: "https://sources.example.test/yts.xml",
        }),
        createRssSource({
          id: "custom-feed",
          label: "Custom Feed",
          feedUrl: "https://sources.example.test/feed.xml",
        }),
      ],
    });

    expect(sources.filter((source) => source.id === "yts")).toHaveLength(1);
    expect(sources.find((source) => source.id === "yts")).toMatchObject({
      label: "Custom YTS Proxy",
      type: "rss",
    });
    expect(sources.map((source) => source.id)).toContain("custom-feed");
  });
});
