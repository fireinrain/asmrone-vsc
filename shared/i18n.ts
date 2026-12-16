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

let current: Language = "zh-cn";
const dictionaries = new Map<Language, Record<string, string>>([
  ["en", en],
  ["ja", ja],
  ["zh-tw", zhTw],
]);
const matcherCache = new Map<Language, PlaceholderMatcher[]>();

export function setLanguage(language: Language): void {
  current = language;
}

export function getLanguage(): Language {
  return current;
}

/**
 * Registers a dictionary at runtime. The webview requests only the active
 * language, so it does not bundle all locales.
 */
export function registerDictionary(
  language: Language,
  dictionary: Record<string, string> | undefined,
): void {
  if (!dictionary) return;
  dictionaries.set(language, dictionary);
  matcherCache.delete(language);
}

const NUMBER = /\d+/g;

interface PlaceholderMatcher {
  re: RegExp;
  names: string[];
  template: string;
}

/** Builds `{name}`-aware matchers once per language. */
function placeholderMatchers(language: Language): PlaceholderMatcher[] {
  const cached = matcherCache.get(language);
  if (cached) return cached;
  const dictionary = dictionaries.get(language) || {};
  const matchers: PlaceholderMatcher[] = [];
  for (const [key, template] of Object.entries(dictionary)) {
    if (!/\{[^}]+\}/.test(key)) continue;
    const names: string[] = [];
    const source = key
      .split(/(\{[^}]+\})/)
      .map((part) => {
        const placeholder = /^\{([^}]+)\}$/.exec(part);
        if (placeholder) {
          names.push(placeholder[1]);
          return "(.+?)";
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    matchers.push({ re: new RegExp(`^${source}$`), names, template });
  }
  matcherCache.set(language, matchers);
  return matchers;
}

/**
 * Looks up an exact translation, then falls back to template matching so
 * strings such as "已选 3 个标签" or "确定删除「X」吗？" share one entry.
 */
export function translate(text: string, language: Language = current): string {
  if (!text || language === "zh-cn") return text;
  const dictionary = dictionaries.get(language);
  if (!dictionary) return text;
  const direct = dictionary[text];
  if (direct) return direct;
  const template = text.replace(NUMBER, "{n}");
  const translated = dictionary[template];
  if (translated) {
    const numbers = text.match(NUMBER) || [];
    let index = 0;
    return translated.replace(/\{n\}/g, () => numbers[index++] ?? "{n}");
  }
  for (const matcher of placeholderMatchers(language)) {
    const match = matcher.re.exec(text);
    if (!match) continue;
    const values = new Map(matcher.names.map((name, index) => [name, match[index + 1]]));
    return matcher.template.replace(
      /\{([^}]+)\}/g,
      (whole, name: string) => values.get(name) ?? whole,
    );
  }
  return text;
}

export function t(text: string): string {
  return translate(text, current);
}
