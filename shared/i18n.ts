import type { Language } from "./protocol";
import { en } from "./locales/en";
import { ja } from "./locales/ja";
import { zhTw } from "./locales/zh-tw";

export const LANGUAGE_LABELS: Record<Language, string> = {
  "zh-cn": "简体中文",
  "zh-tw": "繁體中文",
  en: "English",
  ja: "日本語",
};

const dictionaries: Record<Exclude<Language, "zh-cn">, Record<string, string>> = {
  en,
  ja,
  "zh-tw": zhTw,
};

let current: Language = "zh-cn";

export function setLanguage(language: Language): void {
  current = language;
}

export function getLanguage(): Language {
  return current;
}

const NUMBER = /\d+/g;

/**
 * Looks up an exact translation, then falls back to a `{n}` template so
 * strings such as "已选 3 个标签" share one dictionary entry.
 */
export function translate(text: string, language: Language = current): string {
  if (!text || language === "zh-cn") return text;
  const dictionary = dictionaries[language];
  const direct = dictionary[text];
  if (direct) return direct;
  if (!/\d/.test(text)) return text;
  const template = text.replace(NUMBER, "{n}");
  const translated = dictionary[template];
  if (!translated) return text;
  const numbers = text.match(NUMBER) || [];
  let index = 0;
  return translated.replace(/\{n\}/g, () => numbers[index++] ?? "{n}");
}

export function t(text: string): string {
  return translate(text, current);
}
