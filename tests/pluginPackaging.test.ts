import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const pluginRoot = fileURLToPath(new URL("../plugins/torrential-mcp/", import.meta.url));

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(new URL(relativePath, `file:///${pluginRoot.replace(/\\/g, "/")}/`), "utf8"));
}

describe("Torrential plugin package", () => {
  it("declares an open-source local MCP and bundled skill", () => {
    const manifest = readJson(".codex-plugin/plugin.json") as {
      name: string;
      description: string;
      skills?: string;
      mcpServers?: string;
      interface?: {
        displayName?: string;
        capabilities?: string[];
        defaultPrompt?: string[];
      };
    };
    const mcp = readJson(".mcp.json") as {
      mcpServers: Record<string, { type?: string; command?: string; args?: string[] }>;
    };
    const skillPath = new URL("skills/torrential-mcp/SKILL.md", `file:///${pluginRoot.replace(/\\/g, "/")}/`);

    expect(manifest).toMatchObject({
      name: "torrential-mcp",
      description: expect.stringContaining("open-source"),
      skills: "./skills/",
      mcpServers: "./.mcp.json",
    });
    expect(manifest.interface).toMatchObject({
      displayName: "Torrential MCP",
      capabilities: expect.arrayContaining(["Local MCP", "Torrent Search", "Torrent Download", "Torrent Hosting"]),
    });
    expect(manifest.interface?.defaultPrompt).toContain("Search torrents and inspect the healthiest result.");
    expect(mcp.mcpServers["torrential-mcp"]).toEqual({
      type: "stdio",
      command: "npx",
      args: ["-y", "torrential-mcp", "stdio"],
    });
    expect(existsSync(skillPath)).toBe(true);
    const skill = readFileSync(skillPath, "utf8");
    expect(skill).toContain("torrent.search");
    expect(skill).toContain("TORRENTIAL_DOWNLOAD_DIR");
  });

  it("copies the open-source plugin package without endpoint rewrites", async () => {
    const dir = await mkdtemp(join(tmpdir(), "torrential-plugin-package-"));
    const out = join(dir, "torrential-mcp");

    try {
      const output = execFileSync(
        process.execPath,
        ["scripts/package-plugin.mjs", "--out", out],
        { encoding: "utf8" },
      );
      const summary = JSON.parse(output) as { pluginPath: string; mode: string };
      const mcp = JSON.parse(readFileSync(join(out, ".mcp.json"), "utf8")) as {
        mcpServers: Record<string, { type?: string; command?: string; args?: string[] }>;
      };

      expect(summary).toEqual({ pluginPath: out, mode: "local-stdio" });
      expect(mcp.mcpServers["torrential-mcp"]).toMatchObject({
        type: "stdio",
        command: "npx",
      });
      expect(readFileSync(join(out, "README.md"), "utf8")).toContain("open-source");
      expect(JSON.stringify(mcp)).toContain("torrential-mcp");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
