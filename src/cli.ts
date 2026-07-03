#!/usr/bin/env node
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSourcesFromConfig, loadProductConfig, type ProductConfig } from "./product/config.js";
import { DiscoveryService, InMemoryDiscoveryProvider, createPublishedSource } from "./discovery/index.js";
import { DEFAULT_NOSTR_RELAYS, NostrDiscoveryProvider } from "./discovery/nostr.js";
import { createRssSource } from "./sources/rss.js";
import { buildRuntimeSources } from "./sources/runtime.js";
import { SourceRegistry } from "./sources/registry.js";
import { SearchService } from "./search/searchService.js";
import { runHttpServer, runStdioServer } from "./mcp/server.js";
import { QueueService } from "./worker/queueService.js";
import { JsonQueueStore } from "./worker/queueStore.js";
import { FakeTorrentEngine } from "./worker/torrentEngine.js";
import { WebTorrentEngine } from "./worker/webtorrentEngine.js";

function parseRssSources(value: string | undefined) {
  if (!value?.trim()) return [];
  return value.split(";").map((entry) => {
    const [id, label, feedUrl] = entry.split("|");
    if (!id || !label || !feedUrl) {
      throw new Error("TORRENTIAL_RSS_SOURCES entries must be id|label|feedUrl");
    }
    return createRssSource({ id, label, feedUrl });
  });
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? "stdio";
  const productConfig = await loadOptionalConfig(process.env.TORRENTIAL_CONFIG_FILE);

  const queueStore = productConfig?.storage.queueStatePath
    ? await JsonQueueStore.open(productConfig.storage.queueStatePath)
    : undefined;
  const engine = createTorrentEngine();
  const discovery = createDiscovery(productConfig);
  const registry = new SourceRegistry(
    buildRuntimeSources({
      configured: [
        ...(discovery ? [createPublishedSource(discovery)] : []),
        ...buildSourcesFromConfig(productConfig?.sources),
        ...parseRssSources(process.env.TORRENTIAL_RSS_SOURCES),
      ],
    }),
  );
  const queue = new QueueService({
    engine,
    defaultDownloadDir:
      process.env.TORRENTIAL_DOWNLOAD_DIR ??
      productConfig?.storage.downloadDir ??
      join(tmpdir(), "torrential-downloads"),
    store: queueStore,
  });
  const deps = {
    search: new SearchService(registry.enabled()),
    queue,
    discovery,
  };

  if (mode === "stdio") {
    await runStdioServer(deps);
    return;
  }

  if (mode === "http") {
    await runHttpServer(deps, {
      port: Number(process.env.PORT ?? "3000"),
    });
    return;
  }

  throw new Error(`Unknown mode '${mode}'. Use 'stdio' or 'http'.`);
}

async function loadOptionalConfig(path: string | undefined): Promise<ProductConfig | undefined> {
  if (!path?.trim()) return undefined;
  return loadProductConfig(path);
}

function createTorrentEngine() {
  return process.env.TORRENTIAL_ENGINE === "fake" ? new FakeTorrentEngine() : new WebTorrentEngine();
}

function createDiscovery(config: ProductConfig | undefined): DiscoveryService | undefined {
  const mode = process.env.TORRENTIAL_DISCOVERY?.trim().toLowerCase();
  if (mode === "off" || mode === "false" || mode === "0") return undefined;
  if (mode === "memory") return new DiscoveryService([new InMemoryDiscoveryProvider()]);

  const nostrConfig = config?.discovery.nostr ?? { enabled: true };
  if (!nostrConfig.enabled) return undefined;

  const relays = parseList(process.env.TORRENTIAL_NOSTR_RELAYS) ?? nostrConfig.relays ?? DEFAULT_NOSTR_RELAYS;
  const maxWaitMs = process.env.TORRENTIAL_NOSTR_MAX_WAIT_MS
    ? Number(process.env.TORRENTIAL_NOSTR_MAX_WAIT_MS)
    : nostrConfig.maxWaitMs;
  const availabilityTtlSeconds = process.env.TORRENTIAL_NOSTR_AVAILABILITY_TTL_SECONDS
    ? Number(process.env.TORRENTIAL_NOSTR_AVAILABILITY_TTL_SECONDS)
    : nostrConfig.availabilityTtlSeconds;

  return new DiscoveryService([
    new NostrDiscoveryProvider({
      relays,
      secretKey: process.env.TORRENTIAL_NOSTR_SECRET_KEY ?? nostrConfig.secretKey,
      maxWaitMs,
      availabilityTtlSeconds,
    }),
  ]);
}

function parseList(value: string | undefined): string[] | undefined {
  if (!value?.trim()) return undefined;
  return value
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
