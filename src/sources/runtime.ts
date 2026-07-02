import { createDefaultSources, type DefaultSourceOptions } from "./defaults.js";
import type { SourceAdapter } from "./types.js";

export interface RuntimeSourceOptions extends DefaultSourceOptions {
  configured?: SourceAdapter[];
}

export function buildRuntimeSources(options: RuntimeSourceOptions = {}): SourceAdapter[] {
  return mergeSourceAdapters([
    ...createDefaultSources(options),
    ...(options.configured ?? []),
  ]);
}

function mergeSourceAdapters(sources: SourceAdapter[]): SourceAdapter[] {
  const byId = new Map<string, SourceAdapter>();
  for (const source of sources) {
    if (byId.has(source.id)) byId.delete(source.id);
    byId.set(source.id, source);
  }
  return [...byId.values()];
}
