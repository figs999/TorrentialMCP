#!/usr/bin/env node
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";

const DEFAULT_PLUGIN_ROOT = "plugins/torrential-mcp";

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outPath = resolve(stringArg(args, "--out"));
  const pluginRoot = resolve(stringArg(args, "--plugin-root", DEFAULT_PLUGIN_ROOT));
  const force = Boolean(args["--force"]);

  if (!existsSync(pluginRoot)) throw new Error(`Plugin root does not exist: ${pluginRoot}`);
  if (outPath === parse(outPath).root) throw new Error(`Refusing to use filesystem root as output path: ${outPath}`);
  if (existsSync(outPath)) {
    if (!force) throw new Error(`Output path already exists: ${outPath}. Use --force to replace it.`);
    await rm(outPath, { recursive: true, force: true });
  }

  await mkdir(dirname(outPath), { recursive: true });
  await cp(pluginRoot, outPath, { recursive: true, errorOnExist: true, force: false });

  console.log(JSON.stringify({ pluginPath: outPath, mode: "local-stdio" }));
}

function parseArgs(argv) {
  const args = {};
  const known = new Set(["--out", "--plugin-root", "--force"]);
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!known.has(key)) throw new Error(`Unknown argument: ${key}\n${usage()}`);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
      continue;
    }
    args[key] = next;
    index += 1;
  }
  return args;
}

function stringArg(args, key, fallback) {
  const value = args[key] ?? fallback;
  if (typeof value !== "string" || value.length === 0) throw new Error(`Missing ${key}\n${usage()}`);
  return value;
}

function usage() {
  return [
    "Usage: node scripts/package-plugin.mjs --out <path>",
    "Optional: --plugin-root <path> --force",
  ].join("\n");
}
