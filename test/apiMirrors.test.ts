import { describe, expect, it } from "vitest";
import { bestApiMirror, resolveApiBase, setBestApiMirror } from "../src/apiMirrors";

describe("resolveApiBase", () => {
  it("returns each built-in mirror", () => {
    expect(resolveApiBase("original", "")).toBe("https://api.asmr.one/api/");
    expect(resolveApiBase("mirror100", "")).toBe("https://api.asmr-100.com/api/");
    expect(resolveApiBase("mirror200", "")).toBe("https://api.asmr-200.com/api/");
    expect(resolveApiBase("mirror300", "")).toBe("https://api.asmr-300.com/api/");
  });

  it("normalizes a custom endpoint", () => {
    expect(resolveApiBase("custom", "api.example.com/api")).toBe(
      "https://api.example.com/api/",
    );
    expect(resolveApiBase("custom", "http://127.0.0.1:8080")).toBe(
      "http://127.0.0.1:8080/",
    );
  });

  it("uses the probed mirror in auto mode", () => {
    setBestApiMirror("mirror300");
    expect(bestApiMirror().id).toBe("mirror300");
    expect(resolveApiBase("auto", "")).toBe("https://api.asmr-300.com/api/");
    setBestApiMirror("mirror200");
  });
});
