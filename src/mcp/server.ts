import express, { type Request, type Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { ToolHandlerDeps } from "./tools.js";
import { createToolHandlers } from "./tools.js";

type AnyRecord = Record<string, unknown>;

export type McpRuntimeDeps = ToolHandlerDeps;

function structured(data: unknown) {
  const payload = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as AnyRecord) : { result: data };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

export function createTorrentialMcpServer(deps: McpRuntimeDeps): McpServer {
  const server = new McpServer({
    name: "torrential-mcp",
    version: "0.1.0",
  });
  const handlers = createToolHandlers(deps);

  const run = async <T>(fn: () => Promise<T>) => structured(await fn());

  server.registerTool(
    "torrential.initialize",
    {
      title: "Initialize Torrential",
      description: "Check local Torrential readiness and default download directory.",
      inputSchema: {},
    },
    async (args) => run(() => handlers.initialize(args)),
  );

  server.registerTool(
    "torrent.search",
    {
      title: "Search torrents",
      description: "Search built-in and configured torrent sources and return normalized, ranked torrent results.",
      inputSchema: {
        query: z.string(),
        sources: z.array(z.string()).optional(),
        category: z.string().optional(),
        limit: z.number().int().positive().optional(),
        sort: z.enum(["health", "seeders", "recent"]).optional(),
        minSeeders: z.number().int().nonnegative().optional(),
        maxSizeBytes: z.number().int().positive().optional(),
        includePrivate: z.boolean().optional(),
      },
    },
    async (args) => run(() => handlers.search(args)),
  );

  server.registerTool(
    "torrent.inspect",
    {
      title: "Inspect torrent",
      description: "Inspect a known result, magnet URI, or info hash before downloading.",
      inputSchema: {
        resultId: z.string().optional(),
        magnet: z.string().optional(),
        infoHash: z.string().optional(),
      },
    },
    async (args) => run(() => handlers.inspect(args)),
  );

  server.registerTool(
    "torrent.download",
    {
      title: "Download torrent",
      description: "Start an asynchronous torrent download job from a known result, magnet URI, or info hash.",
      inputSchema: {
        resultId: z.string().optional(),
        magnet: z.string().optional(),
        infoHash: z.string().optional(),
        title: z.string().optional(),
        destination: z.string().optional(),
        selectedFiles: z.array(z.string()).optional(),
        priority: z.enum(["low", "normal", "high"]).optional(),
        labels: z.array(z.string()).optional(),
        seedAfterComplete: z.boolean().optional(),
      },
    },
    async (args) => run(() => handlers.download(args)),
  );

  server.registerTool(
    "torrent.status",
    {
      title: "Torrent status",
      description: "List active, paused, failed, completed, hosted, and seeding torrent work.",
      inputSchema: { jobId: z.string().optional() },
    },
    async (args) => run(() => handlers.status(args)),
  );

  for (const [toolName, handlerName] of [
    ["torrent.pause", "pause"],
    ["torrent.resume", "resume"],
    ["torrent.cancel", "cancel"],
    ["torrent.retry", "retry"],
  ] as const) {
    server.registerTool(
      toolName,
      {
        title: toolName,
        description: `${toolName} a download job.`,
        inputSchema: { jobId: z.string() },
      },
      async (args) => run(() => handlers[handlerName](args)),
    );
  }

  server.registerTool(
    "torrent.host",
    {
      title: "Host torrent",
      description: "Create and optionally seed a torrent from a local file or folder path.",
      inputSchema: {
        path: z.string(),
        name: z.string(),
        trackers: z.array(z.string()).optional(),
        private: z.boolean().optional(),
        comment: z.string().optional(),
        pieceLength: z.number().int().positive().optional(),
        seedImmediately: z.boolean().optional(),
      },
    },
    async (args) => run(() => handlers.host(args)),
  );

  server.registerTool(
    "torrent.publish",
    {
      title: "Publish torrent",
      description: "Publish a hosted torrent, search result, magnet URI, or info hash to configured discovery providers.",
      inputSchema: {
        hostedTorrentId: z.string().optional(),
        resultId: z.string().optional(),
        magnet: z.string().optional(),
        infoHash: z.string().optional(),
        title: z.string().optional(),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        sizeBytes: z.number().int().nonnegative().optional(),
        filesCount: z.number().int().nonnegative().optional(),
        category: z.string().optional(),
        active: z.boolean().optional(),
        availabilityTtlSeconds: z.number().int().positive().optional(),
      },
    },
    async (args) => run(() => handlers.publish(args)),
  );

  server.registerTool(
    "torrent.seed",
    {
      title: "Seed torrent",
      description: "Start seeding a magnet from a local path.",
      inputSchema: {
        magnet: z.string(),
        title: z.string().optional(),
        path: z.string().optional(),
      },
    },
    async (args) => run(() => handlers.seed(args)),
  );

  server.registerTool(
    "torrent.unseed",
    {
      title: "Stop seeding",
      description: "Pause a seed job.",
      inputSchema: { seedJobId: z.string() },
    },
    async (args) => run(() => handlers.unseed(args)),
  );

  server.registerTool(
    "torrent.unhost",
    {
      title: "Stop hosting",
      description: "Stop hosting a torrent created with torrent.host and pause its linked seed job.",
      inputSchema: { hostedTorrentId: z.string() },
    },
    async (args) => run(() => handlers.unhost(args)),
  );

  return server;
}

export async function runStdioServer(deps: McpRuntimeDeps): Promise<void> {
  const server = createTorrentialMcpServer(deps);
  await server.connect(new StdioServerTransport());
}

export interface HttpServerOptions {
  port: number;
}

export function createHttpApp(deps: McpRuntimeDeps) {
  const app = createMcpExpressApp();
  app.use(express.json({ limit: "5mb" }));

  app.post("/mcp", async (req: Request, res: Response) => {
    const server = createTorrentialMcpServer(deps);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
    } catch (error) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: error instanceof Error ? error.message : "Internal server error" },
          id: null,
        });
      }
    }
  });

  app.get("/mcp", (_req, res) => {
    res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
  });
  app.delete("/mcp", (_req, res) => {
    res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
  });

  app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "torrential-mcp" });
  });

  return app;
}

export async function runHttpServer(deps: McpRuntimeDeps, options: HttpServerOptions): Promise<void> {
  const app = createHttpApp(deps);
  await new Promise<void>((resolve, reject) => {
    const listener = app.listen(options.port, (error?: Error) => {
      if (error) reject(error);
      else resolve();
    });
    listener.on("error", reject);
  });
  console.error(`Torrential MCP HTTP server listening on http://127.0.0.1:${options.port}/mcp`);
}
