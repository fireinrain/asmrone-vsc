const UNIT_FACTORS: Record<string, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
};

/**
 * Parses a human size such as "10GB", "512 MB" or a plain byte number.
 * Returns undefined for negative or malformed input.
 */
export function parseSize(input: string | number | undefined): number | undefined {
  if (typeof input === "number") {
    return Number.isFinite(input) && input >= 0 ? Math.round(input) : undefined;
  }
  const match = /^\s*(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB)?\s*$/i.exec(String(input ?? ""));
  if (!match) return undefined;
  const value = Number(match[1]);
  const factor = UNIT_FACTORS[(match[2] || "B").toUpperCase()] ?? 1;
  return Math.round(value * factor);
}

/** Formats bytes using the largest binary unit that fits. */
export function formatSize(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? Math.round(value) : Number(value.toFixed(digits));
  return `${rounded} ${units[unit]}`;
}
