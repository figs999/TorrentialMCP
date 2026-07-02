import { describe, expect, it } from "vitest";
import { buildMagnet, normalizeInfoHash, parseMagnet } from "../src/torrent/magnet";

describe("magnet helpers", () => {
  it("normalizes hex and base32 info hashes", () => {
    expect(normalizeInfoHash("0123456789ABCDEF0123456789ABCDEF01234567")).toBe(
      "0123456789abcdef0123456789abcdef01234567",
    );
    expect(normalizeInfoHash("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")).toBe(
      "00443214c74254b635cf84653a56d7c675be77df",
    );
  });

  it("parses a magnet URI with display name", () => {
    const parsed = parseMagnet(
      "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Example%20File",
    );

    expect(parsed).toEqual({
      infoHash: "0123456789abcdef0123456789abcdef01234567",
      name: "Example File",
      magnet: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Example%20File",
    });
  });

  it("builds a magnet with encoded display name and trackers", () => {
    const magnet = buildMagnet("0123456789abcdef0123456789abcdef01234567", "Example File");

    expect(magnet).toContain("xt=urn:btih:0123456789abcdef0123456789abcdef01234567");
    expect(magnet).toContain("dn=Example%20File");
    expect(magnet).toContain("tr=");
  });
});
