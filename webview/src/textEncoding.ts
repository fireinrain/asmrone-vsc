/**
 * Decodes subtitle / text bytes with automatic encoding detection.
 *
 * Order: BOM → strict UTF-8 → Japanese byte heuristics (Shift_JIS vs
 * EUC-JP) → GB18030 if it yields clean CJK → Windows-1252 fallback.
 */
export function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }

  // Valid UTF-8 is by far the most common case.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8; try the Japanese encodings below.
  }

  let shiftJis = 0;
  let eucJp = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index];
    if (byte < 0x80) continue;
    const next = bytes[index + 1];
    if ((byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xef)) {
      if (next !== undefined && ((next >= 0x40 && next <= 0x7e) || (next >= 0x80 && next <= 0xfc))) {
        shiftJis += 2;
        index += 1;
        continue;
      }
      shiftJis += 1;
      continue;
    }
    if (byte >= 0xa1 && byte <= 0xfe) {
      if (next !== undefined && next >= 0xa1 && next <= 0xfe) {
        eucJp += 2;
        index += 1;
      } else {
        eucJp += 1;
      }
    }
  }

  if (shiftJis || eucJp) {
    const label = shiftJis >= eucJp ? "shift_jis" : "euc-jp";
    return new TextDecoder(label).decode(bytes);
  }

  // Chinese encodings: accept GB18030 only when it decodes without errors
  // and produces real CJK text.
  const gb = new TextDecoder("gb18030").decode(bytes);
  if (!gb.includes("\uFFFD") && /[\u4e00-\u9fff]/.test(gb)) return gb;

  return new TextDecoder("windows-1252").decode(bytes);
}
