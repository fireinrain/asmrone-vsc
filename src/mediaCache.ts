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

/**
 * On-disk media cache keyed by remote URL. Access updates mtime, and eviction
 * removes the least-recently-used files until the configured limit is met.
 */
export class MediaCache {
  constructor(
    private readonly dir: string,
    private readonly getLimit: () => number,
  ) {}

  private key(url: string): string {
    return crypto.createHash("sha1").update(url).digest("hex");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await this.evict();
  }

  /** Returns the cached file for a URL (touching it for LRU), if present. */
  async lookup(url: string): Promise<string | undefined> {
    const prefix = this.key(url);
    let entries: string[];
    try {
      entries = await fs.readdir(this.dir);
    } catch {
      return undefined;
    }
    const name = entries.find((entry) => entry.startsWith(prefix) && !entry.endsWith(".part"));
    if (!name) return undefined;
    const file = path.join(this.dir, name);
    const now = new Date();
    await fs.utimes(file, now, now).catch(() => {});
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
    const final = this.finalPath(url, ext);
    try {
      await fs.rename(partPath, final);
    } catch (error) {
      logError("媒体缓存写入失败", error);
      await fs.rm(partPath, { force: true }).catch(() => {});
      return undefined;
    }
    await this.evict();
    return final;
  }

  async evict(): Promise<void> {
    const limit = Math.max(0, this.getLimit());
    const entries: Array<{ file: string; size: number; at: number }> = [];
    try {
      for (const name of await fs.readdir(this.dir)) {
        if (name.endsWith(".part")) continue;
        const file = path.join(this.dir, name);
        const stat = await fs.stat(file).catch(() => undefined);
        if (!stat || !stat.isFile()) continue;
        entries.push({ file, size: stat.size, at: stat.mtimeMs });
      }
    } catch {
      return;
    }
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (total <= limit) return;
    entries.sort((a, b) => a.at - b.at);
    for (const entry of entries) {
      if (total <= limit) break;
      await fs.rm(entry.file, { force: true }).catch(() => {});
      total -= entry.size;
    }
    log(`媒体缓存已按 LRU 清理到 ${total} 字节（上限 ${limit}）`);
  }

  async info(): Promise<CacheInfo> {
    let size = 0;
    let files = 0;
    try {
      for (const name of await fs.readdir(this.dir)) {
        const stat = await fs.stat(path.join(this.dir, name)).catch(() => undefined);
        if (stat?.isFile()) {
          size += stat.size;
          files += 1;
        }
      }
    } catch {
      // Missing directory means an empty cache.
    }
    return { dir: this.dir, size, limit: this.getLimit(), files };
  }

  async clear(): Promise<CacheInfo> {
    try {
      for (const name of await fs.readdir(this.dir)) {
        await fs.rm(path.join(this.dir, name), { recursive: true, force: true }).catch(() => {});
      }
    } catch {
      // Nothing to clear.
    }
    return this.info();
  }
}
