import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({
  window: {
    createOutputChannel: () => ({ appendLine() {}, show() {}, dispose() {} }),
  },
}));

import { MediaServer } from "../src/mediaServer";
import type { AppSettings } from "../shared/protocol";

const settings = {
  apiBaseUrl: "https://api.asmr-200.com/api/",
} as AppSettings;

describe("MediaServer.backgroundUrl", () => {
  it("changes when the configured background changes", () => {
    let image = "/images/a.jpg";
    const media = new MediaServer(
      () => settings,
      () => undefined,
      () => "",
      () => "",
      undefined,
      () => image,
    );
    const first = media.backgroundUrl(undefined, image);
    expect(first).toMatch(/v=[0-9a-f]{10}/);
    image = "/images/b.jpg";
    expect(media.backgroundUrl(undefined, image)).not.toBe(first);

    expect(media.backgroundUrl("builtin.jpg")).toContain("name=builtin.jpg");
  });
});
