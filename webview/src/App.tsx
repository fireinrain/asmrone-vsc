import {
  Globe2,
  Loader2,
  LogIn,
  RefreshCw,
  Settings as SettingsIcon,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppSettings,
  AuthState,
  Bootstrap,
  CustomList,
  CustomListSummary,
  FavoriteEntry,
  HistoryEntry,
  PlayerState,
  ProxyResolution,
  ProxyTestResult,
  QueueState,
  SearchParams,
  SortOrder,
  SubtitleTrack,
  TagInfo,
  WorkListResult,
  WorkSummary,
} from "../../shared/protocol";
import { DEFAULT_SETTINGS } from "../../shared/protocol";
import { AudioEngine } from "./audio";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ListEditorDialog } from "./components/ListEditorDialog";
import { LoginDialog } from "./components/LoginDialog";
import { MarkToListDialog, type MarkPayload } from "./components/MarkToListDialog";
import { MyListsView } from "./components/MyListsView";
import { NoteDialog } from "./components/NoteDialog";
import { PlayerBar } from "./components/PlayerBar";
import { QueuePanel } from "./components/QueuePanel";
import { SearchPanel } from "./components/SearchPanel";
import { SettingsDialog } from "./components/SettingsDialog";
import { SubtitlePanel } from "./components/SubtitlePanel";
import { Toasts } from "./components/Toasts";
import { WorkDetailView } from "./components/WorkDetailView";
import { WorkList } from "./components/WorkList";
import { findActiveCue, parseSubtitles, type SubtitleCue } from "./subtitles";
import { TAB_LABELS, type DetailPayload, type Tab, type ToastEntry, formatCount } from "./types";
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

