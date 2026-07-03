import type { SearchRequest, SearchResponse, SourceState, TorrentResult } from "../domain/types.js";
import { buildMagnet, normalizeInfoHash } from "../torrent/magnet.js";
import type { SourceAdapter, SourceSearchResult } from "../sources/types.js";

const HEX_INFO_HASH_RE = /^[a-f0-9]{40}$/i;

function emptyState(): SourceState {
  return { loading: false, error: null, code: null, count: 0 };
}

function ageScore(addedAt?: number): number {
  if (!addedAt) return 0;
  const seconds = addedAt > 10_000_000_000 ? Math.floor(addedAt / 1000) : addedAt;
  const now = Math.floor(Date.now() / 1000);
  const ageDays = Math.max(0, (now - seconds) / 86_400);
  return Math.max(0, 100 - ageDays);
}

function resultId(source: string, infoHash: string): string {
  return `${source}:${infoHash}`;
}

function directInfoHashResult(request: SearchRequest, fetchedAt: string): TorrentResult | null {
  const selected = new Set(request.sources ?? []);
  if (selected.size > 0 && !selected.has("direct")) return null;

  const rawHash = request.query.trim();
  if (!HEX_INFO_HASH_RE.test(rawHash)) return null;

  const infoHash = normalizeInfoHash(rawHash);
  return {
    resultId: resultId("direct", infoHash),
    title: infoHash,
    source: "direct",
    sourceLabel: "Direct Info Hash",
    infoHash,
    magnet: buildMagnet(infoHash, infoHash),
    sizeBytes: 0,
    seeders: 0,
    leechers: 0,
    category: "Info Hash",
    rankSignals: {
      seeders: 0,
      leechers: 0,
      ageScore: 0,
    },
    provenance: {
      source: "direct",
      adapterType: "custom",
      fetchedAt,
    },
  };
}

function normalizeResult(
  source: SourceAdapter,
  raw: SourceSearchResult,
  fetchedAt: string,
): TorrentResult {
  const infoHash = normalizeInfoHash(raw.infoHash);
  return {
    resultId: resultId(source.id, infoHash),
    title: raw.title,
    source: source.id,
    sourceLabel: source.label,
    sourceUrl: raw.sourceUrl,
    infoHash,
    magnet: raw.magnet,
    sizeBytes: raw.sizeBytes,
    seeders: raw.seeders,
    leechers: raw.leechers,
    addedAt: raw.addedAt,
    filesCount: raw.filesCount,
    category: raw.category,
    availability: raw.availability,
    rankSignals: {
      seeders: raw.seeders,
      leechers: raw.leechers,
      ageScore: ageScore(raw.addedAt),
    },
    provenance: {
      source: source.id,
      adapterType: source.type,
      fetchedAt,
    },
  };
}

function compareResults(a: TorrentResult, b: TorrentResult, sort: SearchRequest["sort"]): number {
  if (sort === "recent") return (b.addedAt ?? 0) - (a.addedAt ?? 0);
  if (sort === "seeders") return b.seeders - a.seeders;
  if (b.seeders !== a.seeders) return b.seeders - a.seeders;
  if (a.leechers !== b.leechers) return a.leechers - b.leechers;
  return (b.addedAt ?? 0) - (a.addedAt ?? 0);
}

export class SearchService {
  private readonly adapters: SourceAdapter[];
  private readonly cache = new Map<string, TorrentResult>();

  constructor(adapters: SourceAdapter[]) {
    this.adapters = adapters;
  }

  async search(request: SearchRequest): Promise<SearchResponse> {
    const selected = new Set(request.sources ?? []);
    const enabled = this.adapters.filter((adapter) => {
      if (!adapter.enabled) return false;
      if (selected.size > 0 && !selected.has(adapter.id)) return false;
      if (!request.includePrivate && adapter.type === "privateTracker") return false;
      return true;
    });

    const sourceStatus: Record<string, SourceState> = Object.fromEntries(
      this.adapters.map((adapter) => [adapter.id, emptyState()]),
    );

    const fetchedAt = new Date().toISOString();
    const collected: TorrentResult[] = [];
    const directResult = directInfoHashResult(request, fetchedAt);
    if (directResult) {
      collected.push(directResult);
      sourceStatus.direct = { loading: false, error: null, code: null, count: 1 };
    }

    await Promise.all(
      enabled.map(async (adapter) => {
        try {
          const rawResults = await adapter.search(request.query, {
            category: request.category,
            includePrivate: request.includePrivate,
          });
          const normalized = rawResults
            .map((result) => normalizeResult(adapter, result, fetchedAt))
            .filter((result) => result.seeders >= (request.minSeeders ?? 0))
            .filter((result) =>
              request.maxSizeBytes === undefined ? true : result.sizeBytes <= request.maxSizeBytes,
            );
          collected.push(...normalized);
          sourceStatus[adapter.id] = { loading: false, error: null, code: null, count: rawResults.length };
        } catch (error) {
          sourceStatus[adapter.id] = {
            loading: false,
            error: error instanceof Error ? error.message : String(error),
            code: "source_error",
            count: 0,
          };
        }
      }),
    );

    const byHash = new Map<string, TorrentResult>();
    for (const result of collected) {
      const existing = byHash.get(result.infoHash);
      if (!existing || compareResults(result, existing, request.sort) < 0) {
        byHash.set(result.infoHash, result);
      }
    }

    const results = [...byHash.values()]
      .sort((a, b) => compareResults(a, b, request.sort))
      .slice(0, request.limit ?? 25);

    for (const result of results) this.cache.set(result.resultId, result);

    return { query: request.query, results, sourceStatus };
  }

  getResult(id: string): TorrentResult | undefined {
    return this.cache.get(id);
  }
}
