import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({
  commands: { executeCommand: vi.fn(async () => undefined) },
  window: {
    showOpenDialog: vi.fn(async () => undefined),
    createWebviewPanel: vi.fn(),
    createStatusBarItem: vi.fn(() => ({ show() {}, hide() {}, dispose() {} })),
    createOutputChannel: vi.fn(() => ({ appendLine() {}, show() {}, dispose() {} })),
    showErrorMessage: vi.fn(),
    showInformationMessage: vi.fn(),
  },
  workspace: { getConfiguration: vi.fn(() => ({ get: (_k: string, f: unknown) => f })) },
  env: { openExternal: vi.fn(async () => true) },
  Uri: {
    parse: (value: string) => value,
    file: (value: string) => value,
    joinPath: (...p: string[]) => p.join("/"),
  },
  ConfigurationTarget: { Global: 1 },
  StatusBarAlignment: { Left: 1 },
  ViewColumn: { Active: -1 },
  MarkdownString: class {
    appendMarkdown() {}
  },
}));

import { Router, type RouterContext } from "../src/router";
import { DEFAULT_SETTINGS, type AppSettings } from "../shared/protocol";

function makeContext(overrides: Partial<RouterContext> = {}): {
  ctx: RouterContext;
  settings: AppSettings;
  updateSetting: ReturnType<typeof vi.fn>;
  openVideo: ReturnType<typeof vi.fn>;
  dlsiteTranslate: ReturnType<typeof vi.fn>;
  getPlaylists: ReturnType<typeof vi.fn>;
} {
  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    apiBaseUrl: "https://api.example.com/api/",
  };
  const updateSetting = vi.fn(async (key: keyof AppSettings, value: unknown) => {
    (settings as unknown as Record<string, unknown>)[key] = value;
    return settings;
  });
  const openVideo = vi.fn();
  const dlsiteTranslate = vi.fn(async (texts: string[]) => texts.map((text) => `T:${text}`));
  const getPlaylists = vi.fn(async () => ({
    playlists: [
      { id: "a", name: "我的列表", privacy: 0, works_count: 2 },
      { id: "b", name: "__SYS_PLAYLIST_MARKED", privacy: 0, works_count: 1 },
    ],
    pagination: { currentPage: 1, pageSize: 100, totalCount: 2 },
  }));

  const ctx: RouterContext = {
    version: "test",
    api: {
      getPlaylists,
      getReviews: vi.fn(),
      getAllReviewIds: vi.fn(async () => []),
      getCircles: vi.fn(async () => []),
      similarWorks: vi.fn(async () => ({
        works: [],
        pagination: { currentPage: 1, pageSize: 20, totalCount: 0 },
      })),
      getVas: vi.fn(async () => []),
      getTags: vi.fn(async () => []),
    } as never,
    auth: {
      currentUser: {
        isGuest: false,
        name: "user",
        loggedIn: true,
        group: "user",
        recommenderUuid: "",
      },
      authState: {
        user: { isGuest: false, name: "user" },
        apiBaseUrl: "",
        hasStoredToken: false,
      },
      handleUnauthorized: vi.fn(),
    } as never,
    library: {
      getDetail: vi.fn(async () => ({ id: 1, title: "w", sourceId: "RJ000001" })),
      getTracks: vi.fn(),
      invalidate: vi.fn(),
      cachedWorkList: [],
    } as never,
    store: {
      getStats: vi.fn(() => ({
        totalSeconds: 120,
        totalPlays: 3,
        workCount: 1,
        trackCount: 1,
        circleCount: 1,
        vaCount: 0,
        activeDays: 1,
        streak: 1,
        favoriteCount: 0,
        updatedAt: 0,
        days: [],
        topWorks: [],
        topCircles: [],
        topVas: [],
      })),
      resetStats: vi.fn(),
      listHistory: vi.fn(() => []),
      clearHistory: vi.fn(),
    } as never,
    player: {
      snapshot: vi.fn(() => ({})),
      queueSnapshot: vi.fn(() => ({ items: [], index: -1 })),
    } as never,
    media: {
      backgroundUrl: vi.fn(() => "http://127.0.0.1:1/background?token=t"),
      localUrl: vi.fn((value: string) => `local:${value}`),
      streamUrl: vi.fn((value: string) => `stream:${value}`),
      imageUrl: vi.fn((value: string) => `image:${value}`),
    } as never,
    downloads: {
      downloadDir: "",
      freeSpace: vi.fn(async () => 1024 ** 4),
      listLocal: vi.fn(async () => []),
      start: vi.fn(async () => ({ id: "1", status: "queued" })),
      playLocal: vi.fn(async () => ({})),
    } as never,
    dlsite: { getReviews: vi.fn(), translate: dlsiteTranslate } as never,
    cache: { info: vi.fn(), clear: vi.fn() } as never,
    builtinBackgroundsDir: "",
    proxy: { resolution: vi.fn(() => ({})), effectiveProxy: "", refresh: vi.fn() } as never,
    getSettings: () => settings,
    updateSetting: updateSetting as never,
    createApi: vi.fn() as never,
    onSettingsChanged: vi.fn(),
    onFavoritesChanged: vi.fn(),
    onHistoryChanged: vi.fn(),
    onAuthChanged: vi.fn(),
    onSubtitleActive: vi.fn(),
    openVideo: openVideo as never,
    settingOverrides: {},
    saveSettingOverrides: vi.fn(async () => undefined),
    toast: vi.fn(),
    ...overrides,
  };
  return { ctx, settings, updateSetting, openVideo, dlsiteTranslate, getPlaylists };
}

