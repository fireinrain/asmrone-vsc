import { describe, expect, it } from "vitest";
import { buildWorkTracks } from "../src/convert";

const media = {
  streamUrl: (url: string) => url,
  imageUrl: (url: string) => url,
} as never;

const work = {
  id: 1,
  title: "test",
  coverUrl: "",
  coverRemoteUrl: "",
  sourceId: "RJ000001",
} as never;

const raw = [
  {
    type: "folder",
    title: "WAV",
    children: [
      { type: "audio", title: "a.wav", mediaStreamUrl: "https://x/a.wav", duration: 1 },
    ],
  },
  {
    type: "folder",
    title: "MP3",
    children: [
      { type: "audio", title: "a.mp3", mediaStreamUrl: "https://x/a.mp3", duration: 1 },
    ],
  },
  {
    type: "folder",
    title: "MP3 SE",
    children: [
      { type: "audio", title: "b.mp3", mediaStreamUrl: "https://x/b.mp3", duration: 1 },
    ],
  },
] as never;

describe("buildWorkTracks source ranking", () => {
  it("prefers mp3 by default", () => {
    expect(buildWorkTracks(work, raw, media, "auto", false).folders[0].key).toBe("MP3");
  });

  it("prefers sound-effect folders when enabled", () => {
    expect(buildWorkTracks(work, raw, media, "auto", true).folders[0].key).toBe("MP3 SE");
  });

  it("honours an explicit format", () => {
    expect(buildWorkTracks(work, raw, media, "wav", false).folders[0].key).toBe("WAV");
  });

  it("falls back to the default order for a missing format", () => {
    expect(buildWorkTracks(work, raw, media, "aac", false).folders[0].key).toBe("MP3");
  });
});

describe("resource deduplication", () => {
  it("keeps the longest same-named media and the first on ties", () => {
    const duplicated = [
      {
        type: "folder",
        title: "MP3",
        children: [
          {
            type: "audio",
            title: "same.mp3",
            mediaStreamUrl: "https://x/first.mp3",
            duration: 10,
          },
          {
            type: "audio",
            title: "same.mp3",
            mediaStreamUrl: "https://x/second.mp3",
            duration: 20,
          },
          {
            type: "audio",
            title: "tie.mp3",
            mediaStreamUrl: "https://x/tie-a.mp3",
            duration: 5,
          },
          {
            type: "audio",
            title: "tie.mp3",
            mediaStreamUrl: "https://x/tie-b.mp3",
            duration: 5,
          },
        ],
      },
    ] as never;
    const group = buildWorkTracks(work, duplicated, media, "auto", false).groups.find(
      (entry) => entry.kind === "media",
    );
    expect(group?.resources.find((entry) => entry.title === "same.mp3")?.remoteUrl).toBe(
      "https://x/second.mp3",
    );
    expect(group?.resources.find((entry) => entry.title === "tie.mp3")?.remoteUrl).toBe(
      "https://x/tie-a.mp3",
    );
  });
});
