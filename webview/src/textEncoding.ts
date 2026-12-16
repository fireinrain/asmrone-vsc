/**
 * Decodes subtitle / text bytes with automatic encoding detection.
 *
 * Order: BOM → ISO-2022-JP escape → strict UTF-8 → best-scoring legacy
 * candidate (Japanese / Korean / Chinese / Western). The scoring looks at
 * decoded script plausibility, so it covers the main Asian encodings plus
 * Windows-1252 for Western files.
 */

const CANDIDATES = [
  "shift_jis",
  "euc-jp",
  "euc-kr",
  "gb18030",
  "big5",
  "windows-1252",
  "windows-1253",
  "windows-1255",
  "windows-1256",
  "windows-874",
  "windows-1250",
  "windows-1254",
  "windows-1258",
  "windows-1251",
] as const;

// A small set of very common Han characters (simplified + traditional),
// used to prefer the encoding that produces real Chinese/Japanese text.
const COMMON_HANZI = new Set(
  "你字幕測测試试的一是不了在人有我他这中大为和国地到以说要时就出会可也对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日军者意无它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应战向头文体政美相见被利什二等产或新己制身果加西月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平系气题活尔更别打女变四神总何电数安少报才结反受目太量再感建务做接必场件计管期市直德资命山金指克许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切院让识候带导争运笑飞风",
);

// Very common Hangul syllables, used to recognise real Korean text rather
// than Hangul-shaped mojibake.
const COMMON_HANGUL = new Set(
  "이다는의요하고가지서에어한로기를수있게나도니면대정사자리안아세테스터트입막없었겠습니".split(
    "",
  ),
);

// Script-specific letters used by the Windows code pages, so a file is
// attributed to the right one when several of them decode without errors.
const CENTRAL_EUROPEAN = new Set("ěřůžščťďňłśźżćąęŘĚŮŽŠČŤĎŇŁŚŹŻĆĄĘ".split(""));
const TURKISH = new Set("ğışİŞĞ".split(""));
const COMMON_CYRILLIC = new Set("оеаинтсрвлкмдпуяыьгзбчйхжшюцщэфъёОЕАИНТСРВЛКМДПУЯ".split(""));
const COMMON_GREEK = new Set("αεικνοστυρπλμηχγωβδζθξφψάέήίόύώΑΕΙΚΝΟΣΤΥΡΠΛΜΗ".split(""));
const COMMON_HEBREW = new Set("יולארבהמתשנכעדחפקסזגטצףךםן".split(""));
const COMMON_ARABIC = new Set("اليمنوتربهسعكفقدجخحشصضطظزثغذءىة".split(""));
const COMMON_THAI = new Set("านรอเากมยลวดทสคบปหจขชพไแโใ่้๊๋์".split(""));

interface Analysis {
  score: number;
  cjk: number;
  commonHanzi: number;
  kana: number;
  hangul: number;
  commonHangul: number;
}

const CJK_LABELS = new Set(["shift_jis", "euc-jp", "euc-kr", "big5", "gb18030"]);

function analyze(text: string, label: string): Analysis {
  let score = 0;
  let cjk = 0;
  let commonHanzi = 0;
  let kana = 0;
  let hangul = 0;
  let commonHangul = 0;
  let cyrillic = 0;
  let greek = 0;
  let hebrew = 0;
  let arabic = 0;
  let thai = 0;
  let asciiLetters = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\n" || char === "\r" || char === "\t") {
      score += 0.2;
    } else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      score -= 30;
    } else if (code < 0x7f) {
      score += 1;
      if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) asciiLetters += 1;
    } else if (code >= 0x3040 && code <= 0x30ff) {
      kana += 1;
      score += 8;
    } else if (code >= 0xac00 && code <= 0xd7af) {
      hangul += 1;
      if (COMMON_HANGUL.has(char)) {
        commonHangul += 1;
        score += 7;
      } else {
        score += 4;
      }
    } else if (code >= 0x4e00 && code <= 0x9fff) {
      cjk += 1;
      if (COMMON_HANZI.has(char)) {
        commonHanzi += 1;
        score += 6;
      } else {
        score += 2;
      }
    } else if (code >= 0x0400 && code <= 0x04ff) {
      cyrillic += COMMON_CYRILLIC.has(char) ? 2 : 1;
    } else if (code >= 0x0370 && code <= 0x03ff) {
      greek += COMMON_GREEK.has(char) ? 2 : 1;
    } else if (code >= 0x0590 && code <= 0x05ff) {
      hebrew += COMMON_HEBREW.has(char) ? 2 : 1;
    } else if (code >= 0x0600 && code <= 0x06ff) {
      arabic += COMMON_ARABIC.has(char) ? 2 : 1;
    } else if (code >= 0x0e00 && code <= 0x0e7f) {
      thai += COMMON_THAI.has(char) ? 2 : 1;
    } else if (code >= 0x1e00 && code <= 0x1eff) {
      score += 4; // Vietnamese
    } else if (code >= 0x3000 && code <= 0x303f) {
      score += 2;
    } else if (code >= 0xff01 && code <= 0xff60) {
      score += 1.5;
    } else if (CENTRAL_EUROPEAN.has(char) || TURKISH.has(char)) {
      score += 8;
    } else if (code >= 0xa0 && code <= 0xff) {
      // Accented Latin letters are normal in Western text but are typical
      // mojibake when a CJK codec produces them.
      score += CJK_LABELS.has(label) ? -3 : 0.5;
    } else if (code === 0xfffd) {
      score -= 10;
    } else {
      score += 0.5;
    }
  }
  // A script only counts as a real match when it dominates the text;
  // a couple of stray letters is usually the wrong code page.
  for (const count of [cyrillic, greek, hebrew, arabic, thai]) {
    if (count >= 8) score += count * 2;
    else if (count > 0) score -= 6;
  }
  // Latin letters outnumbering a foreign script means a wrong code page.
  const scriptCount = Math.max(cyrillic, greek, hebrew, arabic, thai);
  if (scriptCount > 0 && asciiLetters > scriptCount) score -= 8;
  return { score, cjk, commonHanzi, kana, hangul, commonHangul };
}

