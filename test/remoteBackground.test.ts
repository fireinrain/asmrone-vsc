import http from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({
  window: {
    createOutputChannel: () => ({ appendLine() {}, show() {}, dispose() {} }),
  },
}));

import { RemoteBackground } from "../src/remoteBackground";
import type { AppSettings } from "../shared/protocol";

let server: http.Server;
let url = "";
let dir = "";
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(32).fill(1)]);

beforeAll(async () => {
  server = http.createServer((_request, response) => {
    response.writeHead(200, {
      "Content-Type": "image/png",
      "Content-Length": png.length,
    });
    response.end(png);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  url = `http://127.0.0.1:${address.port}/random.png`;
  dir = await mkdtemp(path.join(os.tmpdir(), "asmr-bg-"));
});

afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe("RemoteBackground", () => {
  it("keeps only the configured number of cached images", async () => {
    const settings = {
      backgroundRemoteUrl: url,
      backgroundRemoteLimit: 2,
      requestTimeout: 5000,
    } as unknown as AppSettings;
    const manager = new RemoteBackground(
      dir,
      () => settings,
      () => "",
    );
    await manager.init();
    await manager.refresh();
    await new Promise((resolve) => setTimeout(resolve, 8));
    await manager.refresh();
    await new Promise((resolve) => setTimeout(resolve, 8));
    const newest = await manager.refresh();

    const files = (await readdir(dir)).sort();
    expect(files).toHaveLength(2);
    expect(files).toContain(path.basename(newest));
    expect(manager.current()).toBe(newest);
  });
});
