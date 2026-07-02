---
name: torrential-mcp
description: Use when an agent needs local Torrential MCP tools for source-neutral torrent search, torrent metadata inspection, asynchronous downloading, local hosting, or seeding.
---

# Torrential MCP

Use Torrential as a local, source-neutral torrent access layer. The MCP runs in the user's environment, searches built-in and configured torrent sources, and performs downloads, hosting, and seeding from local paths. Torrential does not classify rights status; the caller is responsible for permission to access, distribute, host, or seed content.

## Workflow

1. Run `torrential.initialize` when first connecting or when you need the configured download directory.
2. Search before downloading unless the user provides a magnet URI or info hash directly.
3. Inspect a result before starting large downloads or choosing files.
4. Start downloads asynchronously and report the returned `jobId`.
5. Use `torrent.status` for progress instead of assuming completion.
6. Seed or host only when requested by the user or local workflow.

## Tool Use

- `torrential.initialize`: Check local readiness and the default download directory.
- `torrent.search`: Search built-in public sources plus configured RSS and HTTP JSON sources. The built-in source IDs are `fitgirl`, `yts`, `tpb`, `tpb-movies`, `x1337-movies`, `eztv`, `solid`, `tpb-tv`, `x1337-tv`, `nyaa`, and `subsplease`. Bare 40-character info hash queries are accepted as direct magnet identities.
- `torrent.inspect`: Inspect a known result, magnet, or info hash.
- `torrent.download`: Start a queue job from a `resultId`, `magnet`, or bare `infoHash`. `destination` is a local path in the user's environment.
- `torrent.status`: Report download jobs, seed jobs, and hosted torrents.
- `torrent.pause`, `torrent.resume`, `torrent.cancel`, `torrent.retry`: Control download jobs explicitly.
- `torrent.host`: Create and optionally seed a torrent from a local file or folder path.
- `torrent.unhost`: Stop a hosted torrent by `hostedTorrentId` and pause its linked seed job.
- `torrent.seed` and `torrent.unseed`: Join or leave a swarm for a magnet using local paths.

## Agent Guardrails

- Never execute downloaded files automatically.
- Do not claim a file is lawful, safe, or malware-free unless a separate verification tool proved it.
- Surface source, info hash, size, seeders, local destination, and warnings in user-facing summaries.
- Treat `destination`, host `path`, and seed `path` as local filesystem paths in the user's environment.
- If a source is unavailable, report that source failure while still using successful sources.
- If `sourceStatus` is empty, treat it as a server/runtime configuration problem rather than a normal no-results search.
- For private or custom sources, preserve provenance and avoid leaking credentials in responses.

## Local Configuration

Use `TORRENTIAL_CONFIG_FILE` for RSS/HTTP JSON sources and persistent queue storage, `TORRENTIAL_RSS_SOURCES` for quick RSS additions, `TORRENTIAL_DOWNLOAD_DIR` for the default download directory, and `TORRENTIAL_ENGINE=fake` only for deterministic tests.
