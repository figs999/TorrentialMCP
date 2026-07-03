export type SourceType = "publicIndex" | "privateTracker" | "rss" | "api" | "custom";

export type SourceCapability = "search" | "browse" | "inspect" | "credentials" | "categories";

export interface TorrentResult {
  resultId: string;
  title: string;
  source: string;
  sourceLabel: string;
  sourceUrl?: string;
  infoHash: string;
  magnet: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  addedAt?: number;
  filesCount?: number;
  category?: string;
  availability?: {
    active: boolean;
    availableUntil?: number;
    source?: string;
  };
  rankSignals: {
    seeders: number;
    leechers: number;
    ageScore: number;
  };
  provenance: {
    source: string;
    adapterType: SourceType;
    fetchedAt: string;
  };
}

export interface SearchRequest {
  query: string;
  sources?: string[];
  category?: string;
  limit?: number;
  sort?: "health" | "seeders" | "recent";
  minSeeders?: number;
  maxSizeBytes?: number;
  includePrivate?: boolean;
}

export interface SourceState {
  loading: boolean;
  error: string | null;
  code: string | null;
  count: number;
}

export interface SearchResponse {
  query: string;
  results: TorrentResult[];
  sourceStatus: Record<string, SourceState>;
}

export type JobStatus = "queued" | "downloading" | "paused" | "completed" | "failed" | "cancelled";

export type JobExecutionMode = "local";
export type ExecutionLocality = "local";

export interface DownloadJob {
  jobId: string;
  title: string;
  magnet: string;
  infoHash: string;
  destination: string;
  executionMode: JobExecutionMode;
  locality: ExecutionLocality;
  assignedWorkerId?: string;
  workerEndpoint?: string;
  assignedAt?: string;
  status: JobStatus;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSecond: number;
  uploadSpeedBytesPerSecond: number;
  peers: number;
  etaSeconds?: number;
  selectedFiles?: string[];
  labels: string[];
  error?: string;
  seedAfterComplete: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SeedStatus = "queued" | "seeding" | "paused" | "missing" | "failed";

export interface SeedJob {
  seedJobId: string;
  infoHash: string;
  title: string;
  magnet: string;
  path?: string;
  executionMode: JobExecutionMode;
  locality: ExecutionLocality;
  assignedWorkerId?: string;
  workerEndpoint?: string;
  assignedAt?: string;
  status: SeedStatus;
  uploadedBytes: number;
  uploadSpeedBytesPerSecond: number;
  peers: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export type HostedTorrentStatus = "queued" | "hosting" | "hosted" | "paused" | "failed";

export interface HostedTorrent {
  hostedTorrentId: string;
  infoHash?: string;
  name: string;
  path: string;
  magnet?: string;
  status: HostedTorrentStatus;
  executionMode: JobExecutionMode;
  locality: ExecutionLocality;
  assignedWorkerId?: string;
  workerEndpoint?: string;
  assignedAt?: string;
  trackers?: string[];
  private?: boolean;
  comment?: string;
  pieceLength?: number;
  seedImmediately: boolean;
  torrentFilePath?: string;
  seedJobId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TorrentialInitializeResponse {
  status: "ready";
  mode: "local";
  message: string;
  downloadDir: string;
}
