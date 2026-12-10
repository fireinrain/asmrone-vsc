import { promises as fs } from "node:fs";
import path from "node:path";

const IMAGE_EXTENSION = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

/**
 * Resolves `builtin:<name>` to a file inside the extension's bundled
 * background directory. Anything else is treated as an absolute path.
 */
export function resolveBackgroundPath(value: string, builtinDir: string): string {
  if (!value.startsWith("builtin:")) return value;
  const name = path.basename(value.slice("builtin:".length));
  return path.join(builtinDir, name);
}

/** Lists the bundled background images (file names only). */
export async function listBuiltinBackgrounds(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir);
    return entries.filter((name) => IMAGE_EXTENSION.test(name)).sort();
  } catch {
    return [];
  }
}
