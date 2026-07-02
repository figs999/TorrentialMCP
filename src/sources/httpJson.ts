import type { SourceType } from "../domain/types.js";
import { buildMagnet, normalizeInfoHash, parseMagnet } from "../torrent/magnet.js";
import type { SourceAdapter, SourceSearchResult } from "./types.js";

export type FetchImpl = (url: string | URL, init?: RequestInit) => Promise<Response>;

export interface HttpJsonFieldMap {
  title: string;
  infoHash?: string;
  magnet?: string;
  sizeBytes: string;
  seeders: string;
  leechers: string;
  addedAt?: string;
  filesCount?: string;
  category?: string;
  sourceUrl?: string;
}

export interface HttpJsonSourceConfig {
  id: string;
  label: string;
  searchUrl: string;
  enabled?: boolean;
  type?: SourceType;
  private?: boolean;
  headers?: Record<string, string>;
  queryParam?: string;
  resultsPath?: string;
  fieldMap: HttpJsonFieldMap;
  fetchImpl?: FetchImpl;
}

export function createHttpJsonSource(config: HttpJsonSourceConfig): SourceAdapter {
  const fetchImpl = config.fetchImpl ?? fetch;
  return {
    id: config.id,
    label: config.label,
    type: config.type ?? (config.private ? "privateTracker" : "api"),
    capabilities: ["search"],
    enabled: config.enabled ?? true,
    async search(query, options) {
      const response = await fetchImpl(searchUrl(config, query), {
        headers: config.headers,
        signal: options?.signal,
      });
      if (!response.ok) throw new Error(`${config.label} JSON source returned HTTP ${response.status}`);

      const json = (await response.json()) as unknown;
      const rawItems = valueAt(json, config.resultsPath ?? "results");
      const items = Array.isArray(rawItems) ? rawItems : [];
      return items.flatMap((item) => mapItem(config, item));
    },
  };
}

function searchUrl(config: HttpJsonSourceConfig, query: string): string {
  if (config.searchUrl.includes("{query}")) {
    return config.searchUrl.replaceAll("{query}", encodeURIComponent(query));
  }

  const url = new URL(config.searchUrl);
  url.searchParams.set(config.queryParam ?? "q", query);
  return url.toString();
}

function mapItem(config: HttpJsonSourceConfig, item: unknown): SourceSearchResult[] {
  const rawMagnet = stringAt(item, config.fieldMap.magnet);
  const parsedMagnet = rawMagnet ? parseMagnet(rawMagnet) : null;
  const rawInfoHash = stringAt(item, config.fieldMap.infoHash) ?? parsedMagnet?.infoHash;
  if (!rawInfoHash) return [];

  const infoHash = normalizeInfoHash(rawInfoHash);
  const title = stringAt(item, config.fieldMap.title) ?? parsedMagnet?.name ?? infoHash;
  return [
    {
      title,
      infoHash,
      magnet: rawMagnet ?? buildMagnet(infoHash, title),
      sizeBytes: numberAt(item, config.fieldMap.sizeBytes) ?? 0,
      seeders: numberAt(item, config.fieldMap.seeders) ?? 0,
      leechers: numberAt(item, config.fieldMap.leechers) ?? 0,
      addedAt: timestampAt(item, config.fieldMap.addedAt),
      filesCount: numberAt(item, config.fieldMap.filesCount),
      category: stringAt(item, config.fieldMap.category),
      sourceUrl: stringAt(item, config.fieldMap.sourceUrl),
    },
  ];
}

function valueAt(input: unknown, path: string | undefined): unknown {
  if (!path?.trim()) return input;
  let current = input;
  for (const segment of path.split(".")) {
    if (!segment) continue;
    if (typeof current !== "object" || current === null || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function stringAt(input: unknown, path: string | undefined): string | undefined {
  const value = valueAt(input, path);
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function numberAt(input: unknown, path: string | undefined): number | undefined {
  const value = valueAt(input, path);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function timestampAt(input: unknown, path: string | undefined): number | undefined {
  const value = valueAt(input, path);
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 10_000_000_000 ? Math.floor(value / 1000) : value;
  }
  if (typeof value !== "string" || !value.trim()) return undefined;

  const numeric = Number(value.replace(/,/g, "").trim());
  if (Number.isFinite(numeric)) return numeric > 10_000_000_000 ? Math.floor(numeric / 1000) : numeric;

  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : undefined;
}
