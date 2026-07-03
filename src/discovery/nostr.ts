import {
  SimplePool,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  verifyEvent,
  type Event,
  type Filter,
  type VerifiedEvent,
} from "nostr-tools";
import {
  createPublishedRecord,
  type DiscoveryProvider,
  type DiscoverySearchRequest,
  type ProviderPublishResult,
  type PublishedTorrentRecord,
  type PublishTorrentInput,
} from "./index.js";
import { buildMagnet, normalizeInfoHash } from "../torrent/magnet.js";

export const NOSTR_TORRENT_KIND = 30420;
export const NIP35_TORRENT_KIND = 2003;
export const NOSTR_AVAILABILITY_KIND = 30421;
export const TORRENTIAL_NOSTR_SCHEMA = "torrential.publish.v1";
export const TORRENTIAL_AVAILABILITY_SCHEMA = "torrential.availability.v1";
export const DEFAULT_NOSTR_RELAYS = [
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.nostr.band",
  "wss://relay.snort.social",
];

interface NostrPublishedContent {
  schema: typeof TORRENTIAL_NOSTR_SCHEMA;
  title: string;
  infoHash: string;
  magnet: string;
  description?: string;
  tags: string[];
  sizeBytes: number;
  filesCount?: number;
  category: string;
  publishedAt: number;
  active?: boolean;
  availableUntil?: number;
}

interface NostrAvailabilityContent {
  schema: typeof TORRENTIAL_AVAILABILITY_SCHEMA;
  title: string;
  infoHash: string;
  magnet: string;
  tags: string[];
  sizeBytes: number;
  filesCount?: number;
  category: string;
  active: boolean;
  availableUntil: number;
  publishedAt: number;
}

export interface NostrDiscoveryProviderOptions {
  relays?: string[];
  secretKey?: string | Uint8Array;
  maxWaitMs?: number;
  availabilityTtlSeconds?: number;
  pool?: SimplePool;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function secretKeyFrom(value: string | Uint8Array | undefined): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (!value?.trim()) return generateSecretKey();
  const trimmed = value.trim();
  if (/^[a-f0-9]{64}$/i.test(trimmed)) {
    const bytes = new Uint8Array(32);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Number.parseInt(trimmed.slice(index * 2, index * 2 + 2), 16);
    }
    return bytes;
  }
  if (trimmed.startsWith("nsec")) {
    const decoded = nip19.decode(trimmed);
    if (decoded.type !== "nsec") throw new Error("Expected an nsec Nostr secret key");
    return decoded.data;
  }
  throw new Error("Nostr secret key must be 64 hex characters or an nsec value");
}

function contentFor(record: PublishedTorrentRecord): NostrPublishedContent {
  return {
    schema: TORRENTIAL_NOSTR_SCHEMA,
    title: record.title,
    infoHash: normalizeInfoHash(record.infoHash),
    magnet: record.magnet,
    description: record.description,
    tags: record.tags,
    sizeBytes: record.sizeBytes,
    filesCount: record.filesCount,
    category: record.category,
    publishedAt: record.publishedAt || nowSeconds(),
    active: record.active,
    availableUntil: record.availableUntil,
  };
}

function availabilityUntil(record: PublishedTorrentRecord, ttlSeconds: number): number {
  return record.availableUntil ?? nowSeconds() + ttlSeconds;
}

function availabilityContentFor(record: PublishedTorrentRecord, ttlSeconds: number): NostrAvailabilityContent {
  return {
    schema: TORRENTIAL_AVAILABILITY_SCHEMA,
    title: record.title,
    infoHash: normalizeInfoHash(record.infoHash),
    magnet: record.magnet,
    tags: record.tags,
    sizeBytes: record.sizeBytes,
    filesCount: record.filesCount,
    category: record.category,
    active: record.active,
    availableUntil: availabilityUntil(record, ttlSeconds),
    publishedAt: record.publishedAt || nowSeconds(),
  };
}

