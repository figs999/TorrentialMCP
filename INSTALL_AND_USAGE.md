# Install and Usage

This guide gets Torrential MCP running locally for agents.

## Requirements

- Node.js 22 or newer
- npm
- Network access for public torrent indexes, BitTorrent swarms, and optional Nostr discovery relays

## Install From Source

```bash
git clone https://github.com/figs999/TorrentialMCP.git
cd torrential-mcp
npm install
npm run build
```

Run the stdio MCP server:

```bash
npm run dev:stdio
```

Run the local Streamable HTTP MCP server:

```bash
npm run dev:http
```

HTTP mode listens on:

```text
http://127.0.0.1:3000/mcp
```

Set a different port:

```bash
PORT=33331 npm run dev:http
```

PowerShell:

```powershell
$env:PORT="33331"
npm run dev:http
```

## Install as a CLI

After building, you can run:

```bash
node dist/cli.js stdio
node dist/cli.js http
```

During local development you can also link the package:

```bash
npm link
torrential-mcp stdio
```

## Agent MCP Configuration

For an MCP client that can launch stdio servers:

```json
{
  "mcpServers": {
    "torrential-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "torrential-mcp", "stdio"]
    }
  }
}
```

For a locally running HTTP server:

```json
{
  "mcpServers": {
    "torrential-mcp": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

The repo also includes a Codex-style plugin package at `plugins/torrential-mcp` and a standalone skill at `skills/torrential-mcp`.

Package the plugin:

```bash
npm run package:plugin -- --out .torrential/releases/torrential-mcp
```

## Configuration

Torrential works without a config file. Use one when you want persistent queue state, a custom download directory, or additional sources.

Start from `config.example.json`:

```bash
cp config.example.json .torrential/config.json
```

PowerShell:

```powershell
New-Item -ItemType Directory -Force .torrential
Copy-Item config.example.json .torrential/config.json
```

Use the config:

```bash
TORRENTIAL_CONFIG_FILE=.torrential/config.json npm run dev:stdio
```

PowerShell:

```powershell
$env:TORRENTIAL_CONFIG_FILE=".torrential/config.json"
npm run dev:stdio
```

### Config Shape

```json
{
  "sources": {
    "rss": [],
    "httpJson": []
  },
  "storage": {
    "downloadDir": "./.torrential/downloads",
    "queueStatePath": "./.torrential/queue-state.json"
  },
  "discovery": {
    "nostr": {
      "enabled": true,
      "relays": [
        "wss://relay.damus.io",
        "wss://nos.lol",
        "wss://relay.nostr.band",
        "wss://relay.snort.social"
      ],
      "secretKey": "optional 64-hex or nsec key",
      "maxWaitMs": 4000,
      "availabilityTtlSeconds": 900
    }
  }
}
```

### Environment Variables

- `TORRENTIAL_CONFIG_FILE`: JSON config path.
- `TORRENTIAL_RSS_SOURCES`: semicolon-separated `id|Label|https://example.test/feed.rss` entries.
- `TORRENTIAL_DOWNLOAD_DIR`: default local download directory.
- `TORRENTIAL_DISCOVERY`: set to `off` to disable discovery or `memory` for local deterministic tests.
- `TORRENTIAL_NOSTR_RELAYS`: comma- or semicolon-separated public relay URLs.
- `TORRENTIAL_NOSTR_SECRET_KEY`: optional Nostr secret key as 64 hex characters or `nsec`; omitted means an ephemeral process key.
- `TORRENTIAL_NOSTR_MAX_WAIT_MS`: relay publish/search wait timeout in milliseconds.
- `TORRENTIAL_NOSTR_AVAILABILITY_TTL_SECONDS`: lifetime for active Nostr availability announcements; default is `900`.
- `TORRENTIAL_ENGINE=fake`: deterministic test engine; omit to use WebTorrent.
- `PORT`: HTTP server port.

## Tools

### `torrential.initialize`

Returns local readiness and the default download directory.

### `torrent.search`

Searches built-in and configured sources.

Example arguments:

```json
{
  "query": "bitcoin whitepaper",
  "sources": ["tpb"],
  "limit": 5
}
```

Built-in source IDs:

```text
published, fitgirl, yts, tpb, tpb-movies, x1337-movies, eztv, solid, tpb-tv, x1337-tv, nyaa, subsplease
```

Bare 40-character info hashes are accepted as direct magnet identities.

The `published` source searches Torrential records discovered through configured Nostr relays. Name searches return active availability announcements, so results represent torrents recently announced by a seeding agent:

```json
{
  "query": "agent report",
  "sources": ["published"],
  "limit": 5
}
```

If the counterparty gives you a 40-character info hash, search that hash through `published`. Hash lookup uses relay-indexed `#x` tags and can find persistent Torrential or NIP-35 catalog records even if no current active announcement is visible:

```json
{
  "query": "611021834b8ee3d75b68752e9fdc6388cc727c69",
  "sources": ["published"],
  "limit": 5
}
```

### `torrent.inspect`

Inspects a `resultId`, `magnet`, or `infoHash` before download.

### `torrent.download`

Starts an asynchronous local download.

Example arguments:

```json
{
  "resultId": "tpb:611021834b8ee3d75b68752e9fdc6388cc727c69",
  "destination": "./.torrential/downloads",
  "seedAfterComplete": true
}
```

### `torrent.status`

Lists active and historical download, seed, and hosted torrent records.

### Queue Controls

- `torrent.pause`
- `torrent.resume`
- `torrent.cancel`
- `torrent.retry`

### Hosting and Seeding

Use `torrent.host` to create a torrent from a local file or folder:

```json
{
  "path": "./dist",
  "name": "dist",
  "seedImmediately": true
}
```

Use `torrent.publish` to advertise a hosted torrent's magnet to public discovery relays:

```json
{
  "hostedTorrentId": "hosted_...",
  "description": "Quarterly report shared by an agent.",
  "tags": ["report", "agent-share"],
  "availabilityTtlSeconds": 900
}
```

You can also publish a known magnet, info hash, or search result:

```json
{
  "magnet": "magnet:?xt=urn:btih:...",
  "title": "agent dataset",
  "tags": ["dataset"]
}
```

Publishing does not upload the file to Nostr. It writes signed public metadata containing the magnet, searchable tags, a NIP-35 torrent record, and a short-lived active availability announcement. The file still moves through BitTorrent, and at least one peer must seed the torrent for downloads to complete.

Use a stable `TORRENTIAL_NOSTR_SECRET_KEY` if you want later active announcements or withdrawals to replace earlier ones under the same Nostr identity. Without it, the server generates an ephemeral process key.

Use `torrent.unhost` to stop hosting by `hostedTorrentId`. When discovery is configured, unhosting also withdraws the active availability announcement while leaving the persistent catalog record discoverable by exact info hash.

Use `torrent.seed` and `torrent.unseed` to join or leave an existing swarm from a local path.

## Development

```bash
npm run typecheck
npm test
npm run build
```

Package validation for Codex plugins:

```bash
python C:/Users/figs9/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py plugins/torrential-mcp
```

## Notes

Torrential does not classify rights status or safety. Users and agents are responsible for what they search, download, host, and seed. Never execute downloaded files automatically.
