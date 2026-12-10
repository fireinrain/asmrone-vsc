export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

/** Parses `hh:mm:ss.mmm`, `mm:ss.mmm` and SRT's comma form. */
function parseTimestamp(value: string): number {
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/.exec(value.trim());
  if (!match) return Number.NaN;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4].padEnd(3, "0"));
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

/** LRC timestamps have no hour field: `[mm:ss.xx]` or `[mm:ss:xx]`. */
function parseLrcTimestamp(value: string): number | undefined {
  const match = /^(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(value.trim());
  if (!match) return undefined;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const fraction = match[3] ? Number(match[3].padEnd(3, "0")) / 1000 : 0;
  return minutes * 60 + seconds + fraction;
}

/** ASS/SSA time: `h:mm:ss.cc`. */
function parseAssTime(value: string): number {
  const match = /^(\d+):(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(value.trim());
  if (!match) return Number.NaN;
  const centis = match[4] ? Number(match[4].padEnd(2, "0")) / 100 : 0;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + centis;
}

/** WebVTT / SRT: blocks with a `-->` timing line. */
function parseTimedBlocks(text: string): SubtitleCue[] {
  const blocks = text.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0);
    if (!lines.length) continue;
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(lines[0])) continue;
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const [startPart, endPart] = lines[timingIndex].split("-->");
    if (!startPart || !endPart) continue;
    const start = parseTimestamp(startPart);
    const end = parseTimestamp(endPart.trim().split(/\s+/)[0]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const body = lines
      .slice(timingIndex + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!body) continue;
    cues.push({ start, end: end > start ? end : start + 1, text: body });
  }
  return cues;
}

/** LRC lyrics: `[mm:ss.xx]text`, several timestamps per line, `[offset:]`. */
function parseLrc(text: string): SubtitleCue[] {
  let offsetSeconds = 0;
  const lines: Array<{ start: number; text: string }> = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const offset = /^\[offset:([+-]?\d+)\]$/i.exec(line);
    if (offset) {
      offsetSeconds = Number(offset[1]) / 1000;
      continue;
    }
    const starts: number[] = [];
    let rest = line;
    let tag: RegExpExecArray | null;
    while ((tag = /^\[([^\]]+)\]/.exec(rest))) {
      const time = parseLrcTimestamp(tag[1]);
      if (time === undefined) break;
      starts.push(time);
      rest = rest.slice(tag[0].length);
    }
    if (!starts.length) continue;
    // Enhanced LRC word timings (`<00:12.34>`) are stripped from the text.
    const content = rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "").trim();
    if (!content) continue;
    for (const start of starts) lines.push({ start, text: content });
  }
  lines.sort((a, b) => a.start - b.start);
  return lines.map((line, index) => {
    const start = Math.max(0, line.start - offsetSeconds);
    const next = lines[index + 1];
    const end = next ? Math.max(start + 0.5, next.start - offsetSeconds) : start + 5;
    return { start, end, text: line.text };
  });
}

/** ASS / SSA dialogue lines. */
function parseAss(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let inEvents = false;
  let fields: string[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (/^\[events\]/i.test(line)) {
      inEvents = true;
      continue;
    }
    if (/^\[/.test(line)) {
      inEvents = false;
      continue;
    }
    if (!inEvents) continue;
    if (/^format\s*:/i.test(line)) {
      fields = line
        .slice(line.indexOf(":") + 1)
        .split(",")
        .map((field) => field.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue\s*:/i.test(line)) continue;
    const parts = line.slice(line.indexOf(":") + 1).split(",");
    const startIndex = fields.indexOf("start");
    const endIndex = fields.indexOf("end");
    const textIndex = fields.indexOf("text");
    if (startIndex < 0 || endIndex < 0 || parts.length <= Math.max(startIndex, endIndex)) {
      continue;
    }
    const start = parseAssTime(parts[startIndex]);
    const end = parseAssTime(parts[endIndex]);
    const body = parts
      .slice(textIndex >= 0 ? textIndex : parts.length - 1)
      .join(",")
      .replace(/\{[^}]*\}/g, "")
      .replace(/\\[Nn]/g, " ")
      .replace(/\\h/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!body || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    cues.push({ start, end: end > start ? end : start + 1, text: body });
  }
  return cues;
}

/** MicroDVD `{startFrame}{endFrame}text`, optional `{1}{1}fps` header. */
function parseMicroDvd(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let fps = 23.976;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    const match = /^\{(\d+)\}\{(\d+)\}(.*)$/.exec(line);
    if (!match) continue;
    const startFrame = Number(match[1]);
    const endFrame = Number(match[2]);
    const body = match[3];
    if (startFrame <= 1 && endFrame <= 1 && Number(body) > 0) {
      fps = Number(body);
      continue;
    }
    const content = body
      .replace(/\{[^}]*\}/g, "")
      .replace(/\|/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!content) continue;
    cues.push({ start: startFrame / fps, end: endFrame / fps, text: content });
  }
  return cues;
}

/** Last resort: show plain lines with a fixed cadence. */
function parsePlainText(text: string): SubtitleCue[] {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.map((line, index) => ({
    start: index * 3,
    end: index * 3 + 2.6,
    text: line,
  }));
}

/**
 * Parses the subtitle formats used by asmr.one and other common sources:
 * WebVTT, SRT, LRC, ASS/SSA and MicroDVD. Unknown text falls back to plain
 * lines so anything textual can still be displayed.
 */
export function parseSubtitles(raw: string): SubtitleCue[] {
  if (!raw) return [];
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let cues: SubtitleCue[];
  if (/-->/.test(text)) {
    cues = parseTimedBlocks(text);
  } else if (/^\s*\[Script Info\]/im.test(text) || /^\s*Dialogue\s*:/im.test(text)) {
    cues = parseAss(text);
  } else if (/^\s*\{\d+\}\{\d+\}/m.test(text)) {
    cues = parseMicroDvd(text);
  } else if (
    /^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/m.test(text) ||
    /\[offset:[+-]?\d+\]/i.test(text)
  ) {
    cues = parseLrc(text);
  } else {
    cues = parsePlainText(text);
  }
  if (!cues.length) cues = parsePlainText(text);
  return cues.sort((a, b) => a.start - b.start);
}

/**
 * Returns the index of the cue active at `time`, or -1 during a gap.
 * Cues are sorted by start time, so a binary search keeps this cheap enough
 * to run on every `timeupdate`.
 */
export function findActiveCue(cues: SubtitleCue[], time: number): number {
  if (!cues.length || !Number.isFinite(time)) return -1;
  let low = 0;
  let high = cues.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cues[mid].start <= time) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (found < 0) return -1;
  return time <= cues[found].end + 0.15 ? found : -1;
}

/**
 * During a gap returns the cue that just finished, so the panel can show a
 * waiting indicator at its end. Returns -1 while a cue is active or before
 * the first cue.
 */
export function findPendingCue(cues: SubtitleCue[], time: number): number {
  if (!cues.length || !Number.isFinite(time)) return -1;
  if (findActiveCue(cues, time) >= 0) return -1;
  let low = 0;
  let high = cues.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cues[mid].start <= time) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (found < 0) return -1;
  return time > cues[found].end + 0.15 ? found : -1;
}

export function formatCueTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}
