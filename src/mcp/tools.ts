import type { DiscoveryService } from "../discovery/index.js";
import type { TorrentialInitializeResponse } from "../domain/types.js";
import type { SearchService } from "../search/searchService.js";
import { buildMagnet, parseMagnet } from "../torrent/magnet.js";
import type { QueueService } from "../worker/queueService.js";

export interface ToolHandlerDeps {
  search: SearchService;
  queue: QueueService;
  discovery?: DiscoveryService;
}

export interface DownloadToolInput {
  resultId?: string;
  magnet?: string;
  infoHash?: string;
  title?: string;
  destination?: string;
  selectedFiles?: string[];
  priority?: "low" | "normal" | "high";
  labels?: string[];
  seedAfterComplete?: boolean;
}

export interface PublishToolInput {
  hostedTorrentId?: string;
  resultId?: string;
  magnet?: string;
  infoHash?: string;
  title?: string;
  description?: string;
  tags?: string[];
  sizeBytes?: number;
  filesCount?: number;
  category?: string;
  active?: boolean;
  availabilityTtlSeconds?: number;
}

export function createToolHandlers(deps: ToolHandlerDeps) {
  return {
    async initialize(_input: Record<string, never>): Promise<TorrentialInitializeResponse> {
      return {
        status: "ready",
        mode: "local",
        message: "Torrential is ready. Search, download, host, and seed operations run in this local MCP process.",
        downloadDir: deps.queue.defaultDestination(),
      };
    },

    async search(input: Parameters<SearchService["search"]>[0]) {
      return deps.search.search(input);
    },

    async inspect(input: { resultId?: string; magnet?: string; infoHash?: string }) {
      const result = input.resultId ? deps.search.getResult(input.resultId) : undefined;
      const magnet = input.magnet ?? result?.magnet;
      const parsed = magnet ? parseMagnet(magnet) : null;
      const infoHash = input.infoHash ?? result?.infoHash ?? parsed?.infoHash;
      if (!infoHash) throw new Error("inspect requires a resultId, magnet, or infoHash");
      return {
        infoHash,
        title: result?.title ?? parsed?.name ?? infoHash,
        magnet,
        source: result?.source,
        sourceLabel: result?.sourceLabel,
        sizeBytes: result?.sizeBytes ?? 0,
        seeders: result?.seeders ?? 0,
        leechers: result?.leechers ?? 0,
        files: [],
        warnings: result ? [] : ["Metadata is limited until the torrent engine fetches torrent metadata."],
      };
    },

    async download(input: DownloadToolInput) {
      const result = input.resultId ? deps.search.getResult(input.resultId) : undefined;
      const title = result?.title ?? input.title ?? input.infoHash;
      const magnet = input.magnet ?? result?.magnet ?? (input.infoHash ? buildMagnet(input.infoHash, title ?? input.infoHash) : undefined);
      if (!magnet) throw new Error("download requires a magnet, infoHash, or known resultId");
      const parsed = parseMagnet(magnet);
      if (!parsed) throw new Error("Invalid magnet URI");
      return deps.queue.download({
        magnet,
        title: title ?? parsed.name,
        destination: input.destination,
        selectedFiles: input.selectedFiles,
        labels: input.labels,
        seedAfterComplete: input.seedAfterComplete,
      });
    },

    async status(input: { jobId?: string }) {
      return {
        jobs: input.jobId
          ? [deps.queue.status(input.jobId)].filter((job) => job !== undefined)
          : deps.queue.jobsList(),
        seeds: deps.queue.seeds(),
        hosted: deps.queue.hostedList(),
      };
    },

    async pause(input: { jobId: string }) {
      return deps.queue.pause(input.jobId);
    },

    async resume(input: { jobId: string }) {
      return deps.queue.resume(input.jobId);
    },

    async cancel(input: { jobId: string }) {
      return deps.queue.cancel(input.jobId);
    },

    async retry(input: { jobId: string }) {
      return deps.queue.retry(input.jobId);
    },

    async host(input: Parameters<QueueService["host"]>[0]) {
      return deps.queue.host(input);
    },

    async publish(input: PublishToolInput) {
      if (!deps.discovery) throw new Error("No discovery providers are configured");

      const hosted = input.hostedTorrentId ? deps.queue.hostedStatus(input.hostedTorrentId) : undefined;
      if (input.hostedTorrentId && !hosted) throw new Error(`Unknown hosted torrent: ${input.hostedTorrentId}`);

      const result = input.resultId ? deps.search.getResult(input.resultId) : undefined;
      if (input.resultId && !result) throw new Error(`Unknown search result: ${input.resultId}`);

      const title = input.title ?? hosted?.name ?? result?.title ?? input.infoHash;
      const magnet =
        input.magnet ??
        hosted?.magnet ??
        result?.magnet ??
        (input.infoHash ? buildMagnet(input.infoHash, title ?? input.infoHash) : undefined);
      if (!magnet) throw new Error("publish requires a hostedTorrentId, resultId, magnet, or infoHash");
      const parsed = parseMagnet(magnet);
      if (!parsed) throw new Error("Invalid magnet URI");

      return deps.discovery.publish({
        title: title ?? parsed.name ?? parsed.infoHash,
        magnet,
        description: input.description,
        tags: input.tags,
        sizeBytes: input.sizeBytes ?? result?.sizeBytes,
        filesCount: input.filesCount ?? result?.filesCount,
        category: input.category ?? result?.category,
        active: input.active ?? true,
        availabilityTtlSeconds: input.availabilityTtlSeconds,
      });
    },

    async seed(input: { magnet: string; title?: string; path?: string }) {
      return deps.queue.seed(input);
    },

    async unseed(input: { seedJobId: string }) {
      return deps.queue.unseed(input.seedJobId);
    },

    async unhost(input: { hostedTorrentId: string }) {
      const hosted = deps.queue.hostedStatus(input.hostedTorrentId);
      const stopped = await deps.queue.unhost(input.hostedTorrentId);
      if (!deps.discovery || !hosted?.magnet) return stopped;
      try {
        const withdrawn = await deps.discovery.withdraw({
          title: hosted.name,
          magnet: hosted.magnet,
          tags: ["torrential"],
          active: false,
        });
        return { ...stopped, availabilityWithdrawn: withdrawn.published };
      } catch (error) {
        return {
          ...stopped,
          availabilityWithdrawn: false,
          availabilityWithdrawError: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}
