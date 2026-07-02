import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DownloadJob, HostedTorrent, SeedJob } from "../domain/types.js";

export interface QueueState {
  jobs: DownloadJob[];
  seeds: SeedJob[];
  hosted: HostedTorrent[];
}

export interface QueueStore {
  load(): QueueState;
  save(state: QueueState): void;
}

export class MemoryQueueStore implements QueueStore {
  private state: QueueState;

  constructor(initialState: QueueState = emptyQueueState()) {
    this.state = cloneState(initialState);
  }

  load(): QueueState {
    return cloneState(this.state);
  }

  save(state: QueueState): void {
    this.state = cloneState(state);
  }
}

export class JsonQueueStore implements QueueStore {
  private constructor(private readonly path: string, private state: QueueState) {}

  static async open(path: string): Promise<JsonQueueStore> {
    mkdirSync(dirname(path), { recursive: true });
    const state = existsSync(path) ? parseState(readFileSync(path, "utf8")) : emptyQueueState();
    return new JsonQueueStore(path, state);
  }

  load(): QueueState {
    return cloneState(this.state);
  }

  save(state: QueueState): void {
    this.state = cloneState(state);
    writeFileSync(this.path, `${JSON.stringify(this.state, null, 2)}\n`, "utf8");
  }
}

export function emptyQueueState(): QueueState {
  return { jobs: [], seeds: [], hosted: [] };
}

function cloneState(state: QueueState): QueueState {
  return {
    jobs: state.jobs.map((job) => ({ ...job })),
    seeds: state.seeds.map((seed) => ({ ...seed })),
    hosted: state.hosted.map((torrent) => ({ ...torrent })),
  };
}

function parseState(raw: string): QueueState {
  const parsed = JSON.parse(stripBom(raw)) as Partial<QueueState>;
  return {
    jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
    seeds: Array.isArray(parsed.seeds) ? parsed.seeds : [],
    hosted: Array.isArray(parsed.hosted) ? parsed.hosted : [],
  };
}

function stripBom(value: string): string {
  return value.charCodeAt(0) === 0xfeff ? value.slice(1) : value;
}
