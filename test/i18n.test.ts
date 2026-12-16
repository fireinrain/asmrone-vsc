import { describe, expect, it } from "vitest";
import { registerDictionary, setLanguage, translate } from "../shared/i18n";

describe("i18n", () => {
  it("translates after a dictionary is registered at runtime", () => {
    registerDictionary("en", {
      播放测试: "Play test",
      "已选 {n} 个": "{n} selected",
    });
    setLanguage("en");
    expect(translate("播放测试")).toBe("Play test");
    expect(translate("已选 3 个")).toBe("3 selected");
    expect(translate("未知文案")).toBe("未知文案");
  });

  it("returns the source text before any dictionary is loaded", () => {
    setLanguage("ja");
    expect(translate("尚未加载")).toBe("尚未加载");
  });
});
