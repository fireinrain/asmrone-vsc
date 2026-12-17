import * as vscode from "vscode";
import path from "node:path";
import type { AuthState, AppSettings, ProxyResolution } from "../shared/protocol";
import { DEFAULT_SETTINGS } from "../shared/protocol";
import { setLanguage } from "../shared/i18n";
import { AsmrApi } from "./api";
import { bestApiMirror } from "./apiMirrors";
import { probeApiMirrors } from "./apiMirrorProbe";
import { AuthService } from "./auth";
import { resolveBackgroundPath } from "./backgrounds";
import { DlsiteService } from "./dlsite";
import { DownloadManager } from "./downloadManager";
import { Library } from "./library";
import { log, logError, openSettings, readSettings, updateSetting } from "./logger";
import { MediaCache, systemCacheDir } from "./mediaCache";
import { MediaServer } from "./mediaServer";
import { PlayerManager } from "./player";
import { ProxyResolver } from "./proxyResolver";
import { RemoteBackground } from "./remoteBackground";
import { Router } from "./router";
import { parseSize } from "./size";
import { StatusBar } from "./statusBar";
import { Store } from "./store";
import { VideoPanel } from "./videoPanel";
import { WebviewProvider } from "./webviewProvider";

let controller: ExtensionController | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  controller = new ExtensionController(context);
  try {
    await controller.start();
  } catch (error) {
    logError("扩展启动失败", error);
    void vscode.window.showErrorMessage(
      `ASMR.ONE 启动失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function deactivate(): Promise<void> {
  await controller?.dispose();
  controller = undefined;
}

function maskProxy(proxy: string): string {
  if (!proxy) return "未配置（直连）";
  try {
    const url = new URL(proxy);
    if (url.username || url.password) {
      url.username = url.username ? "***" : "";
      url.password = url.password ? "***" : "";
    }
    return url.toString();
  } catch {
    return "已配置";
  }
}

class ExtensionController {
  private readonly store: Store;
  private readonly media: MediaServer;
  private readonly cache: MediaCache;
  private readonly player: PlayerManager;
  private readonly downloads: DownloadManager;
  private readonly dlsite: DlsiteService;
  private readonly videoPanel: VideoPanel;
  private readonly remoteBackground: RemoteBackground;
  private readonly statusBar: StatusBar;
  private readonly provider: WebviewProvider;
  private readonly router: Router;
  private readonly auth: AuthService;
  private readonly api: AsmrApi;
  private readonly library: Library;
  private readonly proxyResolver: ProxyResolver;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly version: string;
  private disposed = false;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.version = String(
      (context.extension?.packageJSON as { version?: string } | undefined)?.version || "0.1.0",
    );
    const getSettings = () => readSettings();
    const builtinBackgroundsDir = path.join(
      context.extensionUri.fsPath,
      "media",
      "backgrounds",
    );
    const SETTINGS_OVERRIDES_KEY = "asmrOne.settings.overrides";
    const settingOverrides =
      context.globalState.get<Partial<AppSettings>>(SETTINGS_OVERRIDES_KEY) || {};

    this.store = new Store(context);
    this.store.load();

    this.cache = new MediaCache(
      path.join(systemCacheDir(), "asmr-one", "media"),
      () => parseSize(readSettings().cacheLimit) ?? 2 * 1024 ** 3,
    );

    this.proxyResolver = new ProxyResolver(getSettings, (resolution) =>
      this.handleProxyChanged(resolution),
    );

    const authRef: { current?: AuthService } = {};
    this.api = new AsmrApi(
      getSettings,
      () => authRef.current?.currentToken,
      () => this.proxyResolver.effectiveProxy,
      () => this.proxyResolver.noteRequestFailure(),
    );
    this.media = new MediaServer(
      getSettings,
      () => authRef.current?.currentToken,
      () => this.proxyResolver.effectiveProxy,
      () => this.downloads?.downloadDir || getSettings().downloadDir,
      this.cache,
      () => {
        const settings = this.router?.settingsSnapshot() ?? getSettings();
        if (settings.backgroundType === "remote") return this.remoteBackground.current();
        return resolveBackgroundPath(settings.backgroundImage, builtinBackgroundsDir);
      },
      () => builtinBackgroundsDir,
    );
    this.auth = new AuthService(context, this.api, () => getSettings().apiBaseUrl);
    authRef.current = this.auth;
    this.library = new Library(this.api, this.media, getSettings);
    this.provider = new WebviewProvider(context.extensionUri);

    this.player = new PlayerManager(this.library, this.store, getSettings, () => {
      this.statusBar?.update(this.player.snapshot());
    });
    this.player.setSender((message) => this.provider.post(message));

    this.downloads = new DownloadManager(
      this.library,
      this.media,
      this.player,
      getSettings,
      () => this.proxyResolver.effectiveProxy,
      () => authRef.current?.currentToken,
      context.globalState,
      (message) => this.provider.post(message),
      async (key, value) => {
        await updateSetting(key, value);
      },
    );

    this.videoPanel = new VideoPanel(this.media);
    this.remoteBackground = new RemoteBackground(
      path.join(context.globalStorageUri.fsPath, "backgrounds"),
      () => this.router?.settingsSnapshot() ?? getSettings(),
      () => this.proxyResolver.effectiveProxy,
    );
    this.dlsite = new DlsiteService(
      context.globalState,
      // Use the effective settings so fallback values for unregistered
      // configurations (stored by the router) are honoured.
      () => this.router?.settingsSnapshot() ?? getSettings(),
      () => this.proxyResolver.effectiveProxy,
    );

    this.statusBar = new StatusBar(
      (workId) => this.router.isFavorite(workId),
      () => {
        void this.openPlayer();
      },
    );

    this.router = new Router({
      version: this.version,
      api: this.api,
      auth: this.auth,
      library: this.library,
      store: this.store,
      player: this.player,
      media: this.media,
      downloads: this.downloads,
      cache: this.cache,
      builtinBackgroundsDir,
      proxy: this.proxyResolver,
      getSettings,
      updateSetting: (key, value) => updateSetting(key, value),
      createApi: (settings: AppSettings, proxy?: string) =>
        new AsmrApi(
          () => settings,
          () => this.auth.currentToken,
          () => proxy ?? this.proxyResolver.effectiveProxy,
        ),
      onSettingsChanged: (settings) => this.handleSettingsChanged(settings),
      onFavoritesChanged: (ids) => this.handleFavoritesChanged(ids),
      onHistoryChanged: () => this.handleHistoryChanged(),
      onAuthChanged: (state) => this.handleAuthChanged(state),
      onSubtitleActive: (text) => this.statusBar.setSubtitleText(text),
      openVideo: (url, title) => this.videoPanel.open(url, title),
      dlsite: this.dlsite,
      settingOverrides,
      saveSettingOverrides: async (overrides) => {
        await context.globalState.update(SETTINGS_OVERRIDES_KEY, overrides);
      },
      toast: (message, kind) => this.provider.sendToast(message, kind),
    });
  }

  async start(): Promise<void> {
    const settings = this.router.settingsSnapshot();
    setLanguage(settings.language);
    log(`ASMR.ONE 扩展启动，版本 ${this.version}`);
    log(`API 地址：${settings.apiBaseUrl}`);
    log(`代理模式：${settings.proxyMode}；自定义代理：${maskProxy(settings.proxy)}`);
    this.provider.setHooks({
      onReady: () => {
        this.statusBar.update(this.player.snapshot());
      },
      onRpc: (method, params) => this.router.handle(method, params),
      onPlayerEvent: (event) => this.player.handleClientEvent(event),
    });

    this.disposables.push(
      vscode.window.registerWebviewViewProvider("asmrOne.sidebar", this.provider, {
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );

    await this.remoteBackground.init().catch((error) => {
      logError("外链背景缓存初始化失败", error);
    });
    try {
      await this.cache.init();
      await this.media.start();
    } catch (error) {
      logError("本地媒体代理启动失败", error);
      this.provider.sendToast("本地音频代理启动失败，播放功能可能不可用。", "error");
    }
    this.player.reloadQueueFromStore(this.media);

    this.statusBar.setControlsVisible(settings.showStatusBar);
    this.statusBar.setSubtitleEnabled(settings.subtitleStatusBar);
    this.statusBar.update(this.player.snapshot());

    this.registerCommands();
    this.registerConfigListener();
    this.notifyUnregisteredSettings();

    await this.refreshProxy(true);
    void this.initializeAuth();
    void this.refreshApiMirror();
    void this.ensureRemoteBackground();
  }

  private async refreshProxy(forceDetection: boolean): Promise<ProxyResolution> {
    return this.proxyResolver.refresh(forceDetection);
  }

  /** Fetches an external background when the mode is active but empty. */
  private async ensureRemoteBackground(
    settings = this.router.settingsSnapshot(),
  ): Promise<void> {
    if (settings.backgroundType !== "remote") return;
    if (this.remoteBackground.current() || !settings.backgroundRemoteUrl) return;
    try {
      await this.remoteBackground.refresh();
      this.handleSettingsChanged(this.router.settingsSnapshot());
    } catch (error) {
      logError("外链背景获取失败", error);
    }
  }

  /** Probes the built-in endpoints and keeps the fastest one for `auto`. */
  private async refreshApiMirror(): Promise<void> {
    if (readSettings().apiMirror !== "auto") return;
    const before = bestApiMirror().id;
    try {
      await probeApiMirrors(this.proxyResolver.effectiveProxy, 5000);
    } catch (error) {
      logError("API 节点探测失败", error);
      return;
    }
    if (bestApiMirror().id !== before) {
      this.library.invalidate();
      this.handleSettingsChanged(this.router.settingsSnapshot());
    }
  }

  private handleProxyChanged(resolution: ProxyResolution): void {
    const system = resolution.candidates.filter((candidate) => candidate.kind === "system");
    if (system.length > 0) {
      log(
        `检测到系统/环境代理：${system
          .map(
            (candidate) =>
              `${candidate.origin} → ${candidate.url}（${candidate.ok ? "可用" : "不可用"}）`,
          )
          .join("；")}`,
      );
    } else {
      log("未检测到系统/环境代理");
    }
    log(
      `实际使用代理：${
        resolution.effective
          ? `${maskProxy(resolution.effective)}（${resolution.source}）`
          : "直连"
      }`,
    );
    if (resolution.error) log(`代理探测失败：${resolution.error}`);
    this.provider.sendEvent("proxyChanged", resolution);
  }

  private async initializeAuth(): Promise<void> {
    try {
      await this.auth.initialize();
      this.handleAuthChanged(this.auth.authState);
    } catch (error) {
      logError("访客登录失败", error);
      const settings = readSettings();
      if (settings.proxy || settings.proxyMode !== "direct") {
        const resolution = this.proxyResolver.resolution();
        const detail = resolution.error ? `（${resolution.error}）` : "";
        this.provider.sendToast(
          settings.proxyMode === "auto"
            ? `系统代理与自定义代理均不可用，已尝试直连。请检查系统代理或 asmrOne.proxy${detail}。`
            : `无法连接 asmr.one。请检查网络代理设置${detail}。`,
          "error",
        );
      }
      this.handleAuthChanged(this.auth.authState);
    }
  }

  /** Tells the user once when this window runs an older extension manifest. */
  private notifyUnregisteredSettings(): void {
    const config = vscode.workspace.getConfiguration("asmrOne");
    const missing = Object.keys(DEFAULT_SETTINGS).filter(
      (key) => config.inspect(key) === undefined,
    );
    if (!missing.length) return;
    log(`未注册的配置项：${missing.join(", ")}`);
    this.provider.sendToast(
      "ASMR.ONE 扩展清单未更新：部分设置会保存在扩展存储中（重启后仍有效）。请完全重启 VS Code，或运行「ASMR.ONE: 重新加载窗口」。",
      "info",
    );
  }

  private registerConfigListener(): void {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (!event.affectsConfiguration("asmrOne")) return;
        const settings = this.router.settingsSnapshot();
        const proxyRelated =
          event.affectsConfiguration("asmrOne.apiBaseUrl") ||
          event.affectsConfiguration("asmrOne.proxy") ||
          event.affectsConfiguration("asmrOne.proxyMode");
        if (proxyRelated) {
          this.library.invalidate();
          void this.refreshProxy(true);
        }
        if (
          event.affectsConfiguration("asmrOne.apiMirror") ||
          event.affectsConfiguration("asmrOne.apiBaseUrl")
        ) {
          this.library.invalidate();
          void this.refreshApiMirror();
        }
        this.handleSettingsChanged(settings);
      }),
    );
  }

  private settingsNotifyTimer?: NodeJS.Timeout;

  private handleSettingsChanged(settings: AppSettings): void {
    setLanguage(settings.language);
    this.statusBar.setControlsVisible(settings.showStatusBar);
    this.statusBar.setSubtitleEnabled(settings.subtitleStatusBar);
    this.statusBar.update(this.player.snapshot());
    if (
      settings.backgroundType === "remote" &&
      !this.remoteBackground.current() &&
      settings.backgroundRemoteUrl
    ) {
      void this.ensureRemoteBackground(settings);
    }
    if (this.settingsNotifyTimer) clearTimeout(this.settingsNotifyTimer);
    this.settingsNotifyTimer = setTimeout(() => {
      this.settingsNotifyTimer = undefined;
      // Send the effective settings (which may include in-memory fallbacks for
      // configurations this VS Code instance has not registered).
      this.provider.sendEvent("settingsChanged", settings);
    }, 150);
  }

  private handleFavoritesChanged(ids: number[]): void {
    this.statusBar.update(this.player.snapshot());
    this.provider.sendEvent("favoritesChanged", { ids, count: ids.length });
  }

  private handleHistoryChanged(): void {
    this.provider.sendEvent("historyChanged", this.store.listHistory(this.media));
  }

  private handleAuthChanged(state: AuthState): void {
    this.provider.sendEvent("authChanged", state);
    void this.refreshFavorites();
  }

  private async refreshFavorites(): Promise<void> {
    const ids = await this.router.refreshFavorites();
    this.handleFavoritesChanged(ids);
  }

  private registerCommands(): void {
    const commands: Array<[string, (...args: unknown[]) => unknown]> = [
      ["asmrOne.openPlayer", () => this.openPlayer()],
      ["asmrOne.togglePlayer", () => this.provider.toggle()],
      [
        "asmrOne.search",
        () => {
          this.provider.reveal();
          this.provider.sendEvent("focusSearch");
        },
      ],
      [
        "asmrOne.login",
        () => {
          this.provider.reveal();
          this.provider.sendEvent("openLogin");
        },
      ],
      ["asmrOne.logout", () => this.logout()],
      ["asmrOne.togglePlay", () => this.player.toggle()],
      ["asmrOne.next", () => this.player.next()],
      ["asmrOne.previous", () => this.player.previous()],
      ["asmrOne.seekForward", () => this.player.seekBy(15)],
      ["asmrOne.seekBackward", () => this.player.seekBy(-15)],
      ["asmrOne.toggleRepeat", () => this.player.cycleRepeat()],
      ["asmrOne.toggleShuffle", () => this.player.setShuffle(!this.player.snapshot().shuffle)],
      ["asmrOne.toggleFavorite", () => this.openFavorite()],
      ["asmrOne.volume", () => this.pickVolume()],
      ["asmrOne.speed", () => this.pickSpeed()],
      [
        "asmrOne.refresh",
        () => {
          this.library.invalidate();
          this.provider.sendEvent("refresh");
          this.provider.sendToast("已刷新。", "success");
        },
      ],
      [
        "asmrOne.reload",
        () => {
          this.provider.reload();
        },
      ],
      ["asmrOne.setProxy", () => this.setProxy()],
      ["asmrOne.detectProxy", () => this.detectProxy()],
      ["asmrOne.openSettings", () => openSettings()],
      [
        "asmrOne.reloadWindow",
        () => vscode.commands.executeCommand("workbench.action.reloadWindow"),
      ],
      [
        "asmrOne.showHistory",
        () => {
          this.provider.reveal();
          this.provider.sendEvent("navigate", { tab: "history" });
        },
      ],
      [
        "asmrOne.showFavorites",
        () => {
          this.provider.reveal();
          this.provider.sendEvent("navigate", { tab: "favorites" });
        },
      ],
      [
        "asmrOne.showLists",
        () => {
          this.provider.reveal();
          this.provider.sendEvent("navigate", { tab: "playlists" });
        },
      ],
    ];
    for (const [command, handler] of commands) {
      this.disposables.push(
        vscode.commands.registerCommand(command, async (...args: unknown[]) => {
          try {
            return await handler(...args);
          } catch (error) {
            logError(`命令 ${command} 执行失败`, error);
            this.provider.sendToast(
              error instanceof Error ? error.message : String(error),
              "error",
            );
            return undefined;
          }
        }),
      );
    }
  }

  private async openPlayer(): Promise<void> {
    this.provider.reveal();
  }

  private async logout(): Promise<void> {
    const state = await this.auth.logout();
    this.handleAuthChanged(state);
    this.library.invalidate();
    this.provider.sendToast("已退出登录，当前使用访客账号。", "success");
  }

  private async openFavorite(): Promise<void> {
    const current = this.player.current();
    if (!current) {
      this.provider.sendToast("当前没有正在播放的作品。", "info");
      return;
    }
    this.provider.reveal();
    this.provider.sendEvent("openFavorite", { workId: current.workId });
  }

  private async pickVolume(): Promise<void> {
    const current = this.player.snapshot().volume;
    const options = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((value) => ({
      label: value === 0 ? "$(mute) 静音" : `${value}%`,
      description: value === current ? "当前" : undefined,
      value,
    }));
    const picked = await vscode.window.showQuickPick(options, {
      title: "ASMR.ONE 音量",
      placeHolder: `当前音量 ${current}%`,
    });
    if (picked) this.player.setVolume(picked.value);
  }

  private async pickSpeed(): Promise<void> {
    const current = this.player.snapshot().speed;
    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    const options = speeds.map((value) => ({
      label: `${value.toFixed(2)}x`,
      description: Math.abs(value - current) < 0.001 ? "当前" : undefined,
      value,
    }));
    const picked = await vscode.window.showQuickPick(options, {
      title: "ASMR.ONE 播放速度",
      placeHolder: `当前速度 ${current.toFixed(2)}x`,
    });
    if (picked) this.player.setSpeed(picked.value);
  }

  private async setProxy(): Promise<void> {
    const settings = readSettings();
    const value = await vscode.window.showInputBox({
      title: "ASMR.ONE 自定义网络代理",
      prompt:
        "支持 http://、https://、socks5://。留空表示不使用自定义代理。" +
        "当前模式为自动时会优先使用可用的系统代理。",
      value: settings.proxy,
      placeHolder: "socks5://127.0.0.1:7890",
      ignoreFocusOut: true,
    });
    if (value === undefined) return;
    const updated = await updateSetting("proxy", value.trim());
    this.handleSettingsChanged(this.router.settingsSnapshot());
    this.library.invalidate();
    const resolution = await this.refreshProxy(true);
    const test = (await this.router.handle("settings/test", {
      proxy: updated.proxy,
      apiBaseUrl: updated.apiBaseUrl,
      proxyMode: updated.proxyMode,
    })) as { ok: boolean; message: string };
    if (test.ok) {
      this.provider.sendToast(test.message, "success");
      if (!this.auth.currentToken) {
        try {
          await this.auth.ensureGuest();
          this.handleAuthChanged(this.auth.authState);
        } catch (error) {
          logError("代理更新后访客登录失败", error);
        }
      }
    } else {
      const hint = resolution.error ? ` ${resolution.error}` : "";
      this.provider.sendToast(`${test.message}${hint}`, "error");
    }
  }

  private async detectProxy(): Promise<void> {
    const resolution = await this.refreshProxy(true);
    const lines = resolution.candidates.map((candidate) => {
      const target = candidate.url || "直连";
      const status = candidate.ok
        ? `可用，${candidate.latency} ms`
        : `不可用${candidate.error ? `：${candidate.error}` : ""}`;
      return `${candidate.origin} → ${target}：${status}`;
    });
    const summary = resolution.effective
      ? `${resolution.effective}（${resolution.source === "system" ? "系统代理" : "自定义代理"}）`
      : "直连";
    log(`代理探测结果（模式 ${resolution.mode}）：\n${lines.join("\n")}`);
    void vscode.window.showInformationMessage(
      `ASMR.ONE 代理：${summary}（详情见输出面板 ASMR.ONE）`,
    );
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    try {
      await this.store.flush();
    } catch (error) {
      logError("保存数据失败", error);
    }
    this.media.stop();
    if (this.settingsNotifyTimer) clearTimeout(this.settingsNotifyTimer);
    this.statusBar.dispose();
    this.provider.dispose();
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
    log("ASMR.ONE 扩展已停用");
  }
}