describe("Router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns statistics and resets them", async () => {
    const { ctx } = makeContext();
    const router = new Router(ctx);
    const stats = (await router.handle("stats/get", {})) as { totalSeconds: number };
    expect(stats.totalSeconds).toBe(120);
    await router.handle("stats/reset", {});
    expect(
      (ctx.store as unknown as { resetStats: ReturnType<typeof vi.fn> }).resetStats,
    ).toHaveBeenCalled();
  });

  it("persists a valid setting", async () => {
    const { ctx, updateSetting } = makeContext();
    const router = new Router(ctx);
    const next = (await router.handle("settings/updateMany", {
      settings: { pageSize: 30 },
    })) as AppSettings;
    expect(updateSetting).toHaveBeenCalledWith("pageSize", 30);
    expect(next.pageSize).toBe(30);
  });

  it("rejects an invalid download limit before writing", async () => {
    const { ctx, updateSetting } = makeContext();
    const router = new Router(ctx);
    await expect(
      router.handle("settings/updateMany", { settings: { downloadLimit: "-1GB" } }),
    ).rejects.toThrow();
    expect(updateSetting).not.toHaveBeenCalled();
  });

  it("validates video URLs", async () => {
    const { ctx, openVideo } = makeContext();
    const router = new Router(ctx);
    await expect(router.handle("video/open", { url: "file:///x.mp4" })).rejects.toThrow();
    expect(openVideo).not.toHaveBeenCalled();
    await router.handle("video/open", { url: "https://x.test/a.mp4", title: "v" });
    expect(openVideo).toHaveBeenCalledWith("https://x.test/a.mp4", "v");
  });

  it("hides system playlists and lists user playlists", async () => {
    const { ctx, getPlaylists } = makeContext();
    const router = new Router(ctx);
    const playlists = (await router.handle("playlists/list", {})) as Array<{ id: string }>;
    expect(getPlaylists).toHaveBeenCalled();
    expect(playlists.map((entry) => entry.id)).toEqual(["a"]);
  });

  it("returns no shared favourites for guests", async () => {
    const { ctx } = makeContext({
      auth: { currentUser: { isGuest: true, name: "guest", loggedIn: true } } as never,
    });
    const router = new Router(ctx);
    const result = (await router.handle("favorites/list", { page: 1 })) as {
      works: unknown[];
      total: number;
    };
    expect(result.works).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("translates to the effective UI language", async () => {
    const { ctx, dlsiteTranslate } = makeContext({
      getSettings: () => ({ ...DEFAULT_SETTINGS, language: "ja" }),
    });
    const router = new Router(ctx);
    const result = await router.handle("dlsite/translate", { texts: ["hello"] });
    expect(dlsiteTranslate).toHaveBeenCalledWith(["hello"], "ja");
    expect(result).toEqual(["T:hello"]);
  });

  it("accepts a valid download limit", async () => {
    const { ctx, updateSetting } = makeContext();
    const router = new Router(ctx);
    await router.handle("settings/updateMany", { settings: { downloadLimit: "20GB" } });
    expect(updateSetting).toHaveBeenCalledWith("downloadLimit", "20GB");
  });

  it("delegates cache operations", async () => {
    const { ctx } = makeContext();
    const router = new Router(ctx);
    await router.handle("cache/info", {});
    await router.handle("cache/clear", {});
    const cache = ctx.cache as unknown as {
      info: ReturnType<typeof vi.fn>;
      clear: ReturnType<typeof vi.fn>;
    };
    expect(cache.info).toHaveBeenCalled();
    expect(cache.clear).toHaveBeenCalled();
  });

  it("forwards the active subtitle line", async () => {
    const { ctx } = makeContext();
    const router = new Router(ctx);
    await router.handle("subtitle/active", { text: "line" });
    expect(ctx.onSubtitleActive).toHaveBeenCalledWith("line");
  });

  it("starts a download into the configured directory", async () => {
    const { ctx } = makeContext();
    (ctx.downloads as unknown as { downloadDir: string }).downloadDir = "/tmp";
    const router = new Router(ctx);
    await router.handle("download/start", { workId: 1 });
    expect(
      (ctx.downloads as unknown as { start: ReturnType<typeof vi.fn> }).start,
    ).toHaveBeenCalled();
  });

  it("returns similar works with the similar mode", async () => {
    const { ctx } = makeContext();
    const router = new Router(ctx);
    const result = (await router.handle("work/similar", { workId: 1 })) as { mode: string };
    expect(result.mode).toBe("similar");
  });

  it("resolves built-in backgrounds through the webview URI", async () => {
    const { ctx } = makeContext({ backgroundUri: (value) => `webview:${value}` });
    const router = new Router(ctx);
    const next = (await router.handle("settings/updateMany", {
      settings: { backgroundType: "image", backgroundImage: "builtin:cover.webp" },
    })) as AppSettings;
    expect(next.backgroundImageUrl).toBe("webview:builtin:cover.webp");
  });

  it("falls back to the media URL when no webview URI exists", async () => {
    const { ctx } = makeContext();
    const router = new Router(ctx);
    const next = (await router.handle("settings/updateMany", {
      settings: { backgroundType: "image", backgroundImage: "/tmp/cover.jpg" },
    })) as AppSettings;
    expect(next.backgroundImageUrl).toContain("/background");
  });
});
