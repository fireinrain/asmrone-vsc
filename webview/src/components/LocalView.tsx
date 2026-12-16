import { FolderOpen, HardDrive, Play, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { LocalWork } from "../../../shared/protocol";
import { formatBytes, formatDate, truncate } from "../types";
import { SourceIdBadge } from "./SourceIdBadge";

interface LocalViewProps {
  works: LocalWork[];
  loading: boolean;
  onPlay: (work: LocalWork) => void;
  onReveal: (work: LocalWork) => void;
  onDelete: (work: LocalWork) => void;
}

export function LocalView({ works, loading, onPlay, onReveal, onDelete }: LocalViewProps) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return works;
    return works.filter(
      (work) =>
        work.title.toLowerCase().includes(needle) ||
        work.circleName.toLowerCase().includes(needle),
    );
  }, [works, query]);

  return (
    <div className="local-view">
      <div className="list-header">
        <div className="list-title">
          本地
          <span className="list-total">{works.length}</span>
        </div>
        {loading && <span className="loading-text">扫描中…</span>}
      </div>

      <div className="catalog-search-row local-search-row">
        <Search size={12} className="search-icon" />
        <input
          className="text-input catalog-search"
          value={query}
          placeholder="在本地作品中筛选…"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {filtered.length ? (
        <div className="local-grid">
          {filtered.map((work) => (
            <div key={work.workId} className="local-card">
              <button
                type="button"
                className="local-cover"
                onClick={() => onPlay(work)}
                title="播放"
                aria-label="播放"
              >
                {work.coverUrl ? (
                  <img src={work.coverUrl} alt="" loading="lazy" />
                ) : (
                  <HardDrive size={22} />
                )}
                <span className="cover-play">
                  <Play size={14} fill="currentColor" />
                </span>
              </button>
              <div className="local-info">
                <div className="local-title" title={work.title}>
                  {truncate(work.title, 48)}
                </div>
                <div className="local-sub">
                  {work.circleName || "未知社团"} · {work.trackCount} 音轨
                </div>
                <SourceIdBadge id={work.sourceId} />
                <div className="local-meta">
                  {formatBytes(work.bytes)}
                  {work.downloadedAt
                    ? ` · ${formatDate(new Date(work.downloadedAt).toISOString())}`
                    : ""}
                </div>
                <div className="local-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onPlay(work)}
                  >
                    <Play size={12} /> 播放
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    title="打开目录"
                    onClick={() => onReveal(work)}
                    aria-label="打开目录"
                  >
                    <FolderOpen size={12} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    title="删除本地文件"
                    onClick={() => onDelete(work)}
                    aria-label="删除本地文件"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="state-block">
          <HardDrive size={28} />
          <p>{query ? "没有匹配的本地作品。" : "还没有下载到本地的作品。"}</p>
          {!query && <span className="state-hint">下载完成后会出现在这里,可直接播放。</span>}
        </div>
      )}
    </div>
  );
}