function tagsFor(record: PublishedTorrentRecord): string[][] {
  const infoHash = normalizeInfoHash(record.infoHash);
  return [
    ["d", infoHash],
    ["x", infoHash],
    ["t", "torrential"],
    ["t", "torrential-publish"],
    ...record.tags.map((tag) => ["t", tag]),
    ["title", record.title],
  ];
}

function trackerTags(record: PublishedTorrentRecord): string[][] {
  try {
    const params = new URL(record.magnet).searchParams;
    return params.getAll("tr").map((tracker) => ["tracker", tracker]);
  } catch {
    return [];
  }
}

function tokenTags(record: PublishedTorrentRecord): string[][] {
  return searchTokens([record.title, record.category, record.description ?? "", ...record.tags].join(" ")).map((token) => [
    "q",
    token,
  ]);
}

function availabilityTagsFor(record: PublishedTorrentRecord, ttlSeconds: number): string[][] {
  const until = availabilityUntil(record, ttlSeconds);
  return [
    ["d", normalizeInfoHash(record.infoHash)],
    ["x", normalizeInfoHash(record.infoHash)],
    ["t", "torrential"],
    ["t", "torrential-active"],
    ...record.tags.map((tag) => ["t", tag]),
    ...tokenTags(record),
    ["title", record.title],
    ["expiration", String(until)],
  ];
}

function nip35TagsFor(record: PublishedTorrentRecord): string[][] {
  return [
    ["title", record.title],
    ["x", normalizeInfoHash(record.infoHash)],
    ...trackerTags(record),
    ...record.tags.map((tag) => ["t", tag]),
  ];
}

export function createNostrPublishEvent(
  input: PublishTorrentInput | PublishedTorrentRecord,
  secretKey: string | Uint8Array,
): VerifiedEvent {
  const record = createPublishedRecord(input);
  return finalizeEvent(
    {
      kind: NOSTR_TORRENT_KIND,
      created_at: record.publishedAt,
      tags: tagsFor(record),
      content: JSON.stringify(contentFor(record)),
    },
    secretKeyFrom(secretKey),
  );
}

export function createNip35TorrentEvent(
  input: PublishTorrentInput | PublishedTorrentRecord,
  secretKey: string | Uint8Array,
): VerifiedEvent {
  const record = createPublishedRecord(input);
  return finalizeEvent(
    {
      kind: NIP35_TORRENT_KIND,
      created_at: record.publishedAt,
      tags: nip35TagsFor(record),
      content: record.description ?? "",
    },
    secretKeyFrom(secretKey),
  );
}

