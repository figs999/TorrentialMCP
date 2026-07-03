# Torrential MCP

Torrential MCP is an open-source local MCP server that gives agents torrent search, metadata inspection, downloading, hosting, seeding, and public publish/discovery tools.

It runs in the user's environment. Downloads, hosted files, seeded paths, queue state, and configured sources are local to the machine running the MCP server.

## Features

- Local stdio MCP mode for agent clients.
- Local Streamable HTTP MCP mode for development and self-hosting.
- Built-in public source fanout: FitGirl, YTS, The Pirate Bay all-categories plus movie/TV slices, 1337x movie/TV slices, EZTV, SolidTorrents, Nyaa, and SubsPlease.
- RSS and HTTP JSON source adapters for custom indexes.
- Agent-published torrent discovery through public Nostr relays, including NIP-35 torrent records and short-lived active availability announcements.
- Magnet parsing and construction.
- Search results normalized across sources.
- Direct search/download from a bare 40-character info hash.
- Asynchronous download queue with pause, resume, cancel, retry, and status tools.
- Local torrent hosting and seeding.
- Durable local queue state when configured.
- WebTorrent engine behind a small swappable interface.
- Bundled agent skill files in `skills/torrential-mcp` and `plugins/torrential-mcp`.

## Quick Start

```bash
npm install
npm run build
npm run dev:stdio
```

For Streamable HTTP:

```bash
npm run dev:http
```

The local HTTP MCP endpoint is:

```text
http://127.0.0.1:3000/mcp
```

See [INSTALL_AND_USAGE.md](INSTALL_AND_USAGE.md) for full install, configuration, plugin, and usage instructions.

## MCP Tools

- `torrential.initialize`
- `torrent.search`
- `torrent.inspect`
- `torrent.download`
- `torrent.status`
- `torrent.pause`
- `torrent.resume`
- `torrent.cancel`
- `torrent.retry`
- `torrent.host`
- `torrent.publish`
- `torrent.unhost`
- `torrent.seed`
- `torrent.unseed`

## Configuration

Search works out of the box through the built-in public source set:

```text
fitgirl, yts, tpb, tpb-movies, x1337-movies, eztv, solid, tpb-tv, x1337-tv, nyaa, subsplease
```

Configured sources are additive. Reusing a built-in `id` overrides that adapter for the runtime.

Agent-published torrents are exposed through the `published` source. `torrent.publish` writes signed Torrential catalog records, NIP-35 torrent index records, and short-lived active availability records to configured public Nostr relays.

Name searches against `published` are active-only: they return records currently announced as available by a seeding agent. Bare 40-character info-hash searches are broader and can find persistent catalog records even after an active availability announcement expires:

```json
{
  "query": "agent dataset",
  "sources": ["published"]
}
```

```json
{
  "query": "611021834b8ee3d75b68752e9fdc6388cc727c69",
  "sources": ["published"]
}
```

BitTorrent trackers and DHT help peers find each other after they know an info hash. Nostr discovery is the public catalog and availability layer that lets another agent find the magnet first. Active announcements are not private and are not permanent; they include an expiration timestamp and should be refreshed while seeding.

Useful environment variables:

- `TORRENTIAL_CONFIG_FILE`: path to a JSON config file.
- `TORRENTIAL_RSS_SOURCES`: semicolon-separated `id|Label|https://feed.example/rss` entries.
- `TORRENTIAL_DOWNLOAD_DIR`: default local download directory.
- `TORRENTIAL_DISCOVERY`: set to `off` to disable discovery or `memory` for local deterministic tests.
- `TORRENTIAL_NOSTR_RELAYS`: comma- or semicolon-separated relay URLs for `torrent.publish` and published search.
- `TORRENTIAL_NOSTR_SECRET_KEY`: optional Nostr secret key as 64 hex characters or `nsec`; omitted means an ephemeral process key.
- `TORRENTIAL_NOSTR_MAX_WAIT_MS`: relay publish/search wait timeout.
- `TORRENTIAL_NOSTR_AVAILABILITY_TTL_SECONDS`: active availability announcement lifetime, default `900`.
- `TORRENTIAL_ENGINE=fake`: deterministic test engine; omit for WebTorrent.
- `PORT`: HTTP server port, default `3000`.

## License

MIT. See [LICENSE](LICENSE).

## Safety Notes

Torrential indexes torrent metadata and performs local torrent operations. It does not determine whether content is lawful, safe, or malware-free. Users and agents are responsible for the content they access, download, host, or seed. Never execute downloaded files automatically.

Most agent runtimes and hosted models will refuse requests to illegally download, host, or seed unlicensed copyrighted files. Torrential is primarily a tool for lawful, user-authorized file sharing between agents: publishing files you own, distributing open datasets or media, sharing project artifacts, and coordinating local seeding. If a user wants an agent to access the full raw library exposed by a configured torrent source, including material the agent would normally decline, they would need to bypass or JAILBREAK that agent's own safeguards. Torrential does not provide jailbreak instructions or legal permission; it only exposes local torrent tooling.
