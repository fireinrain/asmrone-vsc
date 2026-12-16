import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { log, logError } from "./logger";

/** Platform cache root (macOS ~/Library/Caches, XDG, %LOCALAPPDATA%). */
export function systemCacheDir(): string {
  const home = os.homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "Caches");
  if (process.platform === "win32") {
    return process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  }
  return process.env.XDG_CACHE_HOME || path.join(home, ".cache");
}

export interface CacheInfo {
  dir: string;
  size: number;
  limit: number;
  files: number;
}

interface CacheEntry {
  name: string;
  size: number;
  /** Last access, for LRU eviction. */
  at: number;
}

/**
 * On-disk media cache keyed by remote URL. An in-memory index avoids rescanning
 * the directory on every lookup/commit; access updates recency for LRU.
 */
export class MediaCache {
  private index?: Map<string, CacheEntry>;

  constructor(
    private readonly dir: string,
    private readonly getLimit: () => number,
  ) {}

  private key(url: string): string {
    return crypto.createHash("sha1").update(url).digest("hex");
  }

  /** Index of cached files keyed by the SHA-1 prefix of their name. */
  private async files(): Promise<Map<string, CacheEntry>> {
    if (this.index) return this.index;
    const index = new Map<string, CacheEntry>();
    try {
      for (const name of await fs.readdir(this.dir)) {
        if (name.endsWith(".part")) continue;
        const stat = await fs.stat(path.join(this.dir, name)).catch(() => undefined);
        if (!stat?.isFile()) continue;
        index.set(name.slice(0, 40), { name, size: stat.size, at: stat.mtimeMs });
      }
    } catch {
      // Missing directory means an empty cache.
    }
    this.index = index;
    return index;
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    this.index = undefined;
    await this.evict();
  }

  /** Returns the cached file for a URL (touching it for LRU), if present. */
  async lookup(url: string): Promise<string | undefined> {
    const key = this.key(url);
    const entry = (await this.files()).get(key);
    if (!entry) return undefined;
    const file = path.join(this.dir, entry.name);
    const now = new Date();
    await fs.utimes(file, now, now).catch(() => {});
    entry.at = Date.now();
    return file;
  }

  partPath(url: string, ext: string): string {
    return path.join(this.dir, `${this.key(url)}${ext}.part`);
  }

  finalPath(url: string, ext: string): string {
    return path.join(this.dir, `${this.key(url)}${ext}`);
  }

  /** Publishes a finished part file and evicts old entries. */
  async commit(url: string, ext: string, partPath: string): Promise<string | undefined> {
    const key = this.key(url);
    const final = this.finalPath(url, ext);
    try {
      await fs.rename(partPath, final);
    } catch (error) {
      logError("媒体缓存写入失败", error);
      await fs.rm(partPath, { force: true }).catch(() => {});
      return undefined;
    }
    const stat = await fs.stat(final).catch(() => undefined);
    const index = await this.files();
    index.set(key, {
      name: path.basename(final),
      size: stat?.size ?? 0,
      at: Date.now(),
    });
    await this.evict();
    return final;
  }

  async evict(): Promise<void> {
    const limit = Math.max(0, this.getLimit());
    const index = await this.files();
    let total = 0;
    for (const entry of index.values()) total += entry.size;
    if (total <= limit) return;
    const entries = [...index.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [key, entry] of entries) {
      if (total <= limit) break;
      await fs.rm(path.join(this.dir, entry.name), { force: true }).catch(() => {});
      index.delete(key);
      total -= entry.size;
    }
    log(`媒体缓存已按 LRU 清理到 ${total} 字节（上限 ${limit}）`);
  }

  async info(): Promise<CacheInfo> {
    const index = await this.files();
    let size = 0;
    for (const entry of index.values()) size += entry.size;
    return { dir: this.dir, size, limit: this.getLimit(), files: index.size };
  }

  async clear(): Promise<CacheInfo> {
    try {
      for (const name of await fs.readdir(this.dir)) {
        await fs
          .rm(path.join(this.dir, name), { recursive: true, force: true })
          .catch(() => {});
      }
    } catch {
      // Nothing to clear.
    }
    this.index = new Map();
    return this.info();
  }
}