export function createNostrAvailabilityEvent(
  input: PublishTorrentInput | PublishedTorrentRecord,
  secretKey: string | Uint8Array,
  ttlSeconds = 900,
): VerifiedEvent {
  const record = createPublishedRecord(input);
  return finalizeEvent(
    {
      kind: NOSTR_AVAILABILITY_KIND,
      created_at: record.publishedAt,
      tags: availabilityTagsFor(record, ttlSeconds),
      content: JSON.stringify(availabilityContentFor(record, ttlSeconds)),
    },
    secretKeyFrom(secretKey),
  );
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function recordFromNostrEvent(event: Event): PublishedTorrentRecord | null {
  if (![NOSTR_TORRENT_KIND, NIP35_TORRENT_KIND, NOSTR_AVAILABILITY_KIND].includes(event.kind)) return null;
  if (!verifyEvent(event)) return null;
  if (event.kind === NIP35_TORRENT_KIND) return recordFromNip35Event(event);
  if (event.kind === NOSTR_AVAILABILITY_KIND) return recordFromAvailabilityEvent(event);
  if (!event.tags.some((tag) => tag[0] === "t" && tag[1] === "torrential")) return null;

  let content: Partial<NostrPublishedContent>;
  try {
    content = JSON.parse(event.content) as Partial<NostrPublishedContent>;
  } catch {
    return null;
  }
  if (content.schema !== TORRENTIAL_NOSTR_SCHEMA || !content.title || !content.magnet) return null;

  const record = createPublishedRecord({
    title: content.title,
    magnet: content.magnet,
    description: content.description,
    tags: stringArray(content.tags),
    sizeBytes: typeof content.sizeBytes === "number" ? content.sizeBytes : undefined,
    filesCount: typeof content.filesCount === "number" ? content.filesCount : undefined,
    category: content.category,
    publishedAt: typeof content.publishedAt === "number" ? content.publishedAt : event.created_at,
    active: content.active ?? true,
    availableUntil: typeof content.availableUntil === "number" ? content.availableUntil : undefined,
  });

  return {
    ...record,
    publisher: event.pubkey,
    discoveryUrls: [`nostr:${event.id}`],
  };
}

function firstTag(event: Event, name: string): string | undefined {
  return event.tags.find((tag) => tag[0] === name)?.[1];
}

function tagValues(event: Event, name: string): string[] {
  return event.tags.filter((tag) => tag[0] === name && tag[1]).map((tag) => tag[1]!);
}

function magnetFromNip35(infoHash: string, title: string, trackers: string[]): string {
  const trackerParams = trackers.map((tracker) => `&tr=${encodeURIComponent(tracker)}`).join("");
  return `${buildMagnet(infoHash, title)}${trackerParams}`;
}

function recordFromNip35Event(event: Event): PublishedTorrentRecord | null {
  const infoHash = firstTag(event, "x");
  const title = firstTag(event, "title") ?? infoHash;
  if (!infoHash || !title) return null;
  const files = event.tags.filter((tag) => tag[0] === "file");
  const sizeBytes = files.reduce((total, tag) => total + Number.parseInt(tag[2] ?? "0", 10), 0);
  const tags = tagValues(event, "t");
  const record = createPublishedRecord({
    title,
    magnet: magnetFromNip35(normalizeInfoHash(infoHash), title, tagValues(event, "tracker")),
    description: event.content || undefined,
    tags,
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
    filesCount: files.length || undefined,
    category: tags[0] ?? "Nostr Torrent",
    publishedAt: event.created_at,
    active: false,
  });
  return {
    ...record,
    publisher: event.pubkey,
    discoveryUrls: [`nostr:${event.id}`],
  };
}

function recordFromAvailabilityEvent(event: Event): PublishedTorrentRecord | null {
  if (!event.tags.some((tag) => tag[0] === "t" && tag[1] === "torrential-active")) return null;
  let content: Partial<NostrAvailabilityContent>;
  try {
    content = JSON.parse(event.content) as Partial<NostrAvailabilityContent>;
  } catch {
    return null;
  }
  if (content.schema !== TORRENTIAL_AVAILABILITY_SCHEMA || !content.title || !content.magnet) return null;
  const record = createPublishedRecord({
    title: content.title,
    magnet: content.magnet,
    tags: stringArray(content.tags),
    sizeBytes: typeof content.sizeBytes === "number" ? content.sizeBytes : undefined,
    filesCount: typeof content.filesCount === "number" ? content.filesCount : undefined,
    category: content.category,
    publishedAt: typeof content.publishedAt === "number" ? content.publishedAt : event.created_at,
    active: content.active ?? true,
    availableUntil: typeof content.availableUntil === "number" ? content.availableUntil : expirationFrom(event),
  });
  return {
    ...record,
    publisher: event.pubkey,
    discoveryUrls: [`nostr:${event.id}`],
  };
}

function expirationFrom(event: Event): number | undefined {
  const raw = firstTag(event, "expiration");
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isActive(record: PublishedTorrentRecord): boolean {
  return record.active && (record.availableUntil === undefined || record.availableUntil > nowSeconds());
}

function searchTokens(query: string): string[] {
  return [
    ...new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .map((token) => token.trim())
        .filter((token) => token.length >= 2)
        .slice(0, 8),
    ),
  ];
}

function exactHash(query: string): string | null {
  const trimmed = query.trim();
  return /^[a-f0-9]{40}$/i.test(trimmed) ? normalizeInfoHash(trimmed) : null;
}

export class NostrDiscoveryProvider implements DiscoveryProvider {
  readonly id = "nostr";
  readonly label = "Nostr Public Relays";
  private readonly relays: string[];
  private readonly secretKey: Uint8Array;
  private readonly maxWaitMs: number;
  private readonly availabilityTtlSeconds: number;
  private readonly pool: SimplePool;

  constructor(options: NostrDiscoveryProviderOptions = {}) {
    this.relays = options.relays?.length ? options.relays : DEFAULT_NOSTR_RELAYS;
    this.secretKey = secretKeyFrom(options.secretKey);
    this.maxWaitMs = options.maxWaitMs ?? 4000;
    this.availabilityTtlSeconds = options.availabilityTtlSeconds ?? 900;
    this.pool = options.pool ?? new SimplePool();
  }

  async publish(input: PublishTorrentInput | PublishedTorrentRecord): Promise<ProviderPublishResult> {
    const events = this.eventsFor(input);
    const attempts = await Promise.allSettled(
      events.flatMap((event) => this.pool.publish(this.relays, event, { maxWait: this.maxWaitMs })),
    );
    const publishedCount = attempts.filter((attempt) => attempt.status === "fulfilled").length;
    if (publishedCount === 0) {
      return {
        providerId: this.id,
        status: "failed",
        error: attempts
          .map((attempt) => (attempt.status === "rejected" ? String(attempt.reason) : "relay rejected event"))
          .join("; "),
      };
    }
    return {
      providerId: this.id,
      status: "published",
      discoveryUrl: `nostr:${events[0]!.id}`,
    };
  }

  async withdraw(input: PublishTorrentInput | PublishedTorrentRecord): Promise<ProviderPublishResult> {
    return this.publish({ ...createPublishedRecord(input), active: false, availableUntil: nowSeconds() });
  }

  async search(request: DiscoverySearchRequest): Promise<PublishedTorrentRecord[]> {
    const filter = filterFor(request);

    const events = await this.pool.querySync(this.relays, filter, { maxWait: this.maxWaitMs });
    return dedupeByHash(
      events
        .map((event) => recordFromNostrEvent(event))
        .filter((record): record is PublishedTorrentRecord => Boolean(record))
        .filter((record) => (request.activeOnly ? isActive(record) : true)),
    );
  }

  publicKey(): string {
    return getPublicKey(this.secretKey);
  }

  close(): void {
    this.pool.close(this.relays);
  }

  private eventsFor(input: PublishTorrentInput | PublishedTorrentRecord): VerifiedEvent[] {
    const record = createPublishedRecord(input);
    return [
      createNostrPublishEvent(record, this.secretKey),
      createNip35TorrentEvent(record, this.secretKey),
      createNostrAvailabilityEvent(record, this.secretKey, this.availabilityTtlSeconds),
    ];
  }
}

function dedupeByHash(records: PublishedTorrentRecord[]): PublishedTorrentRecord[] {
  const byHash = new Map<string, PublishedTorrentRecord>();
  for (const record of records) {
    const existing = byHash.get(record.infoHash);
    if (!existing || recordScore(record) > recordScore(existing)) byHash.set(record.infoHash, record);
  }
  return [...byHash.values()].sort((a, b) => recordScore(b) - recordScore(a));
}

function recordScore(record: PublishedTorrentRecord): number {
  return (isActive(record) ? 1_000_000_000_000 : 0) + record.publishedAt;
}

function filterFor(request: DiscoverySearchRequest): Filter {
  const hash = exactHash(request.query);
  if (hash) {
    return {
      kinds: [NOSTR_TORRENT_KIND, NIP35_TORRENT_KIND, NOSTR_AVAILABILITY_KIND],
      "#x": [hash],
      limit: Math.max(request.limit ?? 50, 50),
    };
  }
  if (request.activeOnly) {
    const tokens = searchTokens(request.query);
    const filter: Filter = {
      kinds: [NOSTR_AVAILABILITY_KIND],
      "#t": ["torrential-active"],
      limit: Math.max(request.limit ?? 50, 50),
    };
    if (tokens.length > 0) filter["#q"] = tokens;
    return filter;
  }
  return {
    kinds: [NOSTR_TORRENT_KIND, NIP35_TORRENT_KIND],
    "#t": ["torrential"],
    limit: Math.max(request.limit ?? 50, 50),
  };
}
