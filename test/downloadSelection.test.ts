import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({}));

import { matchSubtitles, selectResources } from "../src/downloadManager";

const mediaEntries = [
  { key: "m1", kind: "audio", title: "Track01.mp3", remoteUrl: "u-mp3", format: "mp3" },
  { key: "m2", kind: "audio", title: "Track01.wav", remoteUrl: "u-wav", format: "wav" },
] as never;

const textEntries = [
  { key: "s1", kind: "text", title: "Track01.mp3.vtt", remoteUrl: "u-mp3-vtt", format: "vtt" },
  { key: "s2", kind: "text", title: "Track01.wav.vtt", remoteUrl: "u-wav-vtt", format: "vtt" },
  { key: "s3", kind: "text", title: "Track02.mp3.vtt", remoteUrl: "u-extra", format: "vtt" },
  { key: "s4", kind: "text", title: "Track01.txt", remoteUrl: "u-txt", format: "txt" },
] as never;

describe("matchSubtitles", () => {
  it("pairs at most one subtitle per audio resource", () => {
    const matched = matchSubtitles(mediaEntries, textEntries);
    expect(matched.size).toBe(2);
    expect(matched.get("m1")?.key).toBe("s1");
    expect(matched.get("m2")?.key).toBe("s2");
  });
});

describe("selectResources", () => {
  const tracks = {
    selectedGroup: "mp3",
    groups: [
      { key: "mp3", kind: "media", title: "MP3", resources: [{ key: "m1" }, { key: "m2" }] },
      { key: "wav", kind: "media", title: "WAV", resources: [{ key: "w1" }] },
      {
        key: "subtitle",
        kind: "subtitle",
        title: "字幕",
        resources: [{ key: "s1" }, { key: "s2" }],
      },
      { key: "image", kind: "image", title: "图片", resources: [{ key: "i1" }] },
    ],
    resources: [
      { key: "m1" },
      { key: "m2" },
      { key: "w1" },
      { key: "s1" },
      { key: "s2" },
      { key: "i1" },
    ],
  } as never;

  it("includes every resource for all", () => {
    expect(selectResources(tracks, "all")).toHaveLength(6);
  });

  it("includes the displayed groups", () => {
    expect(selectResources(tracks, "displayed")).toHaveLength(6);
  });

  it("keeps non-audio groups plus the selected audio format", () => {
    const keys = selectResources(tracks, "default").map((entry) => entry.key);
    expect(keys).toEqual(["m1", "m2", "s1", "s2", "i1"]);
    expect(keys).not.toContain("w1");
  });
});
