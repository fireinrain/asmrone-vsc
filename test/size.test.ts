import { describe, expect, it } from "vitest";
import { formatSize, parseSize } from "../src/size";

describe("parseSize", () => {
  it("parses units", () => {
    expect(parseSize("10GB")).toBe(10 * 1024 ** 3);
    expect(parseSize("512 MB")).toBe(512 * 1024 ** 2);
    expect(parseSize("1.5TB")).toBe(Math.round(1.5 * 1024 ** 4));
    expect(parseSize("2048")).toBe(2048);
  });

  it("rejects invalid or negative input", () => {
    expect(parseSize("-1GB")).toBeUndefined();
    expect(parseSize("abc")).toBeUndefined();
    expect(parseSize(Number.NaN)).toBeUndefined();
  });
});

describe("formatSize", () => {
  it("uses the largest fitting unit", () => {
    expect(formatSize(10 * 1024 ** 3)).toBe("10 GB");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(0)).toBe("0 B");
  });
});
