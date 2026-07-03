import { describe, expect, it } from "vitest";
import {
  type DiscoveryProvider,
  DiscoveryService,
  InMemoryDiscoveryProvider,
  createPublishedSource,
} from "../src/discovery";

const magnet =
  "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=Agent%20Dataset";
const expiredMagnet =
  "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=Expired%20Dataset";

describe("publish discovery", () => {
  it("publishes torrent records and exposes them as a searchable source", async () => {
    const provider = new InMemoryDiscoveryProvider();
    const discovery = new DiscoveryService([provider]);

    const publication = await discovery.publish({
      title: "Agent Dataset",
      magnet,
      description: "A fixture shared by an agent for another agent.",
      tags: ["agent-share", "fixture"],
      sizeBytes: 1234,
      filesCount: 1,
    });

    expect(publication).toMatchObject({
      title: "Agent Dataset",
      infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      magnet,
      published: true,
    });
    expect(publication.providers).toEqual([
      expect.objectContaining({ providerId: "memory", status: "published" }),
    ]);

    const source = createPublishedSource(discovery);
    const results = await source.search("dataset");

    expect(results).toEqual([
      expect.objectContaining({
        title: "Agent Dataset",
        infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        magnet,
        sizeBytes: 1234,
        filesCount: 1,
        category: "Agent Published",
      }),
    ]);
  });

  it("deduplicates provider results by info hash", async () => {
    const first = new InMemoryDiscoveryProvider("first");
    const second = new InMemoryDiscoveryProvider("second");
    const discovery = new DiscoveryService([first, second]);

    await first.publish({
      title: "Shared Model",
      magnet,
      tags: ["model"],
    });
    await second.publish({
      title: "Shared Model Copy",
      magnet,
      tags: ["model"],
    });

    const results = await discovery.search({ query: "shared", limit: 10 });

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    });
  });

  it("uses active availability for name search but keeps exact hash lookup discoverable", async () => {
    const provider = new InMemoryDiscoveryProvider();
    const discovery = new DiscoveryService([provider]);
    const source = createPublishedSource(discovery);
    const expiredAt = Math.floor(Date.now() / 1000) - 60;

    await discovery.publish({
      title: "Expired Dataset",
      magnet: expiredMagnet,
      tags: ["dataset"],
      availableUntil: expiredAt,
    });
    await discovery.publish({
      title: "Active Dataset",
      magnet,
      tags: ["dataset"],
      availableUntil: Math.floor(Date.now() / 1000) + 600,
    });

    const nameResults = await source.search("dataset");
    const reorderedNameResults = await source.search("dataset active");
    const hashResults = await source.search("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");

    expect(nameResults).toEqual([
      expect.objectContaining({
        title: "Active Dataset",
        infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      }),
    ]);
    expect(reorderedNameResults).toEqual([
      expect.objectContaining({
        title: "Active Dataset",
        infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      }),
    ]);
    expect(hashResults).toEqual([
      expect.objectContaining({
        title: "Expired Dataset",
        infoHash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      }),
    ]);
  });

  it("surfaces discovery provider outages instead of returning a false empty result", async () => {
    const failingProvider: DiscoveryProvider = {
      id: "broken",
      label: "Broken Provider",
      async publish() {
        throw new Error("publish unavailable");
      },
      async search() {
        throw new Error("relay unavailable");
      },
    };
    const discovery = new DiscoveryService([failingProvider]);

    await expect(discovery.search({ query: "dataset" })).rejects.toThrow(/broken: relay unavailable/);
  });
});
