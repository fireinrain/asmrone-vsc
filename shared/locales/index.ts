import type { Language } from "../protocol";
import { registerDictionary } from "../i18n";
import { en } from "./en";
import { ja } from "./ja";
import { zhTw } from "./zh-tw";

const dictionaries: Record<Exclude<Language, "zh-cn">, Record<string, string>> = {
  en,
  ja,
  "zh-tw": zhTw,
};

/** Dictionary for one language; Simplified Chinese is the source text. */
export function dictionaryFor(language: Language): Record<string, string> {
  if (language === "zh-cn") return {};
  return dictionaries[language] || {};
}

/** Registers every dictionary for extension-side use (status bar, toasts). */
export function registerAllDictionaries(): void {
  for (const [language, dictionary] of Object.entries(dictionaries)) {
    registerDictionary(language as Language, dictionary);
  }
}
