const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.demonii.com:1337/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.dler.org:6969/announce",
];

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const MAGNET_RE = /xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})/i;

function base32ToHex(value: string): string | null {
  let bits = 0;
  let buffer = 0;
  let out = "";

  for (const char of value.toUpperCase()) {
    const idx = BASE32.indexOf(char);
    if (idx < 0) return null;
    buffer = (buffer << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bits -= 8;
      out += ((buffer >>> bits) & 0xff).toString(16).padStart(2, "0");
      buffer &= (1 << bits) - 1;
    }
  }

  return out.length === 40 ? out : null;
}

export interface ParsedMagnet {
  infoHash: string;
  name: string;
  magnet: string;
}

export function normalizeInfoHash(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 32) return base32ToHex(trimmed) ?? trimmed.toLowerCase();
  return trimmed.toLowerCase();
}

export function parseMagnet(input: string): ParsedMagnet | null {
  const magnet = input.trim();
  if (!/^magnet:\?/i.test(magnet)) return null;

  const match = MAGNET_RE.exec(magnet);
  if (!match) return null;

  const infoHash = normalizeInfoHash(match[1]!);
  let name = infoHash;

  try {
    const params = new URL(magnet).searchParams;
    const displayName = params.get("dn");
    if (displayName?.trim()) name = displayName;
  } catch {
    return { infoHash, name, magnet };
  }

  return { infoHash, name, magnet };
}

export function buildMagnet(infoHash: string, name: string): string {
  const encodedName = encodeURIComponent(name);
  const trackers = TRACKERS.map((tracker) => `&tr=${encodeURIComponent(tracker)}`).join("");
  return `magnet:?xt=urn:btih:${normalizeInfoHash(infoHash)}&dn=${encodedName}${trackers}`;
}
