import { normalizeInfoHash, parseMagnet } from "../torrent/magnet.js";
import type { SourceAdapter, SourceSearchOptions, SourceSearchResult } from "../sources/types.js";

export interface PublishTorrentInput {
  title: string;
  magnet: string;
  description?: string;
  tags?: string[];
  sizeBytes?: number;
  filesCount?: number;
  category?: string;
  publishedAt?: number;
  active?: boolean;
  availableUntil?: number;
  availabilityTtlSeconds?: number;
}

export interface PublishedTorrentRecord {
  title: string;
  infoHash: string;
  magnet: string;
  description?: string;
  tags: string[];
  sizeBytes: number;
  filesCount?: number;
  category: string;
  publishedAt: number;
  active: boolean;
  availableUntil?: number;
  publisher?: string;
  discoveryUrls: string[];
}

export interface ProviderPublishResult {
  providerId: string;
  status: "published" | "failed";
  discoveryUrl?: string;
  error?: string;
}

export interface PublishReceipt extends PublishedTorrentRecord {
  published: boolean;
  providers: ProviderPublishResult[];
}

export interface DiscoverySearchRequest {
  query: string;
  limit?: number;
  tags?: string[];
  activeOnly?: boolean;
}

export interface DiscoveryProvider {
  id: string;
  label: string;
  publish(record: PublishTorrentInput | PublishedTorrentRecord): Promise<ProviderPublishResult>;
  search(request: DiscoverySearchRequest): Promise<PublishedTorrentRecord[]>;
  withdraw?(record: PublishedTorrentRecord): Promise<ProviderPublishResult>;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function normalizedTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean))];
}

function exactHash(query: string): string | null {
  const trimmed = query.trim();
  return /^[a-f0-9]{40}$/i.test(trimmed) ? normalizeInfoHash(trimmed) : null;
}

function availableUntil(input: PublishTorrentInput): number | undefined {
  if (input.availableUntil !== undefined) return input.availableUntil;
  if (input.availabilityTtlSeconds !== undefined) return nowSeconds() + input.availabilityTtlSeconds;
  return undefined;
}

function isActive(record: PublishedTorrentRecord): boolean {
  return record.active && (record.availableUntil === undefined || record.availableUntil > nowSeconds());
}

export function createPublishedRecord(input: PublishTorrentInput): PublishedTorrentRecord {
  const parsed = parseMagnet(input.magnet);
  if (!parsed) throw new Error("publish requires a valid magnet URI");
  return {
    title: input.title,
    infoHash: normalizeInfoHash(parsed.infoHash),
    magnet: parsed.magnet,
    description: input.description,
    tags: normalizedTags(input.tags),
    sizeBytes: input.sizeBytes ?? 0,
    filesCount: input.filesCount,
    category: input.category ?? "Agent Published",
    publishedAt: input.publishedAt ?? nowSeconds(),
    active: input.active ?? true,
    availableUntil: availableUntil(input),
    discoveryUrls: [],
  };
}

function ensurePublishedRecord(input: PublishTorrentInput | PublishedTorrentRecord): PublishedTorrentRecord {
  if ("infoHash" in input && input.infoHash) return input;
  return createPublishedRecord(input);
}

function matchesQuery(record: PublishedTorrentRecord, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const haystack = [
    record.title,
    record.description ?? "",
    record.infoHash,
    record.category,
    ...record.tags,
  ]
    .join(" ")
    .toLowerCase();
  if (haystack.includes(normalized)) return true;
  const tokens = normalized
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  return tokens.length > 0 && tokens.every((token) => haystack.includes(token));
}

function matchesTags(record: PublishedTorrentRecord, tags: string[] | undefined): boolean {
  const requested = normalizedTags(tags);
  if (requested.length === 0) return true;
  const available = new Set(record.tags);
  return requested.every((tag) => available.has(tag));
}

export class DiscoveryService {
  private readonly providers: DiscoveryProvider[];

  constructor(providers: DiscoveryProvider[]) {
    this.providers = providers;
  }

