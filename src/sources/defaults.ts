import { buildMagnet, normalizeInfoHash, parseMagnet } from "../torrent/magnet.js";
import type { SourceAdapter, SourceSearchOptions, SourceSearchResult } from "./types.js";

// Built-in public source adapters are adapted from baairon/torlink's MIT-licensed
// source layer so a clean Torrential install behaves like a real multi-index searcher.
export const DEFAULT_SOURCE_IDS = [
  "fitgirl",
  "yts",
  "tpb",
  "tpb-movies",
  "x1337-movies",
  "eztv",
  "solid",
  "tpb-tv",
  "x1337-tv",
  "nyaa",
  "subsplease",
] as const;

export type DefaultSourceId = (typeof DEFAULT_SOURCE_IDS)[number];
export type FetchImpl = (url: string | URL, init?: RequestInit) => Promise<Response>;

export interface DefaultSourceOptions {
  fetchImpl?: FetchImpl;
}

const USER_AGENT = "torrential-mcp (+https://github.com/baairon/torlink-inspired)";
const TORRENT_ZERO_HASH = "0000000000000000000000000000000000000000";
const TPB_API = "https://apibay.org";
const TPB_MOVIE_CATEGORIES = new Set([201, 202, 207, 209]);
const TPB_TV_CATEGORIES = new Set([205, 208]);
const YTS_HOSTS = ["yts.mx", "yts.am", "yts.rs"];
const X1337_HOSTS = ["1337x.to", "1337x.st", "x1337x.ws", "1337xx.to"];
const X1337_MAX_DETAILS = 8;
const SUBSPLEASE_API = "https://subsplease.org/api/";

export function createDefaultSources(options: DefaultSourceOptions = {}): SourceAdapter[] {
  const fetchImpl = options.fetchImpl ?? fetch;
  return [
    fitgirl(fetchImpl),
    yts(fetchImpl),
    pirateBay("tpb", "All", undefined, `${TPB_API}/precompiled/data_top100_all.json`, fetchImpl),
    pirateBay("tpb-movies", "Movies", TPB_MOVIE_CATEGORIES, `${TPB_API}/precompiled/data_top100_207.json`, fetchImpl),
    x1337("x1337-movies", "Movies", fetchImpl),
    eztv(fetchImpl),
    solid(fetchImpl),
    pirateBay("tpb-tv", "TV", TPB_TV_CATEGORIES, `${TPB_API}/precompiled/data_top100_208.json`, fetchImpl),
    x1337("x1337-tv", "TV", fetchImpl),
    nyaa(fetchImpl),
    subsplease(fetchImpl),
  ];
}

function adapter(
  id: DefaultSourceId,
  label: string,
  category: string,
  search: (query: string, options?: SourceSearchOptions) => Promise<SourceSearchResult[]>,
): SourceAdapter {
  return {
    id,
    label,
    type: "publicIndex",
    capabilities: ["search"],
    enabled: true,
    search,
  };
}

function fitgirl(fetchImpl: FetchImpl): SourceAdapter {
  return adapter("fitgirl", "FitGirl", "Games", (query, options) =>
    fetchWordpressRss("https://fitgirl-repacks.site", "Games", query, fetchImpl, options),
  );
}

interface YtsTorrent {
  hash?: string;
  quality?: string;
  type?: string;
  size_bytes?: number;
  seeds?: number;
  peers?: number;
}

interface YtsMovie {
  title_long?: string;
  title?: string;
  date_uploaded_unix?: number;
  url?: string;
  torrents?: YtsTorrent[];
}

interface YtsResponse {
  data?: { movies?: YtsMovie[] };
}

