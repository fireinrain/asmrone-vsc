import { translate } from "../../shared/i18n";
import type { Language } from "../../shared/protocol";

const ATTRIBUTES = ["title", "placeholder", "aria-label"];

interface TextRecord {
  original: string;
  written: string;
}

interface AttrRecord {
  original: string;
  written: string;
}

function translatePreservingSpace(text: string, language: Language): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!match) return text;
  const [, lead, core, trail] = match;
  if (!core) return text;
  return `${lead}${translate(core, language)}${trail}`;
}

/**
 * Translates already-rendered DOM text and a few attributes, then keeps
 * following React updates through a MutationObserver. This lets the whole
 * webview switch languages without threading a hook through every component.
 */
export function installDomI18n(root: HTMLElement, language: Language): () => void {
  const textRecords = new Map<Text, TextRecord>();
  const attrRecords = new Map<Element, Map<string, AttrRecord>>();

  // Timestamps, counters and percentages change constantly during playback
  // and never contain translatable text.
  const isNumeric = (value: string): boolean => /^[\s\d:./·%+\-–—x×]*$/i.test(value);

  const applyText = (node: Text): void => {
    const value = node.nodeValue;
    if (!value || isNumeric(value)) return;
    const record = textRecords.get(node);
    if (record && value === record.written) return;
    const written = translatePreservingSpace(value, language);
    textRecords.set(node, { original: value, written });
    if (written !== value) node.nodeValue = written;
  };

  const applyAttr = (element: Element, name: string): void => {
    const value = element.getAttribute(name);
    if (value == null || isNumeric(value)) return;
    let records = attrRecords.get(element);
    if (!records) {
      records = new Map();
      attrRecords.set(element, records);
    }
    const record = records.get(name);
    if (record && value === record.written) return;
    const written = translate(value, language);
    records.set(name, { original: value, written });
    if (written !== value) element.setAttribute(name, written);
  };

  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      applyText(node as Text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const tag = element.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "CODE" || tag === "PRE") return;
    for (const name of ATTRIBUTES) applyAttr(element, name);
    element.childNodes.forEach(walk);
  };

  walk(root);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "characterData" && mutation.target.nodeType === Node.TEXT_NODE) {
        applyText(mutation.target as Text);
      } else if (mutation.type === "attributes" && mutation.attributeName) {
        applyAttr(mutation.target as Element, mutation.attributeName);
      } else if (mutation.type === "childList") {
        mutation.addedNodes.forEach(walk);
      }
    }
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRIBUTES,
  });

  return () => {
    observer.disconnect();
    for (const [node, record] of textRecords) {
      if (node.isConnected && node.nodeValue === record.written)
        node.nodeValue = record.original;
    }
    for (const [element, records] of attrRecords) {
      if (!element.isConnected) continue;
      for (const [name, record] of records) {
        if (element.getAttribute(name) === record.written) {
          element.setAttribute(name, record.original);
        }
      }
    }
    textRecords.clear();
    attrRecords.clear();
  };
}