  async publish(input: PublishTorrentInput): Promise<PublishReceipt> {
    if (this.providers.length === 0) throw new Error("No discovery providers are configured");
    const record = createPublishedRecord(input);
    const providers = await Promise.all(
      this.providers.map(async (provider) => {
        try {
          return await provider.publish(record);
        } catch (error) {
          return {
            providerId: provider.id,
            status: "failed" as const,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    const discoveryUrls = providers
      .map((provider) => provider.discoveryUrl)
      .filter((url): url is string => Boolean(url));
    return {
      ...record,
      discoveryUrls,
      published: providers.some((provider) => provider.status === "published"),
      providers,
    };
  }

  async search(request: DiscoverySearchRequest): Promise<PublishedTorrentRecord[]> {
    const providerResults = await Promise.all(
      this.providers.map(async (provider) => {
        try {
          return { records: await provider.search(request), error: undefined };
        } catch (error) {
          return {
            records: [],
            error: `${provider.id}: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
      }),
    );
    const failures = providerResults.map((result) => result.error).filter((error): error is string => Boolean(error));
    if (failures.length > 0 && failures.length === this.providers.length) {
      throw new Error(`All discovery providers failed: ${failures.join("; ")}`);
    }
    const collected = providerResults.flatMap((result) => result.records);

    const byHash = new Map<string, PublishedTorrentRecord>();
    const activeOnly = request.activeOnly ?? false;
    for (const record of collected) {
      if (activeOnly && !isActive(record)) continue;
      if (!matchesQuery(record, request.query) || !matchesTags(record, request.tags)) continue;
      const existing = byHash.get(record.infoHash);
      if (!existing || scoreRecord(record) > scoreRecord(existing)) byHash.set(record.infoHash, record);
    }

    return [...byHash.values()]
      .sort((a, b) => scoreRecord(b) - scoreRecord(a))
      .slice(0, request.limit ?? 25);
  }

  async withdraw(input: PublishTorrentInput): Promise<PublishReceipt> {
    if (this.providers.length === 0) throw new Error("No discovery providers are configured");
    const record = { ...createPublishedRecord({ ...input, active: false }), active: false, availableUntil: nowSeconds() };
    const providers = await Promise.all(
      this.providers.map(async (provider) => {
        try {
          if (provider.withdraw) return await provider.withdraw(record);
          return await provider.publish(record);
        } catch (error) {
          return {
            providerId: provider.id,
            status: "failed" as const,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    return {
      ...record,
      discoveryUrls: providers.map((provider) => provider.discoveryUrl).filter((url): url is string => Boolean(url)),
      published: providers.some((provider) => provider.status === "published"),
      providers,
    };
  }
}

function scoreRecord(record: PublishedTorrentRecord): number {
  return (isActive(record) ? 1_000_000_000_000 : 0) + record.publishedAt;
}

export class InMemoryDiscoveryProvider implements DiscoveryProvider {
  readonly id: string;
  readonly label: string;
  private readonly records = new Map<string, PublishedTorrentRecord>();

  constructor(id = "memory", label = "Memory Discovery") {
    this.id = id;
    this.label = label;
  }

  async publish(input: PublishTorrentInput | PublishedTorrentRecord): Promise<ProviderPublishResult> {
    const record = ensurePublishedRecord(input);
    this.records.set(record.infoHash, { ...record, discoveryUrls: [`memory://${this.id}/${record.infoHash}`] });
    return {
      providerId: this.id,
      status: "published",
      discoveryUrl: `memory://${this.id}/${record.infoHash}`,
    };
  }

  async search(request: DiscoverySearchRequest): Promise<PublishedTorrentRecord[]> {
    return [...this.records.values()]
      .filter((record) => (request.activeOnly ? isActive(record) : true))
      .filter((record) => matchesQuery(record, request.query))
      .filter((record) => matchesTags(record, request.tags))
      .slice(0, request.limit ?? 25);
  }

  async withdraw(input: PublishTorrentInput | PublishedTorrentRecord): Promise<ProviderPublishResult> {
    const record = ensurePublishedRecord(input);
    this.records.set(record.infoHash, {
      ...record,
      active: false,
      availableUntil: nowSeconds(),
      discoveryUrls: [`memory://${this.id}/${record.infoHash}`],
    });
    return {
      providerId: this.id,
      status: "published",
      discoveryUrl: `memory://${this.id}/${record.infoHash}`,
    };
  }
}

export function createPublishedSource(discovery: DiscoveryService): SourceAdapter {
  return {
    id: "published",
    label: "Agent Published",
    type: "custom",
    capabilities: ["search"],
    enabled: true,
    async search(query: string, options?: SourceSearchOptions): Promise<SourceSearchResult[]> {
      const hash = exactHash(query);
      const records = await discovery.search({
        query,
        tags: options?.category ? [options.category] : undefined,
        activeOnly: hash ? false : true,
      });
      return records.map((record) => ({
        title: record.title,
        infoHash: record.infoHash,
        magnet: record.magnet,
        sizeBytes: record.sizeBytes,
        seeders: isActive(record) ? 1 : 0,
        leechers: 0,
        addedAt: record.publishedAt,
        filesCount: record.filesCount,
        category: record.category,
        sourceUrl: record.discoveryUrls[0],
        availability: {
          active: isActive(record),
          availableUntil: record.availableUntil,
          source: record.discoveryUrls[0],
        },
      }));
    },
  };
}
