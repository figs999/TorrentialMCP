import { describe, expect, it } from "vitest";
import { verifyEvent } from "nostr-tools";
import { createPublishedRecord } from "../src/discovery";
import {
  NIP35_TORRENT_KIND,
  NOSTR_AVAILABILITY_KIND,
  NOSTR_TORRENT_KIND,
  NostrDiscoveryProvider,
  createNip35TorrentEvent,
  createNostrAvailabilityEvent,
  createNostrPublishEvent,
  recordFromNostrEvent,
} from "../src/discovery/nostr";

const secretKeyHex = "11".repeat(32);

describe("Nostr discovery events", () => {
  it("signs and parses Torrential publish records", () => {
    const record = createPublishedRecord({
      title: "Agent Shared Notes",
      magnet: "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=notes",
      description: "Shared notes for another agent.",
      tags: ["notes", "agent-share"],
      sizeBytes: 2048,
      filesCount: 1,
    });

    const event = createNostrPublishEvent(record, secretKeyHex);
    const parsed = recordFromNostrEvent(event);

    expect(verifyEvent(event)).toBe(true);
    expect(event.kind).toBe(NOSTR_TORRENT_KIND);
    expect(event.tags).toEqual(
      expect.arrayContaining([
        ["d", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"],
        ["x", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"],
        ["t", "torrential"],
        ["t", "agent-share"],
      ]),
    );
    expect(parsed).toMatchObject({
      title: "Agent Shared Notes",
      infoHash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      magnet: record.magnet,
      publisher: event.pubkey,
      sizeBytes: 2048,
      filesCount: 1,
    });
    expect(parsed?.discoveryUrls).toEqual([`nostr:${event.id}`]);
  });

  it("publishes to and searches through a relay pool", async () => {
    const seenEvents: unknown[] = [];
    const fakePool = {
      publish(_relays: string[], event: unknown) {
        seenEvents.push(event);
        return [Promise.resolve("ok")];
      },
      async querySync() {
        return seenEvents;
      },
      close() {},
    };
    const provider = new NostrDiscoveryProvider({
      relays: ["wss://relay.example.test"],
      secretKey: secretKeyHex,
      pool: fakePool as never,
    });

    const result = await provider.publish({
      title: "Relay Shared Notes",
      magnet: "magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc&dn=relay-notes",
      tags: ["notes"],
    });
    const records = await provider.search({ query: "relay shared", limit: 5 });

    expect(result).toMatchObject({
      providerId: "nostr",
      status: "published",
      discoveryUrl: expect.stringMatching(/^nostr:/),
    });
    expect(records).toEqual([
      expect.objectContaining({
        title: "Relay Shared Notes",
        infoHash: "cccccccccccccccccccccccccccccccccccccccc",
        active: true,
      }),
    ]);
  });

  it("publishes NIP-35 torrent index records for interoperable lookup", () => {
    const record = createPublishedRecord({
      title: "Interop Dataset",
      magnet: "magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&dn=interop",
      description: "A torrent another Nostr torrent client can index.",
      tags: ["dataset", "agent-share"],
      sizeBytes: 4096,
      filesCount: 2,
    });

    const event = createNip35TorrentEvent(record, secretKeyHex);
    const parsed = recordFromNostrEvent(event);

    expect(verifyEvent(event)).toBe(true);
    expect(event.kind).toBe(NIP35_TORRENT_KIND);
    expect(event.tags).toEqual(
      expect.arrayContaining([
        ["title", "Interop Dataset"],
        ["x", "dddddddddddddddddddddddddddddddddddddddd"],
        ["t", "dataset"],
      ]),
    );
    expect(parsed).toMatchObject({
      title: "Interop Dataset",
      infoHash: "dddddddddddddddddddddddddddddddddddddddd",
      description: "A torrent another Nostr torrent client can index.",
      publisher: event.pubkey,
    });
  });

  it("finds known hashes through indexed x-tag queries across NIP-35 and Torrential events", async () => {
    const seenFilters: unknown[] = [];
    const nip35 = createNip35TorrentEvent(
      {
        title: "Known Hash Dataset",
        magnet: "magnet:?xt=urn:btih:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&dn=known-hash",
        tags: ["dataset"],
      },
      secretKeyHex,
    );
    const fakePool = {
      publish() {
        return [Promise.resolve("ok")];
      },
      async querySync(_relays: string[], filter: unknown) {
        seenFilters.push(filter);
        return [nip35];
      },
      close() {},
    };
    const provider = new NostrDiscoveryProvider({
      relays: ["wss://relay.example.test"],
      secretKey: secretKeyHex,
      pool: fakePool as never,
    });

    const records = await provider.search({
      query: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      limit: 5,
    });

    expect(seenFilters[0]).toMatchObject({
      kinds: expect.arrayContaining([NIP35_TORRENT_KIND, NOSTR_TORRENT_KIND, NOSTR_AVAILABILITY_KIND]),
      "#x": ["eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"],
    });
    expect(records).toEqual([
      expect.objectContaining({
        title: "Known Hash Dataset",
        infoHash: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      }),
    ]);
  });

  it("uses indexed query tokens and expiration-aware availability for name search", async () => {
    const now = Math.floor(Date.now() / 1000);
    const active = createNostrAvailabilityEvent(
      {
        title: "Active Agent Dataset",
        magnet: "magnet:?xt=urn:btih:1111111111111111111111111111111111111111&dn=active-agent-dataset",
        tags: ["dataset"],
        availableUntil: now + 600,
      },
      secretKeyHex,
    );
    const expired = createNostrAvailabilityEvent(
      {
        title: "Expired Agent Dataset",
        magnet: "magnet:?xt=urn:btih:2222222222222222222222222222222222222222&dn=expired-agent-dataset",
        tags: ["dataset"],
        availableUntil: now - 60,
      },
      secretKeyHex,
    );
    const seenFilters: unknown[] = [];
    const fakePool = {
      publish() {
        return [Promise.resolve("ok")];
      },
      async querySync(_relays: string[], filter: unknown) {
        seenFilters.push(filter);
        return [expired, active];
      },
      close() {},
    };
    const provider = new NostrDiscoveryProvider({
      relays: ["wss://relay.example.test"],
      secretKey: secretKeyHex,
      pool: fakePool as never,
    });

    const records = await provider.search({
      query: "agent dataset",
      activeOnly: true,
      limit: 10,
    });

    expect(seenFilters[0]).toMatchObject({
      kinds: [NOSTR_AVAILABILITY_KIND],
      "#t": ["torrential-active"],
      "#q": expect.arrayContaining(["agent", "dataset"]),
    });
    expect(records).toEqual([
      expect.objectContaining({
        title: "Active Agent Dataset",
        active: true,
        availableUntil: now + 600,
      }),
    ]);
  });
});
