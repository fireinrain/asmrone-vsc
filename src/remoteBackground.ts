import crypto from "node:crypto";
import { promises as fs, readdirSync } from "node:fs";
import path from "node:path";
import type { AppSettings } from "../shared/protocol";
import { createAxios, requestBuffer } from "./http";
import { log, logError } from "./logger";

const IMAGE_EXTENSION = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const CONTENT_EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "image/avif": ".avif",
};
export const DEFAULT_REMOTE_LIMIT = 8;

/**
 * Cache for the external random-image background. Each refresh downloads one
 * image and keeps at most `backgroundRemoteLimit` files (oldest removed).
 */
export class RemoteBackground {
  private currentPath = "";

  constructor(
    private readonly dir: string,
    private readonly getSettings: () => AppSettings,
    private readonly getProxy: () => string,
  ) {
    this.currentPath = this.newest();
  }

  private listSync(): string[] {
    try {
      return readdirSync(this.dir)
        .filter((name) => IMAGE_EXTENSION.test(name))
        .sort();
    } catch {
      return [];
    }
  }

  private newest(): string {
    const names = this.listSync();
    const last = names[names.length - 1];
    return last ? path.join(this.dir, last) : "";
  }

  /** Newest cached image (sync: used while resolving settings). */
  current(): string {
    return this.currentPath;
  }

  limit(): number {
    const value = Math.floor(this.getSettings().backgroundRemoteLimit || DEFAULT_REMOTE_LIMIT);
    return Math.max(1, Math.min(50, value));
  }

  private async files(): Promise<string[]> {
    try {
      return (await fs.readdir(this.dir)).filter((name) => IMAGE_EXTENSION.test(name)).sort();
    } catch {
      return [];
    }
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true }).catch(() => {});
    await this.prune();
  }

  /** Removes the oldest images beyond the configured limit. */
  async prune(): Promise<void> {
    const limit = this.limit();
    const names = await this.files();
    const excess = names.slice(0, Math.max(0, names.length - limit));
    for (const name of excess) {
      await fs.rm(path.join(this.dir, name), { force: true }).catch(() => {});
    }
    if (excess.length) {
      log(`外链背景缓存已清理 ${excess.length} 张（上限 ${limit}）`);
    }
    this.currentPath = this.newest();
  }

  /** Fetches a new random image from the configured URL and caches it. */
  async refresh(urlOverride?: string): Promise<string> {
    const settings = this.getSettings();
    const url = (urlOverride || settings.backgroundRemoteUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("请设置有效的外链地址。");
    const client = createAxios(this.getProxy(), Math.max(15000, settings.requestTimeout));
    try {
      const result = await requestBuffer(client, url, {
        headers: {
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          Referer: "https://asmr.one/",
        },
      });
      if (!result.data.length) throw new Error("外链没有返回图片数据。");
      const contentType = (result.contentType || "").split(";")[0].trim().toLowerCase();
      const ext = CONTENT_EXTENSIONS[contentType] || ".jpg";
      const name = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}${ext}`;
      await fs.mkdir(this.dir, { recursive: true });
      const file = path.join(this.dir, name);
      await fs.writeFile(file, result.data);
      this.currentPath = file;
      await this.prune();
      log(`外链背景已缓存：${name}`);
      return file;
    } catch (error) {
      logError("外链背景获取失败", error);
      throw error;
    }
  }
}
