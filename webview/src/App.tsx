import {
  Globe2,
  Loader2,
  LogIn,
  Maximize,
  RefreshCw,
  Settings as SettingsIcon,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppSettings,
  ApiMirrorProbe,
  AuthState,
  Bootstrap,
  CatalogResult,
  DlsiteReviewPage,
  DownloadTask,
  HistoryEntry,
  ListeningStats,
  LocalWork,
  PlaylistSummary,
  PlayerState,
  ProxyResolution,
  ProxyTestResult,
  QueueState,
  ReviewProgress,
  ReviewState,
  SearchParams,
  SortOrder,
  WorkListResult,
  WorkSummary,
} from "../../shared/protocol";
import {
  DEFAULT_SETTINGS,
  REVIEW_PROGRESS_LABELS,
  REVIEW_PROGRESS_VALUES,
  THEME_ACCENTS,
} from "../../shared/protocol";
import { setLanguage } from "../../shared/i18n";
import { AudioEngine } from "./audio";
import { AddToPlaylistDialog } from "./components/AddToPlaylistDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DlsiteReviewsDialog } from "./components/DlsiteReviewsDialog";
import { DownloadView } from "./components/DownloadView";
import { FavoriteDialog, type FavoritePayload } from "./components/FavoriteDialog";
import { LoginDialog } from "./components/LoginDialog";
import { LocalView } from "./components/LocalView";
import { PlayerBar } from "./components/PlayerBar";
import { PlaylistEditorDialog } from "./components/PlaylistEditorDialog";
import { PlaylistsView } from "./components/PlaylistsView";
import { QueuePanel } from "./components/QueuePanel";
import { RandomView } from "./components/RandomView";
import { SearchPanel } from "./components/SearchPanel";
import { SettingsDialog } from "./components/SettingsDialog";
import { StatsView } from "./components/StatsView";
import { SubtitlePanel } from "./components/SubtitlePanel";
import { Toasts } from "./components/Toasts";
import { WorkDetailView } from "./components/WorkDetailView";
import { WorkList } from "./components/WorkList";
import { findActiveCue, findPendingCue, parseSubtitles, type SubtitleCue } from "./subtitles";
import { decodeText } from "./textEncoding";
import { applyBackground } from "./background";
import { installDomI18n } from "./i18nDom";
import {
  TAB_LABELS,
  formatBytes,
  formatCount,
  reviewFromWork,
  type DetailPayload,
  type FavoriteTarget,
  type Tab,
  type ToastEntry,
} from "./types";
import { getErrorMessage, notifyReady, onServerMessage, rpc } from "./vscode";

const EMPTY_SEARCH: SearchParams = {
  keyword: "",
  tags: [],
  circle: "",
  va: "",
  age: "",
  order: "release",
  asc: false,
  subtitle: false,
};

const TAB_IDS = new Set<string>(TAB_LABELS.map((entry) => entry.id));

function isTab(value: unknown): value is Tab {
  return typeof value === "string" && TAB_IDS.has(value);
}

function tabLabel(tab: Tab): string {
  return TAB_LABELS.find((entry) => entry.id === tab)?.label || tab;
}