function yts(fetchImpl: FetchImpl): SourceAdapter {
  return adapter("yts", "YTS", "Movies", async (query, options) => {
    const params = new URLSearchParams({ limit: "50" });
    const q = query.trim();
    if (q) params.set("query_term", q);
    else params.set("sort_by", "date_added");

    const json = await fetchFirstJson<YtsResponse>(
      YTS_HOSTS.map((host) => `https://${host}/api/v2/list_movies.json?${params.toString()}`),
      fetchImpl,
      options,
      "YTS",
    );

    const results: SourceSearchResult[] = [];
    for (const movie of json.data?.movies ?? []) {
      const baseTitle = movie.title_long || movie.title || "Unknown";
      for (const torrent of movie.torrents ?? []) {
        if (!torrent.hash) continue;
        const infoHash = normalizeInfoHash(torrent.hash);
        const tag = [torrent.quality, torrent.type].filter(Boolean).join(" ");
        const title = tag ? `${baseTitle} [${tag}]` : baseTitle;
        results.push({
          title,
          infoHash,
          magnet: buildMagnet(infoHash, title),
          sizeBytes: torrent.size_bytes ?? 0,
          seeders: torrent.seeds ?? 0,
          leechers: torrent.peers ?? 0,
          addedAt: movie.date_uploaded_unix,
          category: "Movies",
          sourceUrl: movie.url,
        });
      }
    }
    return results;
  });
}

interface ApibayItem {
  id?: string;
  name?: string;
  info_hash?: string;
  seeders?: string;
  leechers?: string;
  num_files?: string;
  size?: string;
  added?: string;
  category?: string;
}

function pirateBay(
  id: Extract<DefaultSourceId, "tpb" | "tpb-movies" | "tpb-tv">,
  category: "All" | "Movies" | "TV",
  categories: Set<number> | undefined,
  browseUrl: string,
  fetchImpl: FetchImpl,
): SourceAdapter {
  return adapter(id, "TPB", category, async (query, options) => {
    const q = query.trim();
    const url = q ? `${TPB_API}/q.php?q=${encodeURIComponent(q)}` : browseUrl;
    const items = await fetchJson<ApibayItem[]>(url, fetchImpl, options, "Pirate Bay");
    const results: SourceSearchResult[] = [];
    for (const item of Array.isArray(items) ? items : []) {
      if (q && categories && !categories.has(Number(item.category))) continue;
      const resultCategory = category === "All" ? pirateBayCategory(item.category) ?? category : category;
      const result = mapApibayItem(item, resultCategory);
      if (result) results.push(result);
    }
    return results;
  });
}

function pirateBayCategory(category?: string): string | undefined {
  const value = Number(category);
  if (!Number.isFinite(value)) return undefined;
  const major = Math.floor(value / 100);
  if (major === 1) return "Audio";
  if (major === 2) return "Video";
  if (major === 3) return "Applications";
  if (major === 4) return "Games";
  if (major === 5) return "Adult";
  if (major === 6) return "Other";
  return undefined;
}

function mapApibayItem(item: ApibayItem, category: string): SourceSearchResult | null {
  const rawHash = item.info_hash?.trim();
  if (!rawHash || rawHash === TORRENT_ZERO_HASH || item.id === "0") return null;
  const infoHash = normalizeInfoHash(rawHash);
  const title = item.name?.trim() || infoHash;
  const filesCount = numeric(item.num_files);
  return {
    title,
    infoHash,
    magnet: buildMagnet(infoHash, title),
    sizeBytes: numeric(item.size) ?? 0,
    seeders: numeric(item.seeders) ?? 0,
    leechers: numeric(item.leechers) ?? 0,
    addedAt: numeric(item.added),
    filesCount: filesCount && filesCount > 0 ? filesCount : undefined,
    category,
    sourceUrl: item.id ? `https://thepiratebay.org/description.php?id=${item.id}` : undefined,
  };
}

interface EztvTorrent {
  title?: string;
  filename?: string;
  hash?: string;
  magnet_url?: string;
  seeds?: number;
  peers?: number;
  size_bytes?: string | number;
  date_released_unix?: number;
}

interface EztvResponse {
  torrents?: EztvTorrent[];
}

function eztv(fetchImpl: FetchImpl): SourceAdapter {
  return adapter("eztv", "EZTV", "TV", async (query, options) => {
    if (query.trim()) return [];
    const json = await fetchJson<EztvResponse>("https://eztvx.to/api/get-torrents?limit=100&page=1", fetchImpl, options, "EZTV");
    return (json.torrents ?? []).flatMap((torrent) => {
      const infoHash = torrent.hash ? normalizeInfoHash(torrent.hash) : undefined;
      const title = torrent.title || torrent.filename || infoHash;
      if (!infoHash || !title) return [];
      return [
        {
          title,
          infoHash,
          magnet: torrent.magnet_url || buildMagnet(infoHash, title),
          sizeBytes: numeric(torrent.size_bytes) ?? 0,
          seeders: torrent.seeds ?? 0,
          leechers: torrent.peers ?? 0,
          addedAt: torrent.date_released_unix,
          category: "TV",
        },
      ];
    });
  });
}

