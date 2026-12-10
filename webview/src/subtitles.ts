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

/**
 * Parses WebVTT (the format asmr.one ships) as well as SRT. Cue markup such
 * as `<c>` / `<v Speaker>` is stripped so the panel shows plain text.
 */
export function parseSubtitles(raw: string): SubtitleCue[] {
  if (!raw) return [];
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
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