export function App() {
  const [booted, setBooted] = useState(false);
  const [bootstrapError, setBootstrapError] = useState("");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [proxyResolution, setProxyResolution] = useState<ProxyResolution | null>(null);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<Set<number>>(new Set());
  const [favoriteCount, setFavoriteCount] = useState(0);
  const [favoriteFilter, setFavoriteFilter] = useState<ReviewProgress | "">("");
  const [favoriteTarget, setFavoriteTarget] = useState<FavoriteTarget | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistSummary | null>(null);
  const [playlistWorks, setPlaylistWorks] = useState<WorkSummary[]>([]);
  const [playlistTotal, setPlaylistTotal] = useState(0);
  const [playlistPage, setPlaylistPage] = useState(1);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState("");
  const [playlistTarget, setPlaylistTarget] = useState<WorkSummary | null>(null);
  const [playlistEditor, setPlaylistEditor] = useState<
    { mode: "create" } | { mode: "edit"; playlist: PlaylistSummary } | null
  >(null);
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState<PlaylistSummary | null>(
    null,
  );
  const [reviewTarget, setReviewTarget] = useState<WorkSummary | null>(null);
  const [downloads, setDownloads] = useState<DownloadTask[]>([]);
  const [localWorks, setLocalWorks] = useState<LocalWork[]>([]);
  const [localLoading, setLocalLoading] = useState(false);
  const [confirmDeleteLocal, setConfirmDeleteLocal] = useState<LocalWork | null>(null);
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [confirmResetStats, setConfirmResetStats] = useState(false);
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [subtitleLoading, setSubtitleLoading] = useState(false);
  const [subtitleError, setSubtitleError] = useState("");
  const [subtitlesOpen, setSubtitlesOpen] = useState(true);
  const [player, setPlayer] = useState<PlayerState | null>(null);
  const [queue, setQueue] = useState<QueueState>({ items: [], index: -1 });
  const [tab, setTab] = useState<Tab>("recommend");
  const [works, setWorks] = useState<WorkSummary[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [searchNonce, setSearchNonce] = useState(0);
  const [draftSearch, setDraftSearch] = useState<SearchParams>({ ...EMPTY_SEARCH });
  const [search, setSearch] = useState<SearchParams>({ ...EMPTY_SEARCH });
  const [sortOrder, setSortOrder] = useState<SortOrder>("release");
  const [catalog, setCatalog] = useState<CatalogResult | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [livePosition, setLivePosition] = useState(0);
  const [liveDuration, setLiveDuration] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const engineRef = useRef<AudioEngine | null>(null);
  const videoStageRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const tagsTriedRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const detailHistoryRef = useRef<Array<{ detail: DetailPayload; scrollTop: number }>>([]);
  const similarCacheRef = useRef(new Map<number, WorkSummary[]>());
  const toastIdRef = useRef(1);
  const appearanceTimerRef = useRef<number>();
  const pendingAppearanceRef = useRef<Partial<AppSettings>>({});
  const loadMoreRef = useRef<() => void>(() => {});
  const openFavoriteRef = useRef<(workId: number) => void>(() => {});
  const subtitleRequestRef = useRef(0);

  const pushToast = useCallback(
    (message: string, kind: ToastEntry["kind"] = "info") => {
      const id = toastIdRef.current++;
      setToasts((previous) => [...previous.slice(-4), { id, message, kind }]);
      window.setTimeout(() => {
        setToasts((previous) => previous.filter((entry) => entry.id !== id));
      }, 4200);
    },
    [],
  );

  const applyFavorites = useCallback((ids: number[]) => {
    setFavoriteIds(new Set(ids));
    setFavoriteCount(ids.length);
  }, []);

  const promptLogin = useCallback(
    (message = "请先登录 asmr.one 账号后再使用收藏 / 列表功能。") => {
      pushToast(message, "info");
      setLoginOpen(true);
    },
    [pushToast],
  );

  const loadSubtitles = useCallback(async (url?: string, force = false) => {
    const request = ++subtitleRequestRef.current;
    setSubtitleCues([]);
    setSubtitleError("");
    if (!url) {
      setSubtitleLoading(false);
      return;
    }
    setSubtitleLoading(true);
    try {
      // A forced reload bypasses HTTP caches with a one-off query marker.
      const target = force
        ? `${url}${url.includes("?") ? "&" : "?"}_refresh=${Date.now()}`
        : url;
      const response = await fetch(target, { cache: force ? "no-store" : "default" });
      if (!response.ok) throw new Error(`字幕载入失败（HTTP ${response.status}）`);
      const text = decodeText(await response.arrayBuffer());
      if (request !== subtitleRequestRef.current) return;
      setSubtitleCues(parseSubtitles(text));
    } catch (error) {
      if (request !== subtitleRequestRef.current) return;
      setSubtitleError(getErrorMessage(error));
    } finally {
      if (request === subtitleRequestRef.current) setSubtitleLoading(false);
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    setBootstrapError("");
    try {
      const data = await rpc<Bootstrap>("bootstrap");
      setSettings(data.settings);
      setProxyResolution(data.proxy || null);
      setAuth(data.auth);
      setFavoriteIds(new Set(data.favoriteIds || []));
      setFavoriteCount(data.favoriteCount ?? (data.favoriteIds?.length || 0));
      setHistory(data.history || []);
      setPlaylists(data.playlists || []);
      setPlayer(data.player);
      setQueue(data.queue);
      setLivePosition(data.player.position || 0);
      setLiveDuration(data.player.duration || 0);
      setBooted(true);
    } catch (error) {
      setBootstrapError(getErrorMessage(error));
    }
  }, []);

  const openFavoriteById = useCallback(
    async (workId: number) => {
      if (auth?.user.isGuest) {
        promptLogin();
        return;
      }
      const known =
        (detail?.work.id === workId ? detail.work : undefined) ||
        works.find((work) => work.id === workId) ||
        playlistWorks.find((work) => work.id === workId);
      if (known) {
        setFavoriteTarget({
          workId,
          title: known.title,
          coverUrl: known.coverUrl,
          review: reviewFromWork(known),
        });
        return;
      }
      try {
        const result = await rpc<DetailPayload>("work/detail", { workId });
        setFavoriteTarget({
          workId,
          title: result.work.title,
          coverUrl: result.work.coverUrl,
          review: result.review,
        });
      } catch (error) {
        pushToast(getErrorMessage(error), "error");
      }
    },
    [auth?.user.isGuest, detail, works, playlistWorks, pushToast, promptLogin],
  );

  openFavoriteRef.current = (workId) => {
    void openFavoriteById(workId);
  };

  const handleMessage = useCallback(
    (message: Parameters<Parameters<typeof onServerMessage>[0]>[0]) => {
      switch (message.type) {
        case "playerLoad": {
          setLivePosition(message.position || 0);
          setLiveDuration(message.item.duration || 0);
          engineRef.current?.load(message);
          break;
        }
        case "playerControl": {
          engineRef.current?.handleControl(message.action, message.position);
          break;
        }
        case "playerState": {
          setPlayer(message.state);
          if (!message.state.current) {
            setLivePosition(0);
            setLiveDuration(0);
          }
          break;
        }
        case "queueState": {
          setQueue(message.state);
          break;
        }
        case "toast": {
          pushToast(message.message, message.kind);
          break;
        }
        case "event": {
          const { method, params } = message;
          if (method === "settingsChanged" && params) {
            setSettings(params as AppSettings);
            setReloadKey((value) => value + 1);
          } else if (method === "favoritesChanged") {
            const payload = params as { ids?: number[] } | undefined;
            applyFavorites(Array.isArray(payload?.ids) ? payload.ids : []);
          } else if (method === "downloadsChanged") {
            setDownloads(Array.isArray(params) ? (params as DownloadTask[]) : []);
          } else if (method === "localChanged") {
            setLocalWorks(Array.isArray(params) ? (params as LocalWork[]) : []);
          } else if (method === "historyChanged") {
            setHistory((params as HistoryEntry[]) || []);
          } else if (method === "authChanged" && params) {
            setAuth(params as AuthState);
            setReloadKey((value) => value + 1);
          } else if (method === "focusSearch") {
            setTab("search");
            setDetail(null);
            detailHistoryRef.current = [];
            window.setTimeout(() => searchInputRef.current?.focus(), 60);
          } else if (method === "openLogin") {
            setLoginOpen(true);
          } else if (method === "openFavorite") {
            const workId = (params as { workId?: unknown } | undefined)?.workId;
            if (typeof workId === "number") openFavoriteRef.current(workId);
          } else if (method === "navigate") {
            const requested = (params as { tab?: unknown } | undefined)?.tab;
            if (isTab(requested)) {
              setTab(requested);
              setDetail(null);
              detailHistoryRef.current = [];
              setSelectedPlaylist(null);
              setQueueOpen(false);
            }
          } else if (method === "proxyChanged" && params) {
            setProxyResolution(params as ProxyResolution);
          } else if (method === "refresh") {
            setReloadKey((value) => value + 1);
          }
          break;
        }
      }
    },
    [applyFavorites, pushToast],
  );

  useEffect(() => {
    const engine = new AudioEngine();
    engineRef.current = engine;
    engine.setVideoContainer(videoStageRef.current);
    engine.onTime = (position, duration) => {
      setLivePosition(position);
      if (Number.isFinite(duration) && duration > 0) setLiveDuration(duration);
    };
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onServerMessage(handleMessage);
    notifyReady();
    void loadBootstrap();
    return unsubscribe;
  }, [handleMessage, loadBootstrap]);

  useEffect(() => {
    if (!player) return;
    engineRef.current?.setVolume(player.volume);
    engineRef.current?.setSpeed(player.speed);
  }, [player?.volume, player?.speed, player]);

  useEffect(() => {
    setSubtitlesOpen(settings.subtitles);
  }, [settings.subtitles]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    applyBackground(settings);
  }, [
    settings.backgroundType,
    settings.backgroundColor,
    settings.backgroundImageUrl,
    settings.backgroundOpacity,
    settings.backgroundFit,
    settings.backgroundPositionX,
    settings.backgroundPositionY,
    settings.backgroundZoom,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--subtitle-color", settings.subtitleColor);
    if (settings.subtitleHighlightColor) {
      root.style.setProperty("--subtitle-highlight-color", settings.subtitleHighlightColor);
    } else {
      root.style.removeProperty("--subtitle-highlight-color");
    }
    root.style.setProperty("--subtitle-font-size", `${settings.subtitleFontSize}px`);
    root.style.setProperty(
      "--subtitle-text-opacity",
      String(Math.min(100, Math.max(0, settings.subtitleTextOpacity)) / 100),
    );
    root.style.setProperty(
      "--subtitle-bg-opacity",
      String(
        Math.min(
          100,
          Math.max(
            0,
            settings.subtitleBackgroundSync
              ? settings.backgroundOpacity
              : settings.subtitleBackgroundOpacity,
          ),
        ) / 100,
      ),
    );
  }, [
    settings.subtitleColor,
    settings.subtitleHighlightColor,
    settings.subtitleFontSize,
    settings.subtitleTextOpacity,
    settings.subtitleBackgroundOpacity,
    settings.subtitleBackgroundSync,
    settings.backgroundOpacity,
  ]);

  useEffect(() => {
    setLanguage(settings.language);
    return installDomI18n(document.body, settings.language);
  }, [settings.language]);

  useEffect(() => {
    if (!sleepEndsAt) return;
    const tick = () => {
      const remaining = Math.max(0, Math.round((sleepEndsAt - Date.now()) / 1000));
      if (remaining <= 0) {
        setSleepEndsAt(null);
        setSleepRemaining(null);
        rpc<PlayerState>("player/pause")
          .then((state) => setPlayer(state))
          .catch(() => {});
        pushToast("定时停止：已暂停播放。", "info");
        return;
      }
      setSleepRemaining(remaining);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepEndsAt, pushToast]);

  const currentTrackKey = player?.current?.key || "";
  const currentSubtitleUrl = player?.current?.subtitle?.url || "";

  useEffect(() => {
    if (!currentTrackKey) {
      subtitleRequestRef.current += 1;
      setSubtitleCues([]);
      setSubtitleError("");
      setSubtitleLoading(false);
      return;
    }
    // Depend on the URL string: playerState messages recreate the subtitle
    // object on every play/pause, which used to reload the panel each time.
    void loadSubtitles(currentSubtitleUrl || undefined);
  }, [currentTrackKey, currentSubtitleUrl, loadSubtitles]);

  const activeCueIndex = useMemo(
    () => findActiveCue(subtitleCues, livePosition),
    [subtitleCues, livePosition],
  );
  const activeCue = activeCueIndex >= 0 ? subtitleCues[activeCueIndex]?.text : undefined;

  const pendingCueIndex = useMemo(
    () => findPendingCue(subtitleCues, livePosition),
    [subtitleCues, livePosition],
  );

  // Overall progress across the whole selected folder, not just this track.
  const overallProgress = useMemo(() => {
    const items = queue.items;
    if (!items.length || queue.index < 0) return 0;
    const durationAt = (index: number) =>
      Math.max(
        0,
        items[index]?.duration ||
          (index === queue.index ? liveDuration || player?.duration || 0 : 0),
      );
    let total = 0;
    for (let index = 0; index < items.length; index += 1) total += durationAt(index);
    if (total <= 0) return 0;
    let elapsed = 0;
    for (let index = 0; index < queue.index; index += 1) elapsed += durationAt(index);
    elapsed += Math.min(livePosition, durationAt(queue.index) || livePosition);
    return Math.min(100, Math.max(0, (elapsed / total) * 100));
  }, [queue, livePosition, liveDuration, player?.duration]);

  // Mirror the active line into the editor status bar (extension-side item).
  useEffect(() => {
    const text = settings.subtitles ? activeCue || "" : "";
    void rpc("subtitle/active", { text }).catch(() => {});
  }, [activeCue, settings.subtitles]);

  useEffect(() => {
    if (tab !== "search" || tagsTriedRef.current) return;
    tagsTriedRef.current = true;
    setCatalogLoading(true);
    rpc<CatalogResult>("catalog/list")
      .then((result) => setCatalog(result))
      .catch((error) => pushToast(`分类加载失败：${getErrorMessage(error)}`, "error"))
      .finally(() => setCatalogLoading(false));
  }, [tab, pushToast]);

  const fetchList = useCallback(
    (targetTab: Tab, targetPage: number): Promise<WorkListResult> => {
      if (targetTab === "search") {
        return rpc<WorkListResult>("works/search", { search, page: targetPage });
      }
      if (targetTab === "favorites") {
        return rpc<WorkListResult>("favorites/list", {
          page: targetPage,
          filter: favoriteFilter || undefined,
        });
      }
      if (targetTab === "history") {
        return rpc<WorkListResult>("history/list", { page: targetPage });
      }
      return rpc<WorkListResult>("works/list", {
        mode: targetTab,
        page: targetPage,
        pageSize: settings.pageSize,
        order: sortOrder,
        asc: false,
        subtitle: false,
      });
    },
    [favoriteFilter, search, settings.pageSize, sortOrder],
  );

  useEffect(() => {
    if (!booted) return;
    if (tab === "playlists" || tab === "local" || tab === "downloads" || tab === "stats") return;
    let cancelled = false;
    setListLoading(true);
    setListError("");
    // 随心听 keeps the previous card visible while the next one loads.
    if (tab !== "random") setWorks([]);
    setPage(1);
    setTotal(0);
    fetchList(tab, 1)
      .then((result) => {
        if (cancelled) return;
        setWorks(result.works);
        setPage(result.page || 1);
        setTotal(result.total);
      })
      .catch((error) => {
        if (cancelled) return;
        setListError(getErrorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [booted, tab, reloadKey, searchNonce, fetchList]);

  const refreshPlaylists = useCallback(async () => {
    try {
      const result = await rpc<PlaylistSummary[]>("playlists/list");
      setPlaylists(Array.isArray(result) ? result : []);
    } catch (error) {
      pushToast(`列表加载失败：${getErrorMessage(error)}`, "error");
    }
  }, [pushToast]);

  useEffect(() => {
    if (!booted || tab !== "playlists" || selectedPlaylist) return;
    void refreshPlaylists();
  }, [booted, tab, selectedPlaylist, reloadKey, refreshPlaylists]);

  useEffect(() => {
    if (!booted) return;
    rpc<DownloadTask[]>("download/list")
      .then((list) => setDownloads(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [booted]);

  const refreshLocal = useCallback(async () => {
    setLocalLoading(true);
    try {
      const list = await rpc<LocalWork[]>("local/list");
      setLocalWorks(Array.isArray(list) ? list : []);
    } catch (error) {
      pushToast(`本地作品加载失败：${getErrorMessage(error)}`, "error");
    } finally {
      setLocalLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (!booted || tab !== "local") return;
    void refreshLocal();
  }, [booted, tab, reloadKey, refreshLocal]);

  const refreshStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const result = await rpc<ListeningStats>("stats/get");
      setStats(result);
    } catch (error) {
      pushToast(`统计加载失败：${getErrorMessage(error)}`, "error");
    } finally {
      setStatsLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (!booted || tab !== "stats") return;
    void refreshStats();
  }, [booted, tab, reloadKey, refreshStats]);

  const resetStats = async () => {
    try {
      const result = await rpc<ListeningStats>("stats/reset");
      setStats(result);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    } finally {
      setConfirmResetStats(false);
    }
  };

  const startDownload = async (workId: number) => {
    try {
      await rpc<DownloadTask>("download/start", { workId });
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const cancelDownload = (id: string) => {
    rpc<DownloadTask[]>("download/cancel", { id })
      .then((list) => setDownloads(Array.isArray(list) ? list : []))
      .catch((error) => pushToast(getErrorMessage(error), "error"));
  };

  const pauseDownload = (id: string) => {
    rpc<DownloadTask[]>("download/pause", { id })
      .then((list) => setDownloads(Array.isArray(list) ? list : []))
      .catch((error) => pushToast(getErrorMessage(error), "error"));
  };

  const resumeDownload = (id: string) => {
    rpc<DownloadTask[]>("download/resume", { id })
      .then((list) => setDownloads(Array.isArray(list) ? list : []))
      .catch((error) => pushToast(getErrorMessage(error), "error"));
  };

  const clearDownloads = () => {
    rpc<DownloadTask[]>("download/clear")
      .then((list) => setDownloads(Array.isArray(list) ? list : []))
      .catch((error) => pushToast(getErrorMessage(error), "error"));
  };

  const playLocal = (work: LocalWork) => {
    rpc<PlayerState>("local/play", { workId: work.workId })
      .then((state) => setPlayer(state))
      .catch((error) => pushToast(getErrorMessage(error), "error"));
  };

  const revealLocal = (workId: number) => {
    void rpc("local/reveal", { workId }).catch((error) =>
      pushToast(getErrorMessage(error), "error"),
    );
  };

  const deleteLocal = async () => {
    if (!confirmDeleteLocal) return;
    try {
      const list = await rpc<LocalWork[]>("local/remove", {
        workId: confirmDeleteLocal.workId,
      });
      setLocalWorks(Array.isArray(list) ? list : []);
      setConfirmDeleteLocal(null);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const pickDownloadDir = () => rpc<string>("download/pickDir");

  const clearCache = async () => {
    try {
      await rpc("cache/clear");
      pushToast("媒体缓存已清空。", "success");
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
      throw error;
    }
  };

  const loadPlaylistWorks = useCallback(
    async (playlistId: string, targetPage: number) => {
      setPlaylistLoading(true);
      if (targetPage === 1) {
        setPlaylistWorks([]);
        setPlaylistError("");
      }
      try {
        const result = await rpc<WorkListResult>("playlists/works", {
          id: playlistId,
          page: targetPage,
          pageSize: settings.pageSize,
        });
        setPlaylistWorks((previous) =>
          targetPage === 1 ? result.works : [...previous, ...result.works],
        );
        setPlaylistPage(result.page || targetPage);
        setPlaylistTotal(result.total);
      } catch (error) {
        setPlaylistError(getErrorMessage(error));
      } finally {
        setPlaylistLoading(false);
      }
    },
    [settings.pageSize],
  );

  const openPlaylistWorks = (playlist: PlaylistSummary) => {
    setSelectedPlaylist(playlist);
    setPlaylistPage(1);
    setPlaylistTotal(0);
    void loadPlaylistWorks(playlist.id, 1);
  };

  const dlsiteCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const work of works) {
      if (work.sourceId) counts[work.sourceId] = work.reviewCount;
    }
    if (detail?.work.sourceId) {
      counts[detail.work.sourceId] = detail.work.reviewCount;
    }
    return counts;
  }, [works, detail]);

  const loadDlsiteReviews = useCallback(
    async (page: number) => {
      if (!reviewTarget) throw new Error("没有选中的作品。");
      return rpc<DlsiteReviewPage>("dlsite/reviews", {
        sourceId: reviewTarget.sourceId,
        page,
        pageSize: 10,
        total: reviewTarget.reviewCount,
      });
    },
    [reviewTarget],
  );

  const translateDlsiteTexts = useCallback(
    async (texts: string[]) => rpc<string[]>("dlsite/translate", { texts }),
    [],
  );

  const loadMore = useCallback(async () => {
    if (tab === "random" || tab === "local" || tab === "downloads" || tab === "stats") return;
    if (tab === "playlists") {
      if (!selectedPlaylist || playlistLoading) return;
      if (playlistWorks.length >= playlistTotal) return;
      void loadPlaylistWorks(selectedPlaylist.id, playlistPage + 1);
      return;
    }
    if (loadingMoreRef.current || listLoading) return;
    if (works.length >= total) return;
    loadingMoreRef.current = true;
    const targetTab = tab;
    try {
      const next = page + 1;
      const result = await fetchList(targetTab, next);
      if (tab !== targetTab) return;
      setWorks((previous) => [...previous, ...result.works]);
      setPage(next);
      setTotal(result.total);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    } finally {
      loadingMoreRef.current = false;
    }
  }, [
    fetchList,
    listLoading,
    page,
    tab,
    total,
    works.length,
    pushToast,
    selectedPlaylist,
    playlistLoading,
    playlistWorks.length,
    playlistTotal,
    playlistPage,
    loadPlaylistWorks,
  ]);

  const onLoadMoreWorks = useCallback(() => {
    void loadMore();
  }, [loadMore]);

  loadMoreRef.current = () => {
    void loadMore();
  };

  const handleScroll = () => {
    const element = mainRef.current;
    if (!element) return;
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 260) {
      loadMoreRef.current();
    }
  };

  const selectTab = (next: Tab) => {
    setTab(next);
    setDetail(null);
    detailHistoryRef.current = [];
    setSelectedPlaylist(null);
    setQueueOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  };

  const openDetail = useCallback(async (workId: number, force = false) => {
    if (detail && detail.work.id !== workId) {
      detailHistoryRef.current.push({
        detail,
        scrollTop: mainRef.current?.scrollTop || 0,
      });
    }
    setDetailLoading(true);
    try {
      const result = await rpc<DetailPayload>("work/detail", { workId, force });
      setDetail(result);
      setQueue(result.queue);
      setSelectedPlaylist(null);
      mainRef.current?.scrollTo({ top: 0 });
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    } finally {
      setDetailLoading(false);
    }
  }, [detail, pushToast]);

  const backDetail = () => {
    const previous = detailHistoryRef.current.pop();
    if (!previous) {
      setDetail(null);
      return;
    }
    setDetail(previous.detail);
    window.setTimeout(() => mainRef.current?.scrollTo({ top: previous.scrollTop }), 60);
  };

  const callPlayer = (method: string, params?: unknown) => {
    rpc<PlayerState>(method, params)
      .then((state) => setPlayer(state))
      .catch((error) => pushToast(getErrorMessage(error), "error"));
  };

  const seekTo = (position: number) => {
    setLivePosition(position);
    callPlayer("player/seek", { position });
  };

  const setSleepTimer = (milliseconds: number | null, label?: string) => {
    if (!milliseconds || milliseconds <= 0) {
      setSleepEndsAt(null);
      setSleepRemaining(null);
      return;
    }
    setSleepEndsAt(Date.now() + milliseconds);
    setSleepRemaining(Math.round(milliseconds / 1000));
    pushToast(
      label ? `已设置定时停止：${label}。` : "已设置定时停止。",
      "success",
    );
  };

  // Subtitle appearance is previewed immediately and persisted after a pause.
  const updateSubtitleAppearance = (patch: Partial<AppSettings>) => {
    pendingAppearanceRef.current = { ...pendingAppearanceRef.current, ...patch };
    setSettings((previous) => ({ ...previous, ...patch }));
    if (appearanceTimerRef.current) window.clearTimeout(appearanceTimerRef.current);
    appearanceTimerRef.current = window.setTimeout(() => {
      appearanceTimerRef.current = undefined;
      const pending = pendingAppearanceRef.current;
      pendingAppearanceRef.current = {};
      if (!Object.keys(pending).length) return;
      void rpc<AppSettings>("settings/updateMany", { settings: pending })
        .then((next) => setSettings(next))
        .catch((error) => pushToast(getErrorMessage(error), "error"));
    }, 400);
  };

  const playWork = useCallback(async (workId: number, folder?: string, startIndex = 0) => {
    try {
      const state = await rpc<PlayerState>("work/play", { workId, folder, startIndex });
      setPlayer(state);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  }, [pushToast]);

  const onOpenWork = useCallback(
    (work: WorkSummary) => {
      void openDetail(work.id);
    },
    [openDetail],
  );
  const onPlayWork = useCallback(
    (work: WorkSummary) => {
      void playWork(work.id);
    },
    [playWork],
  );
  const onOpenReviews = useCallback((work: WorkSummary) => setReviewTarget(work), []);
  const retryList = useCallback(() => setReloadKey((value) => value + 1), []);

  const enqueueWork = async (workId: number, folder?: string) => {
    try {
      const state = await rpc<QueueState>("work/enqueue", { workId, folder });
      setQueue(state);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const playGroup = async (workId: number, group: string, startIndex = 0) => {
    try {
      const state = await rpc<PlayerState>("work/playGroup", { workId, group, startIndex });
      setPlayer(state);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const enqueueGroup = async (workId: number, group: string) => {
    try {
      const state = await rpc<QueueState>("work/enqueueGroup", { workId, group });
      setQueue(state);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const openFavorite = useCallback((work: WorkSummary) => {
    if (auth?.user.isGuest) {
      promptLogin();
      return;
    }
    setFavoriteTarget({
      workId: work.id,
      title: work.title,
      coverUrl: work.coverUrl,
      review: reviewFromWork(work),
    });
  }, [auth?.user.isGuest, promptLogin]);

  const syncFavoriteFlag = (workId: number, hasReview: boolean) => {
    const next = new Set(favoriteIds);
    if (hasReview) next.add(workId);
    else next.delete(workId);
    setFavoriteIds(next);
    setFavoriteCount(next.size);
  };

  const submitFavorite = async (payload: FavoritePayload) => {
    if (!favoriteTarget) return;
    const workId = favoriteTarget.workId;
    const review = await rpc<ReviewState>("favorites/save", { workId, ...payload });
    syncFavoriteFlag(workId, review.hasReview);
    setDetail((previous) =>
      previous && previous.work.id === workId
        ? { ...previous, favorite: review.hasReview, review }
        : previous,
    );
    setFavoriteTarget(null);
    setReloadKey((value) => value + 1);
  };

  const removeFavorite = async () => {
    if (!favoriteTarget) return;
    const workId = favoriteTarget.workId;
    const review = await rpc<ReviewState>("favorites/remove", { workId });
    syncFavoriteFlag(workId, review.hasReview);
    setDetail((previous) =>
      previous && previous.work.id === workId
        ? { ...previous, favorite: false, review }
        : previous,
    );
    setFavoriteTarget(null);
    setReloadKey((value) => value + 1);
  };

  const openAddToPlaylist = useCallback((work: WorkSummary) => {
    if (auth?.user.isGuest) {
      promptLogin();
      return;
    }
    setPlaylistTarget(work);
  }, [auth?.user.isGuest, promptLogin]);

  const addWorkToPlaylist = async (playlistId: string) => {
    if (!playlistTarget) return;
    const next = await rpc<PlaylistSummary[]>("playlists/addWork", {
      id: playlistId,
      workId: playlistTarget.id,
    });
    setPlaylists(Array.isArray(next) ? next : []);
    setPlaylistTarget(null);
    if (selectedPlaylist?.id === playlistId) {
      void loadPlaylistWorks(playlistId, 1);
    }
  };

  const createPlaylistWithWork = async (name: string) => {
    if (!playlistTarget) return;
    const next = await rpc<PlaylistSummary[]>("playlists/create", {
      name,
      workId: playlistTarget.id,
    });
    setPlaylists(Array.isArray(next) ? next : []);
    setPlaylistTarget(null);
  };

  const submitPlaylistEditor = async (
    name: string,
    description: string,
    privacy: number,
  ) => {
    if (!playlistEditor) return;
    const editor = playlistEditor;
    const next = await rpc<PlaylistSummary[]>(
      editor.mode === "create" ? "playlists/create" : "playlists/edit",
      editor.mode === "create"
        ? { name, description, privacy }
        : { id: editor.playlist.id, name, description, privacy },
    );
    const list = Array.isArray(next) ? next : [];
    setPlaylists(list);
    if (editor.mode === "edit") {
      setSelectedPlaylist(
        (current) => list.find((entry) => entry.id === current?.id) || current,
      );
    }
    setPlaylistEditor(null);
  };

  const deletePlaylist = async () => {
    if (!confirmDeletePlaylist) return;
    const next = await rpc<PlaylistSummary[]>("playlists/delete", {
      id: confirmDeletePlaylist.id,
    });
    setPlaylists(Array.isArray(next) ? next : []);
    if (selectedPlaylist?.id === confirmDeletePlaylist.id) setSelectedPlaylist(null);
    setConfirmDeletePlaylist(null);
  };

  const removeWorkFromPlaylist = async (work: WorkSummary) => {
    if (!selectedPlaylist) return;
    try {
      const next = await rpc<PlaylistSummary[]>("playlists/removeWork", {
        id: selectedPlaylist.id,
        workId: work.id,
      });
      setPlaylists(Array.isArray(next) ? next : []);
      void loadPlaylistWorks(selectedPlaylist.id, 1);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const submitSearch = () => {
    setSearch({ ...draftSearch, tags: [...draftSearch.tags] });
    setSearchNonce((value) => value + 1);
    if (tab !== "search") setTab("search");
    setDetail(null);
    detailHistoryRef.current = [];
  };

  const resetSearch = () => {
    const empty = { ...EMPTY_SEARCH, tags: [] };
    setDraftSearch(empty);
    setSearch({ ...EMPTY_SEARCH, tags: [] });
    setSearchNonce((value) => value + 1);
    if (tab !== "search") setTab("search");
    setDetail(null);
    detailHistoryRef.current = [];
  };

  const login = async (name: string, password: string) => {
    const state = await rpc<AuthState>("auth/login", { name, password });
    setAuth(state);
    setReloadKey((value) => value + 1);
  };

  const register = async (name: string, password: string, recommenderUuid?: string) => {
    const state = await rpc<AuthState>("auth/register", { name, password, recommenderUuid });
    setAuth(state);
    setReloadKey((value) => value + 1);
  };

  const checkRegistration = async (): Promise<boolean> => {
    try {
      const result = await rpc<{ open: boolean }>("auth/regStatus");
      return Boolean(result?.open);
    } catch {
      return true;
    }
  };

  const logout = async () => {
    const state = await rpc<AuthState>("auth/logout");
    setAuth(state);
    setReloadKey((value) => value + 1);
  };

  const saveSettings = async (patch: Partial<AppSettings>) => {
    const next = await rpc<AppSettings>("settings/updateMany", { settings: patch });
    setSettings(next);
    pushToast("设置已保存。", "success");
  };

  const testSettings = (candidate: {
    proxy: string;
    apiBaseUrl: string;
    proxyMode: AppSettings["proxyMode"];
  }) => rpc<ProxyTestResult>("settings/test", candidate);

  const detectProxy = async () => {
    const resolution = await rpc<ProxyResolution>("proxy/detect");
    setProxyResolution(resolution);
    return resolution;
  };

  if (!booted) {
    return (
      <div className={`app boot-screen${settings.backgroundType !== "none" ? " has-custom-bg" : ""}`}>
        <div className="boot-logo">
          <Sparkles size={26} />
        </div>
        {bootstrapError ? (
          <>
            <p className="boot-error">{bootstrapError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadBootstrap()}>
              重试
            </button>
          </>
        ) : (
          <>
            <Loader2 size={20} className="spin" />
            <p>正在连接 asmr.one…</p>
          </>
        )}
        <Toasts toasts={toasts} onDismiss={(id) => setToasts((value) => value.filter((t) => t.id !== id))} />
      </div>
    );
  }

  const currentWorkId = player?.current?.workId;
  const isGuest = Boolean(auth?.user.isGuest);
  const activeDownloads = downloads.filter(
    (task) =>
      task.status === "downloading" ||
      task.status === "queued" ||
      task.status === "paused",
  ).length;
  const displayDuration = liveDuration || player?.duration || player?.current?.duration || 0;
  const subtitleAvailable = Boolean(player?.current?.subtitle);

  return (
    <div className={`app${settings.backgroundType !== "none" ? " has-custom-bg" : ""}`}>
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">♪</span>
          <span className="brand-text">ASMR.ONE</span>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className={`account-chip${auth?.user.isGuest ? " guest" : ""}`}
            onClick={() => setLoginOpen(true)}
            title={auth?.user.isGuest ? "访客账号，点击登录" : `已登录：${auth?.user.name}`}
          >
            {auth?.user.isGuest ? <UserRound size={13} /> : <LogIn size={13} />}
            <span>{auth?.user.isGuest ? "访客" : auth?.user.name || "账号"}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSettingsOpen(true)}
            title="设置"
          >
            <SettingsIcon size={16} />
          </button>
        </div>
      </header>

      <nav className="tab-bar">
        {TAB_LABELS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`tab${tab === entry.id && !detail ? " active" : ""}`}
            onClick={() => selectTab(entry.id)}
          >
            {entry.label}
            {entry.id === "favorites" && favoriteCount > 0 && (
              <span className="tab-count">{favoriteCount}</span>
            )}
            {entry.id === "history" && history.length > 0 && (
              <span className="tab-count">{history.length}</span>
            )}
            {entry.id === "playlists" && playlists.length > 0 && (
              <span className="tab-count">{playlists.length}</span>
            )}
            {entry.id === "downloads" && activeDownloads > 0 && (
              <span className="tab-count">{activeDownloads}</span>
            )}
          </button>
        ))}
      </nav>

      {settings.proxy ? null : (
        <button type="button" className="proxy-banner" onClick={() => setSettingsOpen(true)}>
          <Globe2 size={12} /> 未配置代理，若无法加载请点此设置
        </button>
      )}

      <main className="main-scroll" ref={mainRef} onScroll={handleScroll}>
        {detailLoading && (
          <div className="state-block">
            <Loader2 size={22} className="spin" />
            <p>正在加载作品…</p>
          </div>
        )}

        {!detailLoading && detail && (
          <WorkDetailView
            key={detail.work.id}
            detail={detail}
            review={detail.review}
            onBack={backDetail}
            onPlayGroup={(group, startIndex) => void playGroup(detail.work.id, group, startIndex)}
            onEnqueueGroup={(group) => void enqueueGroup(detail.work.id, group)}
            onFavorite={() => openFavorite(detail.work)}
            onAddToPlaylist={() => openAddToPlaylist(detail.work)}
            onDownload={() => void startDownload(detail.work.id)}
            onOpenExternal={() =>
              void rpc("shell/openExternal", { url: detail.work.sourceUrl }).catch((error) =>
                pushToast(getErrorMessage(error), "error"),
              )
            }
            onOpenResource={(url) =>
              void rpc("shell/openExternal", { url }).catch((error) =>
                pushToast(getErrorMessage(error), "error"),
              )
            }
            onOpenVideo={(resource) =>
              void rpc("video/open", {
                url: resource.remoteUrl,
                title: resource.title,
              }).catch((error) => pushToast(getErrorMessage(error), "error"))
            }
            onLoadSimilar={() =>
              rpc<WorkListResult>("work/similar", { workId: detail.work.id })
            }
            onOpenWork={(workId) => void openDetail(workId)}
            reviewCount={
              settings.dlsiteReviews ? dlsiteCounts[detail.work.sourceId] : undefined
            }
            onOpenReviews={() => setReviewTarget(detail.work)}
            initialSimilar={similarCacheRef.current.get(detail.work.id)}
            onSimilarLoaded={(works) => similarCacheRef.current.set(detail.work.id, works)}
            currentTrack={
              player?.current
                ? {
                    workId: player.current.workId,
                    title: player.current.trackTitle,
                    remoteUrl: player.current.remoteUrl,
                    key: player.current.key,
                  }
                : null
            }
          />
        )}

        {!detailLoading && !detail && tab === "playlists" && (
          isGuest ? (
            <div className="state-block">
              <UserRound size={28} />
              <p>登录 asmr.one 账号后即可查看和管理列表。</p>
              <button type="button" className="btn btn-primary" onClick={() => setLoginOpen(true)}>
                登录
              </button>
            </div>
          ) : (
            <PlaylistsView
              playlists={playlists}
              selected={selectedPlaylist}
              works={playlistWorks}
              total={playlistTotal}
              loading={playlistLoading}
              error={playlistError}
              favoriteIds={favoriteIds}
              currentWorkId={currentWorkId}
              onOpenPlaylist={openPlaylistWorks}
              onBack={() => setSelectedPlaylist(null)}
              onCreate={() => {
                if (auth?.user.isGuest) {
                  promptLogin();
                  return;
                }
                setPlaylistEditor({ mode: "create" });
              }}
              onEdit={(playlist) => setPlaylistEditor({ mode: "edit", playlist })}
              onDelete={(playlist) => setConfirmDeletePlaylist(playlist)}
              onPlay={(work) => void playWork(work.id)}
              onOpenWork={(workId) => void openDetail(workId)}
              onFavorite={openFavorite}
              onAddToPlaylist={openAddToPlaylist}
              onRemoveWork={(work) => void removeWorkFromPlaylist(work)}
              onLoadMore={() => void loadMore()}
              onRetry={() => selectedPlaylist && void loadPlaylistWorks(selectedPlaylist.id, 1)}
            />
          )
        )}

        {!detailLoading && !detail && tab !== "playlists" && (
          <>
            {tab === "search" && (
              <SearchPanel
                draft={draftSearch}
                catalog={catalog}
                catalogLoading={catalogLoading}
                inputRef={searchInputRef}
                onChange={setDraftSearch}
                onSubmit={submitSearch}
                onReset={resetSearch}
              />
            )}

            {tab === "downloads" ? (
              <DownloadView
                tasks={downloads}
                onCancel={cancelDownload}
                onPause={pauseDownload}
                onResume={resumeDownload}
                onClear={clearDownloads}
                onReveal={(task) => revealLocal(task.workId)}
              />
            ) : tab === "local" ? (
              <LocalView
                works={localWorks}
                loading={localLoading}
                onPlay={playLocal}
                onReveal={(work) => revealLocal(work.workId)}
                onDelete={(work) => setConfirmDeleteLocal(work)}
              />
            ) : tab === "stats" ? (
              <StatsView
                stats={stats}
                loading={statsLoading}
                onReset={() => setConfirmResetStats(true)}
              />
            ) : tab === "random" ? (
              <RandomView
                work={works[0] ?? null}
                loading={listLoading}
                error={listError}
                favorite={works[0] ? favoriteIds.has(works[0].id) : false}
                playing={currentWorkId === works[0]?.id}
                onRefresh={() => setReloadKey((value) => value + 1)}
                onPlay={(work) => void playWork(work.id)}
                onOpen={(work) => void openDetail(work.id)}
                onFavorite={openFavorite}
                onAddToPlaylist={openAddToPlaylist}
              />
            ) : (
              <>
            <div className="list-header">
              <div className="list-title">
                {tab === "search" ? "搜索结果" : tabLabel(tab)}
                <span className="list-total">{formatCount(total)}</span>
              </div>
              <div className="list-actions">
                {tab === "latest" && (
                  <select
                    className="select-input select-compact"
                    value={sortOrder}
                    onChange={(event) => setSortOrder(event.target.value as SortOrder)}
                    title="排序方式"
                  >
                    <option value="release">发售时间</option>
                    <option value="create_date">收录时间</option>
                    <option value="rating">评分</option>
                    <option value="dl_count">销量</option>
                    <option value="price">价格</option>
                    <option value="random">随机</option>
                  </select>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setReloadKey((value) => value + 1)}
                  title="刷新"
                >
                  <RefreshCw size={14} />
                </button>
                {tab === "history" && history.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      rpc("history/clear")
                        .then(() => {
                          setHistory([]);
                          setReloadKey((value) => value + 1);
                        })
                        .catch((error) => pushToast(getErrorMessage(error), "error"))
                    }
                  >
                    清空
                  </button>
                )}
              </div>
            </div>

            {tab === "favorites" && !isGuest && (
              <div className="favorite-filters">
                <button
                  type="button"
                  className={`chip chip-toggle${favoriteFilter === "" ? " active" : ""}`}
                  onClick={() => setFavoriteFilter("")}
                >
                  全部
                </button>
                {REVIEW_PROGRESS_VALUES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`chip chip-toggle${favoriteFilter === value ? " active" : ""}`}
                    onClick={() => setFavoriteFilter(value)}
                  >
                    {REVIEW_PROGRESS_LABELS[value]}
                  </button>
                ))}
              </div>
            )}

            {tab === "favorites" && isGuest ? (
              <div className="state-block">
                <UserRound size={28} />
                <p>登录 asmr.one 账号后即可查看和使用收藏。</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setLoginOpen(true)}
                >
                  登录
                </button>
              </div>
            ) : (
              <WorkList
                works={works}
                loading={listLoading}
                error={listError}
                total={total}
                favoriteIds={favoriteIds}
                currentWorkId={currentWorkId}
                onOpen={onOpenWork}
                onPlay={onPlayWork}
                onFavorite={openFavorite}
                onAddToPlaylist={openAddToPlaylist}
                onLoadMore={onLoadMoreWorks}
                onRetry={retryList}
                reviewCounts={dlsiteCounts}
                onOpenReviews={onOpenReviews}
              />
            )}
              </>
            )}
          </>
        )}
      </main>

      <div className="video-stage">
        <div className="video-surface" ref={videoStageRef} />
        <button
          type="button"
          className="video-fullscreen icon-btn"
          title="全屏"
          onClick={() => engineRef.current?.requestFullscreen()}
        >
          <Maximize size={14} />
        </button>
      </div>

      {player?.current?.subtitle && subtitlesOpen && (
        <SubtitlePanel
          title={player.current.subtitle.title}
          cues={subtitleCues}
          activeIndex={activeCueIndex}
          pendingIndex={pendingCueIndex}
          loading={subtitleLoading}
          error={subtitleError || undefined}
          appearance={{
            subtitleColor: settings.subtitleColor,
            subtitleHighlightColor: settings.subtitleHighlightColor,
            subtitleFontSize: settings.subtitleFontSize,
            subtitleTextOpacity: settings.subtitleTextOpacity,
            subtitleBackgroundOpacity: settings.subtitleBackgroundOpacity,
            subtitleBackgroundSync: settings.subtitleBackgroundSync,
          }}
          themeAccent={THEME_ACCENTS[settings.theme]}
          globalBackgroundOpacity={settings.backgroundOpacity}
          onAppearanceChange={updateSubtitleAppearance}
          onReload={() => void loadSubtitles(currentSubtitleUrl || undefined, true)}
          onSeek={seekTo}
          onClose={() => setSubtitlesOpen(false)}
        />
      )}

      {queueOpen && (
        <QueuePanel
          queue={queue}
          onClose={() => setQueueOpen(false)}
          onJump={(index) => callPlayer("player/jump", { index })}
          onRemove={(index) =>
            rpc<QueueState>("player/removeFromQueue", { index })
              .then((state) => setQueue(state))
              .catch((error) => pushToast(getErrorMessage(error), "error"))
          }
          onClear={() =>
            rpc<QueueState>("player/clearQueue")
              .then((state) => setQueue(state))
              .catch((error) => pushToast(getErrorMessage(error), "error"))
          }
        />
      )}

      {player && player.current && (
        <PlayerBar
          player={player}
          position={livePosition}
          duration={displayDuration}
          overallProgress={overallProgress}
          favorite={favoriteIds.has(player.current.workId)}
          queueOpen={queueOpen}
          subtitleAvailable={subtitleAvailable}
          subtitlesOpen={subtitlesOpen}
          activeCue={activeCue}
          onTogglePlay={() => callPlayer("player/toggle")}
          onNext={() => callPlayer("player/next")}
          onPrevious={() => callPlayer("player/previous")}
          onSeek={seekTo}
          onVolume={(volume) => {
            setPlayer((previous) => (previous ? { ...previous, volume } : previous));
            callPlayer("player/volume", { volume });
          }}
          onSpeed={(speed) => callPlayer("player/speed", { speed })}
          onRepeat={() => callPlayer("player/repeat", {})}
          onShuffle={() => callPlayer("player/shuffle", {})}
          sleepRemaining={sleepRemaining}
          onSetSleepTimer={setSleepTimer}
          onToggleFavorite={() => void openFavoriteById(player.current!.workId)}
          onToggleQueue={() => setQueueOpen((value) => !value)}
          onToggleSubtitles={() => setSubtitlesOpen((value) => !value)}
          onOpenDetail={() => void openDetail(player.current!.workId)}
        />
      )}

      {favoriteTarget && (
        <FavoriteDialog
          target={favoriteTarget}
          onClose={() => setFavoriteTarget(null)}
          onSubmit={submitFavorite}
          onRemove={removeFavorite}
        />
      )}

      {playlistTarget && (
        <AddToPlaylistDialog
          work={playlistTarget}
          playlists={playlists}
          onClose={() => setPlaylistTarget(null)}
          onAdd={addWorkToPlaylist}
          onCreate={createPlaylistWithWork}
        />
      )}

      {playlistEditor && (
        <PlaylistEditorDialog
          mode={playlistEditor.mode}
          initialName={playlistEditor.mode === "edit" ? playlistEditor.playlist.name : ""}
          initialDescription={
            playlistEditor.mode === "edit" ? playlistEditor.playlist.description : ""
          }
          initialPrivacy={playlistEditor.mode === "edit" ? playlistEditor.playlist.privacy : 0}
          onClose={() => setPlaylistEditor(null)}
          onSubmit={submitPlaylistEditor}
        />
      )}

      {confirmDeletePlaylist && (
        <ConfirmDialog
          title="删除列表"
          message={`确定删除「${confirmDeletePlaylist.name}」吗？此操作会同步删除 asmr.one 服务器上的该列表，且无法恢复。`}
          confirmLabel="删除"
          danger
          onClose={() => setConfirmDeletePlaylist(null)}
          onConfirm={deletePlaylist}
        />
      )}

      {confirmDeleteLocal && (
        <ConfirmDialog
          title="删除本地作品"
          message={`确定删除「${confirmDeleteLocal.title}」的本地文件吗？将删除 ${confirmDeleteLocal.trackCount} 个音轨（${formatBytes(confirmDeleteLocal.bytes)}），且无法恢复。`}
          confirmLabel="删除"
          danger
          onClose={() => setConfirmDeleteLocal(null)}
          onConfirm={deleteLocal}
        />
      )}

      {reviewTarget && (
        <DlsiteReviewsDialog
          work={reviewTarget}
          initialCount={dlsiteCounts[reviewTarget.sourceId]}
          translateEnabled={settings.dlsiteTranslate}
          autoTranslate={settings.dlsiteTranslateMode === "auto"}
          onLoadPage={loadDlsiteReviews}
          onTranslate={translateDlsiteTexts}
          onClose={() => setReviewTarget(null)}
        />
      )}

      {confirmResetStats && (
        <ConfirmDialog
          title="重置统计"
          message="确定清空所有收听统计吗？时长、播放次数和排行都会被删除，且无法恢复。"
          confirmLabel="重置"
          danger
          onClose={() => setConfirmResetStats(false)}
          onConfirm={resetStats}
        />
      )}

      {loginOpen && (
        <LoginDialog
          auth={auth}
          onClose={() => setLoginOpen(false)}
          onLogin={login}
          onRegister={register}
          onCheckRegistration={checkRegistration}
          onLogout={logout}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          proxyResolution={proxyResolution}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
          onTest={testSettings}
          onDetectProxy={detectProxy}
          onPickDownloadDir={pickDownloadDir}
          onPickBackgroundImage={() =>
            rpc<{ file: string; url: string } | null>("background/pickImage")
          }
          onProbeMirrors={() => rpc<ApiMirrorProbe[]>("settings/probeApiMirrors")}
          onListBuiltins={() =>
            rpc<Array<{ name: string; url: string }>>("background/builtins")
          }
          onClearCache={clearCache}
          onOpenVSCodeSettings={() =>
            void rpc("shell/openSettings").catch((error) =>
              pushToast(getErrorMessage(error), "error"),
            )
          }
        />
      )}

      <Toasts
        toasts={toasts}
        onDismiss={(id) => setToasts((value) => value.filter((toast) => toast.id !== id))}
      />

      {player?.error && <div className="player-error-hint">{player.error}</div>}
    </div>
  );
}
