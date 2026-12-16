import { describe, expect, it } from "vitest";
import {
  findActiveCue,
  findPendingCue,
  parseSubtitles,
} from "../webview/src/subtitles";

describe("parseSubtitles", () => {
  it("parses WebVTT", () => {
    const cues = parseSubtitles(
      "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello\n\n00:00:04.000 --> 00:00:06.000 align:start\nWorld\n",
    );
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ start: 1, end: 3, text: "Hello" });
  });

  it("parses SRT with comma milliseconds", () => {
    const cues = parseSubtitles(
      "1\n00:00:01,000 --> 00:00:03,000\n你好\n\n2\n00:00:04,500 --> 00:00:06,000\n世界\n",
    );
    expect(cues).toHaveLength(2);
    expect(cues[1].start).toBeCloseTo(4.5);
    expect(cues[1].text).toBe("世界");
  });

  it("parses LRC with metadata, offset, repeated timestamps and enhanced tags", () => {
    const cues = parseSubtitles(
      "[ti:Test]\n[ar:Someone]\n[offset:500]\n[00:12.34]第一句\n[00:15.00][00:30.00]重复句\n[00:20.5]<00:20.5>增强<00:21.0>歌词\n",
    );
    expect(cues).toHaveLength(4);
    expect(cues[0].start).toBeCloseTo(11.84);
    expect(cues.filter((cue) => cue.text === "重复句")).toHaveLength(2);
    expect(cues.some((cue) => cue.text === "增强歌词")).toBe(true);
  });

  it("parses ASS dialogue lines", () => {
    const cues = parseSubtitles(
      "[Script Info]\nTitle: Test\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,{\\i1}Hello, world{\\i0}\\NSecond line\n",
    );
    expect(cues).toHaveLength(1);
    expect(cues[0].start).toBeCloseTo(1);
    expect(cues[0].end).toBeCloseTo(3.5);
    expect(cues[0].text).toContain("Hello, world");
    expect(cues[0].text).toContain("Second line");
  });

  it("parses MicroDVD frames with the fps header", () => {
    const cues = parseSubtitles("{1}{1}25\n{25}{75}Hello|world\n{100}{150}Second\n");
    expect(cues).toHaveLength(2);
    expect(cues[0].start).toBeCloseTo(1);
    expect(cues[0].end).toBeCloseTo(3);
    expect(cues[0].text).toBe("Hello world");
  });

  it("falls back to plain text", () => {
    const cues = parseSubtitles("just a line\nanother line\n");
    expect(cues).toHaveLength(2);
    expect(cues[1].text).toBe("another line");
  });
});

describe("cue lookup", () => {
  const cues = parseSubtitles(
    "1\n00:00:00,000 --> 00:00:01,000\na\n\n2\n00:00:02,000 --> 00:00:03,000\nb\n",
  );

  it("finds the active cue", () => {
    expect(findActiveCue(cues, 0.5)).toBe(0);
    expect(findActiveCue(cues, 2.5)).toBe(1);
    expect(findActiveCue(cues, 1.5)).toBe(-1);
  });

  it("reports the pending cue during a gap", () => {
    expect(findPendingCue(cues, 1.5)).toBe(0);
    expect(findPendingCue(cues, 2.5)).toBe(-1);
  });
});
