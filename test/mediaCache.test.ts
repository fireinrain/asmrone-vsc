import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({
  window: {
    createOutputChannel: () => ({ appendLine() {}, show() {}, dispose() {} }),
  },
}));

import { MediaCache } from "../src/mediaCache";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "asmr-cache-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function put(
  cache: MediaCache,
  url: string,
  bytes: number,
): Promise<string | undefined> {
  const part = cache.partPath(url, ".mp3");
  await writeFile(part, Buffer.alloc(bytes, 1));
  return cache.commit(url, ".mp3", part);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("MediaCache", () => {
  it("evicts the least recently used file", async () => {
    const cache = new MediaCache(await tempDir(), () => 8);
    await cache.init();
    await put(cache, "https://x/1", 4);
    await wait(10);
    await put(cache, "https://x/2", 4);
    await wait(10);
    expect(await cache.lookup("https://x/1")).toBeTruthy();
    await wait(10);
    await put(cache, "https://x/3", 4);

    expect(await cache.lookup("https://x/2")).toBeUndefined();
    expect(await cache.lookup("https://x/1")).toBeTruthy();
    expect(await cache.lookup("https://x/3")).toBeTruthy();
    expect((await cache.info()).size).toBe(8);
  });

  it("clears every cached file", async () => {
    const cache = new MediaCache(await tempDir(), () => 1024);
    await cache.init();
    await put(cache, "https://x/1", 4);
    const info = await cache.clear();
    expect(info.size).toBe(0);
    expect(info.files).toBe(0);
    expect(await cache.lookup("https://x/1")).toBeUndefined();
  });
});
