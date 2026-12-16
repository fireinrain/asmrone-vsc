import { describe, expect, it } from "vitest";
import { registerDictionary, setLanguage, translate } from "../shared/i18n";

describe("i18n", () => {
  it("uses the statically bundled dictionaries", () => {
    setLanguage("en");
    expect(translate("推荐")).toBe("Recommended");
    setLanguage("ja");
    expect(translate("推荐")).toBe("おすすめ");
  });

  it("supports runtime registration and templates", () => {
    registerDictionary("zh-tw", { 测试文案: "測試文案", "已选 {n} 个": "已選 {n} 個" });
    setLanguage("zh-tw");
    expect(translate("测试文案")).toBe("測試文案");
    expect(translate("已选 3 个")).toBe("已選 3 個");
    expect(translate("未知文案")).toBe("未知文案");
  });
});
