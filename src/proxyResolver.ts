import type {
  AppSettings,
  ProxyCandidateInfo,
  ProxyResolution,
  ProxySource,
} from "../shared/protocol";
import { probeProxy } from "./http";
import { log, normalizeProxy } from "./logger";
import { detectSystemProxies } from "./systemProxy";

interface Candidate {
  url: string;
  kind: ProxySource;
  origin: string;
}

const FAILURE_REFRESH_INTERVAL = 30_000;

function probeUrl(settings: AppSettings): string {
  const base = settings.apiBaseUrl.endsWith("/")
    ? settings.apiBaseUrl
    : `${settings.apiBaseUrl}/`;
  return `${base}works?page=1&pageSize=1`;
}

function probeTimeout(settings: AppSettings): number {
  return Math.min(5000, Math.max(2500, settings.requestTimeout));
}

function toCandidateInfo(
  candidate: Candidate,
  probe: { ok: boolean; latency: number; status?: number; error?: string },
): ProxyCandidateInfo {
  return {
    url: candidate.url,
    kind: candidate.kind,
    origin: candidate.origin,
    ok: probe.ok,
    latency: probe.latency,
    status: probe.status,
    error: probe.error,
  };
}

function directResolution(settings: AppSettings, error?: string): ProxyResolution {
  return {
    mode: settings.proxyMode,
    effective: "",
    source: "direct",
    candidates: [],
    error,
    resolvedAt: Date.now(),
  };
}

export class ProxyResolver {
  private state: ProxyResolution = {
    mode: "auto",
    effective: "",
    source: "direct",
    candidates: [],
    resolvedAt: 0,
  };
  private inflight?: Promise<ProxyResolution>;
  private lastFailureRefresh = 0;

  constructor(
    private readonly getSettings: () => AppSettings,
    private readonly onResolved?: (resolution: ProxyResolution) => void,
  ) {}

  /** The proxy URL currently in use; "" means direct / VS Code-managed. */
  get effectiveProxy(): string {
    return this.state.effective;
  }

  resolution(): ProxyResolution {
    return this.state;
  }

  /**
   * Build the candidate list for the given settings and probe them in
   * priority order, stopping at the first success. With `probeAll`, every
   * candidate is probed (used by the settings dialog to show full status).
   * Does not mutate the resolver state, so it is safe for settings tests.
   */
  async resolve(
    settings: AppSettings,
    forceDetection = false,
    probeAll = false,
  ): Promise<ProxyResolution> {
    const candidates = await this.buildCandidates(settings, forceDetection);
    if (candidates.length === 0) {
      return directResolution(settings, "没有可用的代理候选");
    }
    const target = probeUrl(settings);
    const timeout = probeTimeout(settings);
    const results: ProxyCandidateInfo[] = [];
    if (probeAll) {
      results.push(
        ...(await Promise.all(
          candidates.map(async (candidate) => {
            const probe = await probeProxy(candidate.url, target, timeout);
            return toCandidateInfo(candidate, probe);
          }),
        )),
      );
    } else {
      for (const candidate of candidates) {
        const probe = await probeProxy(candidate.url, target, timeout);
        results.push(toCandidateInfo(candidate, probe));
        if (probe.ok) break;
      }
    }

    const winner = results.find((result) => result.ok);
    if (winner) {
      return {
        mode: settings.proxyMode,
        effective: winner.url,
        source: winner.kind,
        candidates: results,
        resolvedAt: Date.now(),
      };
    }

    const detail = results
      .map((result) => {
        const name = result.origin || (result.url || "直连");
        return result.error ? `${name}（${result.error}）` : name;
      })
      .join("；");
    return {
      mode: settings.proxyMode,
      effective: "",
      source: "direct",
      candidates: results,
      error: `所有候选代理均不可用：${detail}`,
      resolvedAt: Date.now(),
    };
  }

  /** Re-resolve using the current settings and publish the result. */
  async refresh(forceDetection = false, probeAll = false): Promise<ProxyResolution> {
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      const settings = this.getSettings();
      let resolution: ProxyResolution;
      try {
        resolution = await this.resolve(settings, forceDetection, probeAll);
      } catch (error) {
        resolution = directResolution(
          settings,
          error instanceof Error ? error.message : String(error),
        );
      }
      this.state = resolution;
      this.onResolved?.(resolution);
      return resolution;
    })();
    try {
      return await this.inflight;
    } finally {
      this.inflight = undefined;
    }
  }

  /**
   * Called after a request fails without an HTTP response. Re-detecting the
   * proxy lets a recovered system proxy take over (or a dead one be skipped).
   */
  noteRequestFailure(): void {
    const now = Date.now();
    if (now - this.lastFailureRefresh < FAILURE_REFRESH_INTERVAL) return;
    this.lastFailureRefresh = now;
    log("检测到网络请求失败，正在后台重新探测代理…");
    void this.refresh(true).catch(() => {
      /* refresh already logs and falls back to direct */
    });
  }

  private async buildCandidates(
    settings: AppSettings,
    forceDetection: boolean,
  ): Promise<Candidate[]> {
    const mode = settings.proxyMode;
    if (mode === "direct") {
      return [{ url: "", kind: "direct", origin: "直连" }];
    }

    const list: Candidate[] = [];
    const custom = normalizeProxy(settings.proxy);
    const forceCustom = settings.forceCustomProxy && Boolean(custom);
    if ((mode === "auto" || mode === "system") && !forceCustom) {
      const detected = await detectSystemProxies(forceDetection, probeUrl(settings));
      for (const entry of detected) {
        list.push({ url: entry.url, kind: "system", origin: entry.origin });
      }
    }
    if (mode === "auto" || mode === "custom" || forceCustom) {
      if (custom) {
        list.push({ url: custom, kind: "custom", origin: "自定义代理（asmrOne.proxy）" });
      }
    }
    // Direct is always the last resort. With an explicit custom/system mode
    // this still matches the historical "empty proxy = direct" behavior.
    list.push({ url: "", kind: "direct", origin: "直连" });

    const unique: Candidate[] = [];
    for (const candidate of list) {
      if (!unique.some((item) => item.url === candidate.url)) unique.push(candidate);
    }
    return unique;
  }
}
