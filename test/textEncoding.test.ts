import { describe, expect, it } from "vitest";
import { decodeText } from "../webview/src/textEncoding";

function bytes(values: number[]): ArrayBuffer {
  return Uint8Array.from(values).buffer;
}

function ascii(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

describe("decodeText", () => {
  it("decodes UTF-8", () => {
    const encoded = new TextEncoder().encode("WEBVTT\n\nこんにちは\n");
    expect(decodeText(encoded.buffer)).toBe("WEBVTT\n\nこんにちは\n");
  });

  it("strips a UTF-8 BOM", () => {
    expect(decodeText(bytes([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("你好")]))).toBe(
      "你好",
    );
  });

  it("decodes UTF-16LE / BE with a BOM", () => {
    expect(decodeText(bytes([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]))).toBe("AB");
    expect(decodeText(bytes([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42]))).toBe("AB");
  });

  it("decodes Shift_JIS", () => {
    // こんにちは
    const data = bytes([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd]);
    expect(decodeText(data)).toBe("こんにちは");
  });

  it("decodes EUC-JP", () => {
    const data = bytes([0xa4, 0xb3, 0xa4, 0xf3, 0xa4, 0xcb, 0xa4, 0xc1, 0xa4, 0xcf]);
    expect(decodeText(data)).toBe("こんにちは");
  });

  it("decodes GBK", () => {
    // 你好
    expect(decodeText(bytes([0xc4, 0xe3, 0xba, 0xc3]))).toBe("你好");
  });

  it("decodes Big5", () => {
    // 你好
    expect(decodeText(bytes([0xa7, 0x41, 0xa6, 0x6e]))).toBe("你好");
  });

  it("keeps LRC structure when decoding a GBK file", () => {
    const header = ascii("[ti:track00_");
    const data = bytes([...header, 0xb1, 0xea, 0xcc, 0xe2, ...ascii("]\n[00:01.00]")]);
    expect(decodeText(data)).toBe("[ti:track00_标题]\n[00:01.00]");
  });
});