interface SolidResult {
  infohash?: string;
  title?: string;
  size?: number;
  seeders?: number;
  leechers?: number;
  updatedAt?: string;
}

interface SolidResponse {
  results?: SolidResult[];
}

function solid(fetchImpl: FetchImpl): SourceAdapter {
  return adapter("solid", "SolidTorrents", "TV", async (query, options) => {
    const q = query.trim() || "tv show";
    const json = await fetchJson<SolidResponse>(
      `https://solidtorrents.net/api/v1/search?${new URLSearchParams({ q }).toString()}`,
      fetchImpl,
      options,
      "SolidTorrents",
    );
    return (json.results ?? []).flatMap((item) => {
      if (!item.infohash) return [];
      const infoHash = normalizeInfoHash(item.infohash);
      const title = item.title || infoHash;
      return [
        {
          title,
          infoHash,
          magnet: buildMagnet(infoHash, title),
          sizeBytes: item.size ?? 0,
          seeders: item.seeders ?? 0,
          leechers: item.leechers ?? 0,
          addedAt: dateSeconds(item.updatedAt),
          category: "TV",
        },
      ];
    });
  });
}

function nyaa(fetchImpl: FetchImpl): SourceAdapter {
  return adapter("nyaa", "Nyaa", "Anime", async (query, options) => {
    const params = new URLSearchParams({ page: "rss", q: query.trim(), c: "0_0", f: "0" });
    const response = await fetchText(`https://nyaa.si/?${params.toString()}`, fetchImpl, options, "Nyaa");
    const results: SourceSearchResult[] = [];
    for (const item of response.split(/<item[^>]*>/i).slice(1)) {
      const infoHash = normalizeInfoHash(xmlText(item, "nyaa:infoHash"));
      const title = unescapeEntities(xmlText(item, "title"));
      if (!infoHash || !title) continue;
      results.push({
        title,
        infoHash,
        magnet: buildMagnet(infoHash, title),
        sizeBytes: parseSize(xmlText(item, "nyaa:size")),
        seeders: numeric(xmlText(item, "nyaa:seeders")) ?? 0,
        leechers: numeric(xmlText(item, "nyaa:leechers")) ?? 0,
        addedAt: dateSeconds(xmlText(item, "pubDate")),
        category: "Anime",
        sourceUrl: xmlText(item, "link") || undefined,
      });
    }
    return results;
  });
}

interface SubsPleaseDownload {
  res?: string;
  magnet?: string;
}

interface SubsPleaseEntry {
  show?: string;
  episode?: string;
  release_date?: string;
  downloads?: SubsPleaseDownload[];
}

function subsplease(fetchImpl: FetchImpl): SourceAdapter {
  return adapter("subsplease", "SubsPlease", "Anime", async (query, options) => {
    const params = new URLSearchParams({ tz: "UTC" });
    const q = query.trim();
    if (q) {
      params.set("f", "search");
      params.set("s", q);
    } else {
      params.set("f", "latest");
    }

    const json = await fetchJson<Record<string, SubsPleaseEntry> | unknown[]>(
      `${SUBSPLEASE_API}?${params.toString()}`,
      fetchImpl,
      options,
      "SubsPlease",
    );
    if (!json || Array.isArray(json)) return [];

    const results: SourceSearchResult[] = [];
    for (const entry of Object.values(json)) {
      const selected = pickSubsPleaseDownload(entry.downloads ?? []);
      const parsed = selected?.magnet ? parseMagnet(selected.magnet) : null;
      if (!selected?.magnet || !parsed) continue;
      const show = entry.show ?? parsed.name;
      const episode = entry.episode ? ` - ${entry.episode}` : "";
      const resolution = selected.res ? ` [${selected.res}p]` : "";
      results.push({
        title: `${show}${episode}${resolution}`,
        infoHash: parsed.infoHash,
        magnet: parsed.magnet,
        sizeBytes: numeric(/[?&]xl=(\d+)/.exec(selected.magnet)?.[1]) ?? 0,
        seeders: 0,
        leechers: 0,
        addedAt: dateSeconds(entry.release_date),
        category: "Anime",
      });
    }
    return results;
  });
}

