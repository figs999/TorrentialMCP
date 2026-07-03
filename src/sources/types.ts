import type { SourceCapability, SourceType } from "../domain/types.js";

export interface SourceSearchOptions {
  signal?: AbortSignal;
  category?: string;
  includePrivate?: boolean;
}

export interface SourceSearchResult {
  title: string;
  infoHash: string;
  magnet: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  addedAt?: number;
  filesCount?: number;
  category?: string;
  sourceUrl?: string;
  availability?: {
    active: boolean;
    availableUntil?: number;
    source?: string;
  };
}

export interface SourceAdapter {
  id: string;
  label: string;
  type: SourceType;
  capabilities: SourceCapability[];
  enabled: boolean;
  search(query: string, options?: SourceSearchOptions): Promise<SourceSearchResult[]>;
}