interface ListBundle {
  list: CustomList;
  lists: CustomListSummary[];
}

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
  const [favorites, setFavorites] = useState<FavoriteEntry[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [lists, setLists] = useState<CustomListSummary[]>([]);
  const [selectedList, setSelectedList] = useState<CustomList | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [markTarget, setMarkTarget] = useState<WorkSummary | null>(null);
  const [markContaining, setMarkContaining] = useState<string[]>([]);
  const [markNote, setMarkNote] = useState("");
  const [listEditor, setListEditor] = useState<
    { mode: "create" } | { mode: "edit"; list: CustomList } | null
  >(null);
  const [noteEditor, setNoteEditor] = useState<{
    listId: string;
    listName: string;
    work: WorkSummary;
    note: string;
  } | null>(null);
  const [confirmDeleteList, setConfirmDeleteList] = useState<CustomList | null>(null);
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
  const [listError, setListError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [searchNonce, setSearchNonce] = useState(0);
  const [draftSearch, setDraftSearch] = useState<SearchParams>({ ...EMPTY_SEARCH });
  const [search, setSearch] = useState<SearchParams>({ ...EMPTY_SEARCH });
  const [sortOrder, setSortOrder] = useState<SortOrder>("release");
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [tagsLoading, setTagsLoading] = useState(false);
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [livePosition, setLivePosition] = useState(0);
  const [liveDuration, setLiveDuration] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const engineRef = useRef<AudioEngine | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const tagsTriedRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const toastIdRef = useRef(1);
  const loadMoreRef = useRef<() => void>(() => {});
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

  const favoriteIds = useMemo(
    () => new Set(favorites.map((entry) => entry.work.id)),
    [favorites],
  );

  const listedIds = useMemo(() => {
    const ids = new Set<number>();
    for (const list of lists) {
      for (const workId of list.workIds || []) ids.add(workId);
    }
    return ids;
  }, [lists]);

  const applyListBundle = useCallback((bundle: ListBundle) => {
    setLists(bundle.lists);
    setSelectedList((current) =>
      current && current.id === bundle.list.id ? bundle.list : current,
    );
  }, []);

  const loadSubtitles = useCallback(async (subtitle?: SubtitleTrack) => {
    const request = ++subtitleRequestRef.current;
    setSubtitleCues([]);
    setSubtitleError("");
    if (!subtitle) {
      setSubtitleLoading(false);
      return;
    }
    setSubtitleLoading(true);
    try {
      const response = await fetch(subtitle.url);
      if (!response.ok) throw new Error(`字幕载入失败（HTTP ${response.status}）`);
      const text = await response.text();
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
      setFavorites(data.favorites || []);
      setHistory(data.history || []);
      setLists(data.lists || []);
      setPlayer(data.player);
      setQueue(data.queue);
      setLivePosition(data.player.position || 0);
      setLiveDuration(data.player.duration || 0);
      setBooted(true);
    } catch (error) {
      setBootstrapError(getErrorMessage(error));
    }
  }, []);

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
            setFavorites((params as FavoriteEntry[]) || []);
          } else if (method === "historyChanged") {
            setHistory((params as HistoryEntry[]) || []);
          } else if (method === "listsChanged") {
            const next = (params as CustomListSummary[]) || [];
            setLists(next);
            setSelectedList((current) =>
              current && !next.some((entry) => entry.id === current.id) ? null : current,
            );
          } else if (method === "authChanged" && params) {
            setAuth(params as AuthState);
            setReloadKey((value) => value + 1);
          } else if (method === "focusSearch") {
            setTab("search");
            setDetail(null);
            window.setTimeout(() => searchInputRef.current?.focus(), 60);
          } else if (method === "openLogin") {
            setLoginOpen(true);
          } else if (method === "navigate") {
            const requested = (params as { tab?: unknown } | undefined)?.tab;
            if (isTab(requested)) {
              setTab(requested);
              setDetail(null);
              setSelectedList(null);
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
    [pushToast],
  );

  useEffect(() => {
    const engine = new AudioEngine();
    engineRef.current = engine;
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

  const currentTrackKey = player?.current?.key || "";
  const currentSubtitle = player?.current?.subtitle;

  useEffect(() => {
    if (!currentTrackKey) {
      subtitleRequestRef.current += 1;
      setSubtitleCues([]);
      setSubtitleError("");
      setSubtitleLoading(false);
      return;
    }
    void loadSubtitles(currentSubtitle);
  }, [currentTrackKey, currentSubtitle, loadSubtitles]);

  const activeCueIndex = useMemo(
    () => findActiveCue(subtitleCues, livePosition),
    [subtitleCues, livePosition],
  );
  const activeCue = activeCueIndex >= 0 ? subtitleCues[activeCueIndex]?.text : undefined;

  useEffect(() => {
    if (tab !== "search" || tagsTriedRef.current) return;
    tagsTriedRef.current = true;
    setTagsLoading(true);
    rpc<TagInfo[]>("tags/list")
      .then((result) => setTags(Array.isArray(result) ? result : []))
      .catch((error) => pushToast(`标签加载失败：${getErrorMessage(error)}`, "error"))
      .finally(() => setTagsLoading(false));
  }, [tab, pushToast]);

  const fetchList = useCallback(
    (targetTab: Tab, targetPage: number): Promise<WorkListResult> => {
      if (targetTab === "lists") {
        return Promise.reject(new Error("我的列表使用本地数据。"));
      }
      if (targetTab === "search") {
        return rpc<WorkListResult>("works/search", { search, page: targetPage });
      }
      if (targetTab === "favorites") {
        return rpc<WorkListResult>("favorites/list", { page: targetPage });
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
    [search, settings.pageSize, sortOrder],
  );

  useEffect(() => {
    if (!booted) return;
    if (tab === "lists") return;
    let cancelled = false;
    setListLoading(true);
    setListError("");
    setWorks([]);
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

  const loadLists = useCallback(async () => {
    setListLoading(true);
    try {
      const result = await rpc<CustomListSummary[]>("lists/summary");
      setLists(Array.isArray(result) ? result : []);
    } catch (error) {
      pushToast(`列表加载失败：${getErrorMessage(error)}`, "error");
    } finally {
      setListLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (!booted || tab !== "lists") return;
    void loadLists();
  }, [booted, tab, loadLists]);

  const loadMore = useCallback(async () => {
    if (tab === "lists") return;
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
  }, [fetchList, listLoading, page, tab, total, works.length, pushToast]);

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
    setSelectedList(null);
    setQueueOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  };

  const openDetail = async (workId: number, force = false) => {
    setDetailLoading(true);
    try {
      const result = await rpc<DetailPayload>("work/detail", { workId, force });
      setDetail(result);
      setQueue(result.queue);
      mainRef.current?.scrollTo({ top: 0 });
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    } finally {
      setDetailLoading(false);
    }
  };

  const openList = async (listId: string) => {
    setListLoading(true);
    try {
      const list = await rpc<CustomList>("lists/get", { id: listId });
      setSelectedList(list);
      mainRef.current?.scrollTo({ top: 0 });
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    } finally {
      setListLoading(false);
    }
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

  const playWork = async (workId: number, folder?: string, startIndex = 0) => {
    try {
      const state = await rpc<PlayerState>("work/play", { workId, folder, startIndex });
      setPlayer(state);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const enqueueWork = async (workId: number, folder?: string) => {
    try {
      const state = await rpc<QueueState>("work/enqueue", { workId, folder });
      setQueue(state);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const toggleFavorite = async (workId: number) => {
    try {
      const result = await rpc<{ favorited: boolean; favorites: FavoriteEntry[] }>(
        "favorites/toggle",
        { workId },
      );
      setFavorites(result.favorites);
      setDetail((previous) =>
        previous && previous.work.id === workId
          ? { ...previous, favorite: result.favorited }
          : previous,
      );
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const openMark = async (work: WorkSummary) => {
    setMarkContaining([]);
    setMarkNote("");
    try {
      const ids = await rpc<string[]>("lists/containing", { workId: work.id });
      const containing = Array.isArray(ids) ? ids : [];
      setMarkContaining(containing);
      const first = containing[0];
      if (first) {
        const list = await rpc<CustomList>("lists/get", { id: first });
        const note = list.entries.find((entry) => entry.workId === work.id)?.note || "";
        setMarkNote(note);
      }
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
    setMarkTarget(work);
  };

  const loadListNote = async (listId: string): Promise<string | undefined> => {
    if (!markTarget) return undefined;
    const list = await rpc<CustomList>("lists/get", { id: listId });
    return list.entries.find((entry) => entry.workId === markTarget.id)?.note || "";
  };

  const submitMark = async (payload: MarkPayload) => {
    if (!markTarget) return;
    let listId = payload.listId;
    if (!listId) {
      const created = await rpc<ListBundle>("lists/create", {
        name: payload.newName || "未命名列表",
      });
      setLists(created.lists);
      listId = created.list.id;
    }
    const result = await rpc<ListBundle>("lists/addWork", {
      id: listId,
      workId: markTarget.id,
      work: markTarget,
      note: payload.note,
    });
    applyListBundle(result);
    setMarkTarget(null);
    setMarkContaining([]);
    setMarkNote("");
  };

  const submitListEditor = async (name: string, description: string) => {
    if (!listEditor) return;
    if (listEditor.mode === "create") {
      const created = await rpc<ListBundle>("lists/create", { name, description });
      setLists(created.lists);
      setSelectedList(created.list);
    } else {
      const updated = await rpc<ListBundle>("lists/update", {
        id: listEditor.list.id,
        name,
        description,
      });
      applyListBundle(updated);
    }
    setListEditor(null);
  };

  const deleteList = async () => {
    if (!confirmDeleteList) return;
    const next = await rpc<CustomListSummary[]>("lists/delete", { id: confirmDeleteList.id });
    setLists(Array.isArray(next) ? next : []);
    if (selectedList?.id === confirmDeleteList.id) setSelectedList(null);
    setConfirmDeleteList(null);
  };

  const removeFromList = async (listId: string, workId: number) => {
    try {
      const result = await rpc<ListBundle>("lists/removeWork", { id: listId, workId });
      applyListBundle(result);
    } catch (error) {
      pushToast(getErrorMessage(error), "error");
    }
  };

  const submitNote = async (note: string) => {
    if (!noteEditor) return;
    const result = await rpc<ListBundle>("lists/setNote", {
      id: noteEditor.listId,
      workId: noteEditor.work.id,
      note,
    });
    applyListBundle(result);
    setNoteEditor(null);
  };

  const submitSearch = () => {
    setSearch({ ...draftSearch, tags: [...draftSearch.tags] });
    setSearchNonce((value) => value + 1);
    if (tab !== "search") setTab("search");
    setDetail(null);
  };

  const resetSearch = () => {
    const empty = { ...EMPTY_SEARCH, tags: [] };
    setDraftSearch(empty);
    setSearch({ ...EMPTY_SEARCH, tags: [] });
    setSearchNonce((value) => value + 1);
    if (tab !== "search") setTab("search");
    setDetail(null);
  };

  const login = async (name: string, password: string) => {
    const state = await rpc<AuthState>("auth/login", { name, password });
    setAuth(state);
  };

  const logout = async () => {
    const state = await rpc<AuthState>("auth/logout");
    setAuth(state);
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
      <div className="app boot-screen">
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
  const displayDuration = liveDuration || player?.duration || player?.current?.duration || 0;
  const subtitleAvailable = Boolean(player?.current?.subtitle);

  return (
    <div className="app">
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
            {entry.id === "favorites" && favorites.length > 0 && (
              <span className="tab-count">{favorites.length}</span>
            )}
            {entry.id === "history" && history.length > 0 && (
              <span className="tab-count">{history.length}</span>
            )}
            {entry.id === "lists" && lists.length > 0 && (
              <span className="tab-count">{lists.length}</span>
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
            favorite={detail.favorite}
            listed={listedIds.has(detail.work.id)}
            onBack={() => setDetail(null)}
            onPlay={(folder, startIndex) => void playWork(detail.work.id, folder, startIndex)}
            onEnqueue={(folder) => void enqueueWork(detail.work.id, folder)}
            onToggleFavorite={() => void toggleFavorite(detail.work.id)}
            onMark={() => void openMark(detail.work)}
            onOpenExternal={() =>
              void rpc("shell/openExternal", { url: detail.work.sourceUrl }).catch((error) =>
                pushToast(getErrorMessage(error), "error"),
              )
            }
          />
        )}

        {!detailLoading && !detail && tab === "lists" && (
          <MyListsView
            lists={lists}
            selected={selectedList}
            loading={listLoading}
            onOpenList={(id) => void openList(id)}
            onBack={() => setSelectedList(null)}
            onCreate={() => setListEditor({ mode: "create" })}
            onEditList={(list) => setListEditor({ mode: "edit", list })}
            onDeleteList={(list) => setConfirmDeleteList(list)}
            onPlay={(work) => void playWork(work.id)}
            onOpenWork={(workId) => void openDetail(workId)}
            onEditNote={(list, entry) =>
              setNoteEditor({
                listId: list.id,
                listName: list.name,
                work: entry.work,
                note: entry.note,
              })
            }
            onRemoveWork={(listId, workId) => void removeFromList(listId, workId)}
          />
        )}

        {!detailLoading && !detail && tab !== "lists" && (
          <>
            {tab === "search" && (
              <SearchPanel
                draft={draftSearch}
                tags={tags}
                tagsLoading={tagsLoading}
                inputRef={searchInputRef}
                onChange={setDraftSearch}
                onSubmit={submitSearch}
                onReset={resetSearch}
              />
            )}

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

            <WorkList
              works={works}
              loading={listLoading}
              error={listError}
              total={total}
              favorites={favoriteIds}
              listed={listedIds}
              currentWorkId={currentWorkId}
              onOpen={(work) => void openDetail(work.id)}
              onPlay={(work) => void playWork(work.id)}
              onToggleFavorite={(work) => void toggleFavorite(work.id)}
              onMark={(work) => void openMark(work)}
              onLoadMore={() => void loadMore()}
              onRetry={() => setReloadKey((value) => value + 1)}
            />
          </>
        )}
      </main>

      {player?.current?.subtitle && subtitlesOpen && (
        <SubtitlePanel
          title={player.current.subtitle.title}
          cues={subtitleCues}
          activeIndex={activeCueIndex}
          loading={subtitleLoading}
          error={subtitleError || undefined}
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
          onToggleFavorite={() => void toggleFavorite(player.current!.workId)}
          onToggleQueue={() => setQueueOpen((value) => !value)}
          onToggleSubtitles={() => setSubtitlesOpen((value) => !value)}
          onOpenDetail={() => void openDetail(player.current!.workId)}
        />
      )}

      {markTarget && (
        <MarkToListDialog
          work={markTarget}
          lists={lists}
          containing={markContaining}
          initialListId={markContaining[0] || lists[0]?.id}
          initialNote={markNote}
          onSelectList={loadListNote}
          onClose={() => {
            setMarkTarget(null);
            setMarkContaining([]);
            setMarkNote("");
          }}
          onSubmit={submitMark}
        />
      )}

      {listEditor && (
        <ListEditorDialog
          mode={listEditor.mode}
          initialName={listEditor.mode === "edit" ? listEditor.list.name : ""}
          initialDescription={listEditor.mode === "edit" ? listEditor.list.description : ""}
          onClose={() => setListEditor(null)}
          onSubmit={submitListEditor}
        />
      )}

      {noteEditor && (
        <NoteDialog
          listName={noteEditor.listName}
          workTitle={noteEditor.work.title}
          initialNote={noteEditor.note}
          onClose={() => setNoteEditor(null)}
          onSubmit={submitNote}
        />
      )}

      {confirmDeleteList && (
        <ConfirmDialog
          title="删除列表"
          message={`确定删除「${confirmDeleteList.name}」吗？列表中的 ${confirmDeleteList.entries.length} 个作品标记和评论将一并删除，且无法恢复。`}
          confirmLabel="删除"
          danger
          onClose={() => setConfirmDeleteList(null)}
          onConfirm={deleteList}
        />
      )}

      {loginOpen && (
        <LoginDialog
          auth={auth}
          onClose={() => setLoginOpen(false)}
          onLogin={login}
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
