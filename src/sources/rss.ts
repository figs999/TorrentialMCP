import { normalizeInfoHash } from "../torrent/magnet.js";
import type { SourceAdapter, SourceSearchResult } from "./types.js";

export type FetchImpl = (url: string | URL, init?: RequestInit) => Promise<Response>;

export interface RssSourceConfig {
  id: string;
  label: string;
  feedUrl: string;
  enabled?: boolean;
  fetchImpl?: FetchImpl;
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

function text(item: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(item);
  return match ? unescapeEntities(match[1]!.trim()) : undefined;
}

function magnetFromItem(item: string): string | undefined {
  const magnetMatch = /(?:href|url)="(magnet:\?xt=urn:btih:[^"]+)"/i.exec(item);
  return magnetMatch ? unescapeEntities(magnetMatch[1]!) : undefined;
}

function parseItems(xml: string): SourceSearchResult[] {
  const results: SourceSearchResult[] = [];
  for (const item of xml
    .split(/<item[^>]*>/i)
    .slice(1)
    .map((chunk) => chunk.split(/<\/item>/i)[0] ?? "")) {
    const magnet = magnetFromItem(item);
    const infoHash = /urn:btih:([a-z0-9]{32,40})/i.exec(magnet ?? "")?.[1];
    if (!magnet || !infoHash) continue;
    const pubDate = text(item, "pubDate");
    const result: SourceSearchResult = {
      title: text(item, "title") ?? normalizeInfoHash(infoHash),
      infoHash: normalizeInfoHash(infoHash),
      magnet,
      sizeBytes: 0,
      seeders: 0,
      leechers: 0,
    };
    const sourceUrl = text(item, "link");
    if (sourceUrl) result.sourceUrl = sourceUrl;
    if (pubDate) result.addedAt = Math.floor(new Date(pubDate).getTime() / 1000);
    results.push(result);
  }
  return results;
}

export function createRssSource(config: RssSourceConfig): SourceAdapter {
  const fetchImpl = config.fetchImpl ?? fetch;
  return {
    id: config.id,
    label: config.label,
    type: "rss",
    capabilities: ["search"],
    enabled: config.enabled ?? true,
    async search(query, options) {
      const url = new URL(config.feedUrl);
      const q = query.trim();
      if (q) url.searchParams.set("q", q);
      const response = await fetchImpl(url.toString(), { signal: options?.signal });
      if (!response.ok) throw new Error(`${config.label} RSS returned HTTP ${response.status}`);
      return parseItems(await response.text());
    },
  };
}
