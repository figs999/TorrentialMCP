import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSourcesFromConfig, loadProductConfig } from "../src/product/config";

describe("product config", () => {
  it("loads open-source source config and local storage paths from JSON", async () => {
    const dir = await mkdtemp(join(tmpdir(), "torrential-config-"));
    const path = join(dir, "torrential.json");
    await writeFile(
      path,
      JSON.stringify({
        sources: {
          rss: [{ id: "linux", label: "Linux ISOs", feedUrl: "https://example.test/feed" }],
          httpJson: [
            {
              id: "json-index",
              label: "JSON Index",
              searchUrl: "https://index.example.test/api/search",
              queryParam: "q",
              resultsPath: "results",
              fieldMap: {
                title: "name",
                infoHash: "hash",
                sizeBytes: "bytes",
                seeders: "seeders",
                leechers: "leechers",
              },
            },
          ],
        },
        storage: {
          downloadDir: join(dir, "downloads"),
          queueStatePath: join(dir, "queue-state.json"),
        },
        discovery: {
          nostr: {
            enabled: true,
            relays: ["wss://relay.example.test"],
            secretKey: "11".repeat(32),
            maxWaitMs: 1500,
            availabilityTtlSeconds: 600,
          },
        },
      }),
      "utf8",
    );

    const config = await loadProductConfig(path);
    const sources = buildSourcesFromConfig(config.sources);

    expect(Object.keys(config).sort()).toEqual(["discovery", "sources", "storage"]);
    expect(Object.keys(config.storage).sort()).toEqual(["downloadDir", "queueStatePath"]);
    expect(config.storage.queueStatePath).toContain("queue-state.json");
    expect(config.discovery.nostr).toMatchObject({
      enabled: true,
      relays: ["wss://relay.example.test"],
      secretKey: "11".repeat(32),
      maxWaitMs: 1500,
      availabilityTtlSeconds: 600,
    });
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({ id: "linux", label: "Linux ISOs", enabled: true });
    expect(sources[1]).toMatchObject({ id: "json-index", label: "JSON Index", type: "api" });
  });

  it("rejects malformed config before creating runtime services", async () => {
    const dir = await mkdtemp(join(tmpdir(), "torrential-config-"));
    const path = join(dir, "bad.json");
    await writeFile(path, JSON.stringify({ sources: { rss: [{ id: "bad", label: "Bad" }] } }), "utf8");

    await expect(loadProductConfig(path)).rejects.toThrow(/invalid product config/i);
  });

  it("loads config files that include a UTF-8 BOM", async () => {
    const dir = await mkdtemp(join(tmpdir(), "torrential-config-"));
    const path = join(dir, "bom.json");
    await writeFile(
      path,
      `\uFEFF${JSON.stringify({
        storage: { downloadDir: join(dir, "downloads") },
      })}`,
      "utf8",
    );

    const config = await loadProductConfig(path);

    expect(config.storage.downloadDir).toContain("downloads");
  });
});
