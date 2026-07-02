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

No token is required. Configure local paths and extra sources with `TORRENTIAL_CONFIG_FILE`, `TORRENTIAL_RSS_SOURCES`, and `TORRENTIAL_DOWNLOAD_DIR`.
