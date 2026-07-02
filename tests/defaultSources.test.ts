import { describe, expect, it } from "vitest";
import { createDefaultSources } from "../src/sources/defaults";

const json = (value: unknown, status = 200) => Response.json(value, { status });
const text = (value: string, status = 200) => new Response(value, { status });

describe("default torrent sources", () => {
  it("ships the same default source set as Torlink", () => {
    const sources = createDefaultSources();

    expect(sources.map((source) => source.id)).toEqual([
      "fitgirl",
      "yts",
      "tpb",
      "tpb-movies",
      "x1337-movies",
      "eztv",
      "solid",
      "tpb-tv",
      "x1337-tv",
      "nyaa",
      "subsplease",
    ]);
    expect(sources.every((source) => source.enabled)).toBe(true);
    expect(sources.every((source) => source.capabilities.includes("search"))).toBe(true);
  });

  it("keeps all-category Pirate Bay results for non movie and TV categories", async () => {
    const tpb = createDefaultSources({
      fetchImpl: async () =>
        json([
          {
            id: "611",
            name: "Bitcoin whitepaper",
            info_hash: "611021834B8EE3D75B68752E9FDC6388CC727C69",
            seeders: "11",
            leechers: "0",
            size: "184292",
            num_files: "1",
            added: "1231006505",
            category: "699",
          },
        ]),
    }).find((source) => source.id === "tpb");

    const results = await tpb!.search("bitcoin whitepaper");

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      title: "Bitcoin whitepaper",
      infoHash: "611021834b8ee3d75b68752e9fdc6388cc727c69",
      sizeBytes: 184292,
      seeders: 11,
      leechers: 0,
      filesCount: 1,
      category: "Other",
      sourceUrl: "https://thepiratebay.org/description.php?id=611",
    });
  });

  it("maps APIBay results and filters Pirate Bay category-specific adapters", async () => {
    const urls: string[] = [];
    const [tpbMovies] = createDefaultSources({
      fetchImpl: async (url) => {
        urls.push(String(url));
        return json([
          {
            id: "101",
            name: "Public Domain Movie",
            info_hash: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
            seeders: "50",
            leechers: "4",
            size: "123456",
            num_files: "2",
            added: "1782864000",
            category: "207",
          },
          {
            id: "102",
            name: "TV Item",
            info_hash: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
            seeders: "10",
            leechers: "1",
            size: "99",
            category: "205",
          },
        ]);
      },
    }).filter((source) => source.id === "tpb-movies");

    const results = await tpbMovies!.search("public domain");

    expect(urls[0]).toBe("https://apibay.org/q.php?q=public%20domain");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      title: "Public Domain Movie",
      infoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      sizeBytes: 123456,
      seeders: 50,
      leechers: 4,
      filesCount: 2,
      category: "Movies",
      sourceUrl: "https://thepiratebay.org/description.php?id=101",
    });
    expect(results[0]?.magnet).toContain("magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  });

  it("maps YTS nested movie torrents", async () => {
    const yts = createDefaultSources({
      fetchImpl: async () =>
        json({
          data: {
            movies: [
              {
                title_long: "Sintel (2010)",
                date_uploaded_unix: 1782864000,
                url: "https://yts.mx/movies/sintel-2010",
                torrents: [
                  {
                    hash: "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
                    quality: "1080p",
                    type: "web",
                    size_bytes: 456,
                    seeds: 12,
                    peers: 1,
                  },
                ],
              },
            ],
          },
        }),
    }).find((source) => source.id === "yts");

    const results = await yts!.search("sintel");

    expect(results[0]).toMatchObject({
      title: "Sintel (2010) [1080p web]",
      infoHash: "cccccccccccccccccccccccccccccccccccccccc",
      sizeBytes: 456,
      seeders: 12,
      leechers: 1,
      category: "Movies",
      sourceUrl: "https://yts.mx/movies/sintel-2010",
    });
  });

  it("parses Nyaa RSS extension fields", async () => {
    const nyaa = createDefaultSources({
      fetchImpl: async () =>
        text(`<?xml version="1.0"?><rss><channel><item>
          <title><![CDATA[Example Anime]]></title>
          <link>https://nyaa.si/view/1</link>
          <pubDate>Tue, 30 Jun 2026 10:00:00 GMT</pubDate>
          <nyaa:infoHash>DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD</nyaa:infoHash>
          <nyaa:size>1.5 GiB</nyaa:size>
          <nyaa:seeders>24</nyaa:seeders>
          <nyaa:leechers>2</nyaa:leechers>
        </item></channel></rss>`),
    }).find((source) => source.id === "nyaa");

    const results = await nyaa!.search("anime");

    expect(results[0]).toMatchObject({
      title: "Example Anime",
      infoHash: "dddddddddddddddddddddddddddddddddddddddd",
      sizeBytes: 1610612736,
      seeders: 24,
      leechers: 2,
      category: "Anime",
      sourceUrl: "https://nyaa.si/view/1",
    });
  });

  it("fetches 1337x details to normalize magnets", async () => {
    const x1337 = createDefaultSources({
      fetchImpl: async (url) => {
        const value = String(url);
        if (value.includes("/category-search/")) {
          return text(`<div class="table-list"><table><tbody><tr>
            <td><a href="/torrent/123/example/">Example ignored</a><a href="/torrent/123/example/">Example Movie</a></td>
            <td class="coll-2 seeds">31</td>
            <td class="coll-3 leeches">5</td>
            <td class="coll-4 size">700 MiB</td>
          </tr></tbody></table></div>`);
        }
        return text(`magnet:?xt=urn:btih:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE&dn=Example%20Movie
          <strong>Date uploaded</strong><span>Jun. 30th  '26</span>`);
      },
    }).find((source) => source.id === "x1337-movies");

    const results = await x1337!.search("example movie");

    expect(results[0]).toMatchObject({
      title: "Example Movie",
      infoHash: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      sizeBytes: 734003200,
      seeders: 31,
      leechers: 5,
      category: "Movies",
    });
  });

  it("maps SubsPlease search results by selecting the best magnet", async () => {
    const subsplease = createDefaultSources({
      fetchImpl: async () =>
        json({
          "example-01": {
            show: "Example Show",
            episode: "01",
            release_date: "2026-06-30 10:00:00",
            downloads: [
              {
                res: "720",
                magnet: "magnet:?xt=urn:btih:ffffffffffffffffffffffffffffffffffffffff&dn=Example%20720&xl=222",
              },
              {
                res: "1080",
                magnet: "magnet:?xt=urn:btih:1111111111111111111111111111111111111111&dn=Example%201080&xl=333",
              },
            ],
          },
        }),
    }).find((source) => source.id === "subsplease");

    const results = await subsplease!.search("example");

    expect(results[0]).toMatchObject({
      title: "Example Show - 01 [1080p]",
      infoHash: "1111111111111111111111111111111111111111",
      sizeBytes: 333,
      category: "Anime",
    });
  });
});
