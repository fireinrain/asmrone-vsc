import { API_MIRRORS, type ApiMirrorProbe } from "../shared/protocol";
import { setBestApiMirror } from "./apiMirrors";
import { probeProxy } from "./http";

/**
 * Probes every built-in endpoint and remembers the fastest reachable one.
 * Any response below HTTP 500 counts as reachable (even 401), so this works
 * before login.
 */
export async function probeApiMirrors(
  proxy: string,
  timeout = 5000,
): Promise<ApiMirrorProbe[]> {
  const results = await Promise.all(
    API_MIRRORS.map(async (mirror) => {
      const probe = await probeProxy(
        proxy,
        `${mirror.url}works?page=1&pageSize=1`,
        timeout,
      );
      return {
        ...mirror,
        ok: probe.ok,
        latency: probe.latency,
        error: probe.error,
      };
    }),
  );
  const best = results
    .filter((result) => result.ok)
    .sort((a, b) => a.latency - b.latency)[0];
  if (best) setBestApiMirror(best.id);
  return results;
}
