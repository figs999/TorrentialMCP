import type { SourceAdapter } from "./types.js";

export class SourceRegistry {
  private readonly sources: SourceAdapter[];

  constructor(sources: SourceAdapter[]) {
    this.sources = sources;
  }

  all(): SourceAdapter[] {
    return [...this.sources];
  }

  enabled(): SourceAdapter[] {
    return this.sources.filter((source) => source.enabled);
  }
}
