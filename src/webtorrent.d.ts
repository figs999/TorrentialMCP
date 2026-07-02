declare module "webtorrent" {
  import { EventEmitter } from "node:events";

  export interface WebTorrentOptions {
    downloadLimit?: number;
    uploadLimit?: number;
    tracker?: boolean | Record<string, unknown>;
    dht?: boolean | Record<string, unknown>;
  }

  export interface TorrentFile {
    name: string;
    path: string;
    length: number;
    select?: () => void;
    deselect?: () => void;
  }

  export interface Torrent extends EventEmitter {
    infoHash: string;
    magnetURI: string;
    name: string;
    progress: number;
    downloaded: number;
    uploaded: number;
    length: number;
    downloadSpeed: number;
    uploadSpeed: number;
    numPeers: number;
    timeRemaining: number;
    files: TorrentFile[];
    destroy: (callback?: (error?: Error) => void) => void;
    pause?: () => void;
    resume?: () => void;
  }

  export default class WebTorrent extends EventEmitter {
    constructor(options?: WebTorrentOptions);
    add(source: string, options?: Record<string, unknown>, callback?: (torrent: Torrent) => void): Torrent;
    seed(input: string | string[], options?: Record<string, unknown>, callback?: (torrent: Torrent) => void): Torrent;
    destroy(callback?: (error?: Error) => void): void;
  }
}