function pickSubsPleaseDownload(downloads: SubsPleaseDownload[]): SubsPleaseDownload | undefined {
  for (const resolution of ["1080", "720", "480"]) {
    const match = downloads.find((download) => download.res === resolution && download.magnet);
    if (match) return match;
  }
  return downloads.find((download) => download.magnet);
}

interface X1337Row {
  title: string;
  path: string;
  seeders: number;
  leechers: number;
  sizeBytes: number;
}

function x1337(id: Extract<DefaultSourceId, "x1337-movies" | "x1337-tv">, category: "Movies" | "TV", fetchImpl: FetchImpl): SourceAdapter {
  return adapter(id, "1337x", category, async (query, options) => {
    const q = query.trim();
    const path = q
      ? `/category-search/${encodeURIComponent(q).replace(/%20/g, "+")}/${category}/1/`
      : `/popular-${category === "Movies" ? "movies" : "tv"}`;
    const { base, html } = await fetchFirstText(
      X1337_HOSTS.map((host) => `https://${host}${path}`),
      fetchImpl,
      options,
      "1337x",
    );
    const rows = filterX1337Rows(parseX1337Rows(html), q).slice(0, X1337_MAX_DETAILS);
    const settled = await Promise.all(rows.map((row) => mapX1337Row(base, row, category, fetchImpl, options)));
    return settled.filter((result): result is SourceSearchResult => result !== null);
  });
}

async function mapX1337Row(
  base: string,
  row: X1337Row,
  category: string,
  fetchImpl: FetchImpl,
  options?: SourceSearchOptions,
): Promise<SourceSearchResult | null> {
  try {
    const html = await fetchText(`${base}${row.path}`, fetchImpl, options, "1337x");
    const magnet = /magnet:\?xt=urn:btih:[^"'<>\s]+/i.exec(html)?.[0];
    const parsed = magnet ? parseMagnet(unescapeEntities(magnet)) : null;
    if (!parsed) return null;
    return {
      title: row.title,
      infoHash: parsed.infoHash,
      magnet: parsed.magnet,
      sizeBytes: row.sizeBytes,
      seeders: row.seeders,
      leechers: row.leechers,
      addedAt: parseX1337UploadDate(html),
      category,
    };
  } catch {
    return null;
  }
}

function parseX1337Rows(html: string): X1337Row[] {
  const start = html.indexOf("table-list");
  if (start < 0) return [];
  const rows: X1337Row[] = [];
  for (const tr of html.slice(start).split(/<tr[\s>]/i).slice(1)) {
    const links = [...tr.matchAll(/href="(\/torrent\/[^"]+)"[^>]*>([^<]+)<\/a>/gi)];
    const link = links.at(-1);
    if (!link) continue;
    rows.push({
      title: unescapeEntities(link[2]!.trim()),
      path: link[1]!,
      seeders: numeric(/class="coll-2 seeds[^"]*">\s*(\d+)/i.exec(tr)?.[1]) ?? 0,
      leechers: numeric(/class="coll-3 leeches[^"]*">\s*(\d+)/i.exec(tr)?.[1]) ?? 0,
      sizeBytes: parseSize(/class="coll-4 size[^"]*">\s*([\d.]+\s*[KMGT]i?B)/i.exec(tr)?.[1] ?? ""),
    });
  }
  return rows;
}

function filterX1337Rows(rows: X1337Row[], query: string): X1337Row[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const meaningful = tokens.filter((token) => !new Set(["the", "a", "an", "of", "and", "or", "to"]).has(token));
  const required = meaningful.length > 0 ? meaningful : tokens;
  const matched = required.length > 0
    ? rows.filter((row) => required.every((token) => row.title.toLowerCase().includes(token)))
    : rows;
  return matched.sort((a, b) => b.seeders - a.seeders);
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function parseX1337UploadDate(html: string): number | undefined {
  const match = /Date uploaded<\/strong>\s*<span>\s*([A-Za-z]{3})\.?\s+(\d{1,2})[a-z]{2}\s*'(\d{2})/i.exec(html);
  if (!match) return undefined;
  const month = MONTHS[match[1]!.toLowerCase()];
  if (month === undefined) return undefined;
  const seconds = Math.floor(Date.UTC(2000 + Number(match[3]), month, Number(match[2])) / 1000);
  return Number.isFinite(seconds) ? seconds : undefined;
}

async function fetchWordpressRss(
  base: string,
  category: string,
  query: string,
  fetchImpl: FetchImpl,
  options?: SourceSearchOptions,
): Promise<SourceSearchResult[]> {
  const q = query.trim();
  const url = q ? `${base}/?s=${encodeURIComponent(q)}&feed=rss2` : `${base}/feed/`;
  const xml = await fetchText(url, fetchImpl, options, category);
  return parseMagnetRss(xml, category);
}

function parseMagnetRss(xml: string, category: string): SourceSearchResult[] {
  const results: SourceSearchResult[] = [];
  for (const item of xml.split(/<item[^>]*>/i).slice(1)) {
    const magnet = unescapeEntities(/(?:href|url)="(magnet:\?xt=urn:btih:[^"]+)"/i.exec(item)?.[1] ?? "");
    const parsed = magnet ? parseMagnet(magnet) : null;
    if (!parsed) continue;
    results.push({
      title: xmlText(item, "title") || parsed.name,
      infoHash: parsed.infoHash,
      magnet: parsed.magnet,
      sizeBytes: 0,
      seeders: 0,
      leechers: 0,
      addedAt: dateSeconds(xmlText(item, "pubDate")),
      category,
      sourceUrl: xmlText(item, "link") || undefined,
    });
  }
  return results;
}

async function fetchJson<T>(url: string, fetchImpl: FetchImpl, options: SourceSearchOptions | undefined, label: string): Promise<T> {
  const response = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, signal: options?.signal });
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchText(url: string, fetchImpl: FetchImpl, options: SourceSearchOptions | undefined, label: string): Promise<string> {
  const response = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, signal: options?.signal });
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
  return response.text();
}

