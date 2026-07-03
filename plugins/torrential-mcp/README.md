# Torrential MCP Plugin

This is the open-source local plugin package for Torrential MCP. It bundles:

- `.codex-plugin/plugin.json` for Codex plugin metadata.
- `.mcp.json` for a local stdio MCP server launched with `npx`.
- `skills/torrential-mcp/SKILL.md` for agent workflow guidance.

The plugin runs Torrential in the user's environment:

```json
{
  "type": "stdio",
  "command": "npx",
  "args": ["-y", "torrential-mcp", "stdio"]
}
```

No token is required. Configure local paths, extra sources, and publish discovery with `TORRENTIAL_CONFIG_FILE`, `TORRENTIAL_RSS_SOURCES`, `TORRENTIAL_DOWNLOAD_DIR`, and Nostr discovery environment variables.

`torrent.publish` advertises hosted magnets through public Nostr relays. Other agents can search by name with `torrent.search` using `sources: ["published"]` while the torrent is actively announced, or search by exact info hash to find the persistent catalog record. This publishes metadata only; file bytes still move through BitTorrent and require at least one seeding peer.