function hasIso2022Jp(bytes: Uint8Array): boolean {
  for (let index = 0; index < bytes.length - 2; index += 1) {
    if (bytes[index] !== 0x1b) continue;
    if (bytes[index + 1] === 0x24 && (bytes[index + 2] === 0x42 || bytes[index + 2] === 0x40)) {
      return true;
    }
    if (bytes[index + 1] === 0x28 && (bytes[index + 2] === 0x4a || bytes[index + 2] === 0x49)) {
      return true;
    }
  }
  return false;
}

export function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xfe &&
    bytes[2] === 0 &&
    bytes[3] === 0
  ) {
    return new TextDecoder("utf-32le").decode(bytes.subarray(4));
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0 &&
    bytes[1] === 0 &&
    bytes[2] === 0xfe &&
    bytes[3] === 0xff
  ) {
    return new TextDecoder("utf-32be").decode(bytes.subarray(4));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  // UTF-16 without a BOM: many NUL bytes on one side of each pair.
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  const pairs = Math.floor(sample.length / 2);
  if (pairs >= 2) {
    let evenZeros = 0;
    let oddZeros = 0;
    for (let index = 0; index + 1 < sample.length; index += 2) {
      if (sample[index] === 0) evenZeros += 1;
      if (sample[index + 1] === 0) oddZeros += 1;
    }
    if (oddZeros > pairs * 0.6 && evenZeros < pairs * 0.1) {
      return new TextDecoder("utf-16le").decode(bytes);
    }
    if (evenZeros > pairs * 0.6 && oddZeros < pairs * 0.1) {
      return new TextDecoder("utf-16be").decode(bytes);
    }
  }

  if (hasIso2022Jp(bytes)) {
    try {
      return new TextDecoder("iso-2022-jp").decode(bytes);
    } catch {
      // Fall through to the scored candidates.
    }
  }

  // Valid UTF-8 is by far the most common case and is unambiguous.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8; score the legacy encodings below.
  }

  const scored: Array<{ label: string; text: string; score: number; analysis: Analysis }> = [];
  for (const label of CANDIDATES) {
    let text: string;
    try {
      text = new TextDecoder(label, { fatal: true }).decode(bytes);
    } catch {
      continue;
    }
    const analysis = analyze(text, label);
    let score = analysis.score;
    // A successful strict decode by a pair-based East Asian codec is a
    // stronger signal than an arbitrary single-byte mapping.
    const multibyteBonus: Record<string, number> = {
      shift_jis: 8,
      "euc-jp": 12,
      "euc-kr": 12,
      big5: 12,
      gb18030: 8,
    };
    score += multibyteBonus[label] ?? 0;
    // Mixed kana/hangul usually means the wrong encoding won by accident.
    if (analysis.kana && analysis.hangul > analysis.kana) score -= 8;
    if (analysis.hangul && analysis.kana > analysis.hangul) score -= 8;
    // Korean subtitles rarely mix many Hanja; a Hangul/CJK mix is usually
    // Chinese bytes decoded as Korean.
    if (analysis.hangul > 0 && analysis.cjk >= 2) score -= analysis.cjk * 4;
    // Several familiar Han characters: strong evidence for a CJK codec.
    if (analysis.commonHanzi >= 3) score += 15;
    const asian = analysis.cjk + analysis.kana + analysis.hangul;
    if (label !== "windows-1252" && asian <= 1 && text.length < 200) score -= 8;
    scored.push({ label, text, score, analysis });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return new TextDecoder("windows-1252").decode(bytes);

  // GBK and EUC-KR both decode many byte pairs cleanly. Prefer the Chinese
  // reading unless the Korean text has several common syllables.
  const chinese = scored.find((entry) => entry.label === "gb18030" || entry.label === "big5");
  const korean = scored.find((entry) => entry.label === "euc-kr");
  if (
    best.label === "euc-kr" &&
    chinese &&
    korean &&
    korean.analysis.commonHangul < 2 &&
    chinese.analysis.commonHanzi >= 1
  ) {
    return chinese.text;
  }

  // Single-byte code pages can turn CJK bytes into huge runs of plausible
  // Thai/Cyrillic/etc. When a CJK codec also decodes cleanly with real CJK
  // evidence, trust it unless the other candidate is far ahead.
  const cjkLabels = new Set(["shift_jis", "euc-jp", "euc-kr", "big5", "gb18030"]);
  const bestCjk = scored.find((entry) => cjkLabels.has(entry.label));
  const bestOther = scored.find((entry) => !cjkLabels.has(entry.label));
  if (bestCjk && bestOther) {
    const analysis = bestCjk.analysis;
    const hanziRatio = analysis.cjk ? analysis.commonHanzi / analysis.cjk : 0;
    const strongCjk =
      analysis.kana >= 2 ||
      analysis.hangul >= 2 ||
      (analysis.commonHanzi >= 3 && hanziRatio >= 0.25);
    if (strongCjk && bestCjk.score >= bestOther.score * 0.5) return bestCjk.text;
  }
  return best.text;
}