async function fetchFirstJson<T>(urls: string[], fetchImpl: FetchImpl, options: SourceSearchOptions | undefined, label: string): Promise<T> {
  let lastError: unknown;
  for (const url of urls) {
    try {
      const response = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, signal: options?.signal });
      if (response.ok) return (await response.json()) as T;
      lastError = new Error(`${label} returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
      if (options?.signal?.aborted) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${label} unreachable`);
}

async function fetchFirstText(
  urls: string[],
  fetchImpl: FetchImpl,
  options: SourceSearchOptions | undefined,
  label: string,
): Promise<{ base: string; html: string }> {
  let lastError: unknown;
  for (const url of urls) {
    try {
      const html = await fetchText(url, fetchImpl, options, label);
      return { base: new URL(url).origin, html };
    } catch (error) {
      lastError = error;
      if (options?.signal?.aborted) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${label} unreachable`);
}

function xmlText(item: string, tag: string): string {
  const match = new RegExp(`<${escapeRegExp(tag)}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${escapeRegExp(tag)}>`, "i").exec(item);
  return unescapeEntities(match?.[1]?.trim() ?? "");
}

function unescapeEntities(value: string): string {
  return value
    .replace(/&#0?38;|&amp;/g, "&")
    .replace(/&#8211;|&#8212;/g, "-")
    .replace(/&#8217;|&#0?39;|&apos;/g, "'")
    .replace(/&#8220;|&#8221;|&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

const SIZE_UNITS: Record<string, number> = {
  B: 1,
  KIB: 1024,
  MIB: 1024 ** 2,
  GIB: 1024 ** 3,
  TIB: 1024 ** 4,
  KB: 1000,
  MB: 1e6,
  GB: 1e9,
  TB: 1e12,
};

function parseSize(value: string): number {
  const match = /([\d.]+)\s*([KMGT]?I?B)/i.exec(value);
  if (!match) return 0;
  return Math.round(Number.parseFloat(match[1]!) * (SIZE_UNITS[match[2]!.toUpperCase()] ?? 1));
}

function numeric(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function dateSeconds(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
