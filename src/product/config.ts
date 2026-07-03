import { promises as fs } from "node:fs";
import { z } from "zod";
import { createHttpJsonSource, type HttpJsonSourceConfig } from "../sources/httpJson.js";
import { createRssSource, type RssSourceConfig } from "../sources/rss.js";
import type { SourceAdapter } from "../sources/types.js";

const sourceTypeSchema = z.enum(["publicIndex", "privateTracker", "rss", "api", "custom"]);

const rssSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  feedUrl: z.string().url(),
  enabled: z.boolean().optional(),
});

const httpJsonFieldMapSchema = z
  .object({
    title: z.string().min(1),
    infoHash: z.string().min(1).optional(),
    magnet: z.string().min(1).optional(),
    sizeBytes: z.string().min(1),
    seeders: z.string().min(1),
    leechers: z.string().min(1),
    addedAt: z.string().min(1).optional(),
    filesCount: z.string().min(1).optional(),
    category: z.string().min(1).optional(),
    sourceUrl: z.string().min(1).optional(),
  })
  .strict()
  .refine((fieldMap) => fieldMap.infoHash || fieldMap.magnet, {
    message: "httpJson fieldMap requires infoHash or magnet",
  });

const httpJsonSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  searchUrl: z.string().url(),
  enabled: z.boolean().optional(),
  type: sourceTypeSchema.optional(),
  private: z.boolean().optional(),
  headers: z.record(z.string()).optional(),
  queryParam: z.string().min(1).optional(),
  resultsPath: z.string().min(1).optional(),
  fieldMap: httpJsonFieldMapSchema,
});

const nostrDiscoverySchema = z
  .object({
    enabled: z.boolean().default(true),
    relays: z.array(z.string().url()).optional(),
    secretKey: z.string().min(1).optional(),
    maxWaitMs: z.number().int().positive().optional(),
    availabilityTtlSeconds: z.number().int().positive().optional(),
  })
  .default({ enabled: true });

const configSchema = z.object({
  sources: z
    .object({
      rss: z.array(rssSourceSchema).default([]),
      httpJson: z.array(httpJsonSourceSchema).default([]),
    })
    .default({ rss: [], httpJson: [] }),
  storage: z
    .object({
      downloadDir: z.string().optional(),
      queueStatePath: z.string().optional(),
    })
    .default({}),
  discovery: z
    .object({
      nostr: nostrDiscoverySchema,
    })
    .default({ nostr: { enabled: true } }),
});

export interface ProductSourcesConfig {
  rss: RssSourceConfig[];
  httpJson: HttpJsonSourceConfig[];
}

export interface ProductStorageConfig {
  downloadDir?: string;
  queueStatePath?: string;
}

export interface ProductNostrDiscoveryConfig {
  enabled: boolean;
  relays?: string[];
  secretKey?: string;
  maxWaitMs?: number;
  availabilityTtlSeconds?: number;
}

export interface ProductDiscoveryConfig {
  nostr: ProductNostrDiscoveryConfig;
}

export interface ProductConfig {
  sources: ProductSourcesConfig;
  storage: ProductStorageConfig;
  discovery: ProductDiscoveryConfig;
}

export async function loadProductConfig(path: string): Promise<ProductConfig> {
  let raw: unknown;
  try {
    raw = JSON.parse(stripBom(await fs.readFile(path, "utf8")));
  } catch (error) {
    throw new Error(`Invalid product config: ${error instanceof Error ? error.message : String(error)}`);
  }

  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid product config: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  }

  return parsed.data as ProductConfig;
}

function stripBom(value: string): string {
  return value.charCodeAt(0) === 0xfeff ? value.slice(1) : value;
}

export function buildSourcesFromConfig(config: ProductSourcesConfig | undefined): SourceAdapter[] {
  return [
    ...(config?.rss ?? []).map((source) => createRssSource(source)),
    ...(config?.httpJson ?? []).map((source) => createHttpJsonSource(source)),
  ];
}
