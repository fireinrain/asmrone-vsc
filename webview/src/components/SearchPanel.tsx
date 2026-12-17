import { Filter, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { useState } from "react";
import type { CatalogResult, SearchParams } from "../../../shared/protocol";

interface SearchPanelProps {
  draft: SearchParams;
  catalog: CatalogResult | null;
  catalogLoading: boolean;
  inputRef: RefObject<HTMLInputElement>;
  onChange: (draft: SearchParams) => void;
  onSubmit: () => void;
  onReset: () => void;
}

const ORDER_OPTIONS: Array<{ value: SearchParams["order"]; label: string }> = [
  { value: "release", label: "发售时间" },
  { value: "create_date", label: "收录时间" },
  { value: "rating", label: "评分" },
  { value: "dl_count", label: "销量" },
  { value: "price", label: "价格" },
  { value: "review_count", label: "评价数" },
  { value: "id", label: "ID" },
  { value: "random", label: "随机" },
];

type CatalogKind = "tags" | "greyTags" | "circles" | "vas";

const CATALOG_LABELS: Record<CatalogKind, string> = {
  tags: "标签",
  greyTags: "灰标签",
  circles: "社团",
  vas: "声优",
};

const CATALOG_PAGE = 60;

export function SearchPanel({
  draft,
  catalog,
  catalogLoading,
  inputRef,
  onChange,
  onSubmit,
  onReset,
}: SearchPanelProps) {
  const [advanced, setAdvanced] = useState(false);
  const [kind, setKind] = useState<CatalogKind>("tags");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(CATALOG_PAGE);
  const patch = (value: Partial<SearchParams>) => onChange({ ...draft, ...value });
  const toggleTag = (name: string) => {
    const tags = draft.tags.includes(name)
      ? draft.tags.filter((tag) => tag !== name)
      : [...draft.tags, name];
    patch({ tags });
  };

  const toggleGreyTag = (name: string) => {
    const greyTags = draft.greyTags.includes(name)
      ? draft.greyTags.filter((tag) => tag !== name)
      : [...draft.greyTags, name];
    patch({ greyTags });
  };

  // Grey tags share the tag catalogue, only the filter parameter differs.
  const entries = !catalog ? [] : kind === "greyTags" ? catalog.tags : catalog[kind];
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? entries.filter((entry) => entry.name.toLowerCase().includes(needle))
    : entries;
  const visible = filtered.slice(0, limit);

  const isActive = (name: string) =>
    kind === "tags"
      ? draft.tags.includes(name)
      : kind === "greyTags"
        ? draft.greyTags.includes(name)
        : kind === "circles"
          ? draft.circle === name
          : draft.va === name;

  const toggleEntry = (name: string) => {
    if (kind === "tags") toggleTag(name);
    else if (kind === "greyTags") toggleGreyTag(name);
    else if (kind === "circles") patch({ circle: draft.circle === name ? "" : name });
    else patch({ va: draft.va === name ? "" : name });
  };

  const selectedCount =
    draft.tags.length + draft.greyTags.length + (draft.circle ? 1 : 0) + (draft.va ? 1 : 0);

  return (
    <div className="search-panel">
      <div className="search-input-row">
        <Search size={14} className="search-icon" />
        <input
          ref={inputRef}
          className="text-input search-input"
          value={draft.keyword}
          placeholder="搜索标题、社团、声优、标签…"
          onChange={(event) => patch({ keyword: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSubmit();
          }}
        />
        {draft.keyword && (
          <button type="button" className="icon-btn" onClick={() => patch({ keyword: "" })}>
            <X size={13} />
          </button>
        )}
        <button type="button" className="btn btn-primary btn-sm" onClick={onSubmit}>
          搜索
        </button>
      </div>

      <div className="search-toolbar">
        <button
          type="button"
          className={`btn btn-ghost btn-sm${advanced ? " active" : ""}`}
          onClick={() => setAdvanced((value) => !value)}
        >
          <Filter size={12} /> 筛选
        </button>
        {selectedCount > 0 && (
          <span className="filter-hint">
            已选
            {draft.tags.length > 0 ? ` ${draft.tags.length} 标签` : ""}
            {draft.greyTags.length > 0 ? ` ${draft.greyTags.length} 灰标签` : ""}
            {draft.circle ? ` · 社团 ${draft.circle}` : ""}
            {draft.va ? ` · 声优 ${draft.va}` : ""}
          </span>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
          重置
        </button>
      </div>

      {advanced && (
        <div className="advanced-grid">
          <label className="field">
            <span>社团</span>
            <input
              className="text-input"
              value={draft.circle}
              onChange={(event) => patch({ circle: event.target.value })}
              placeholder="社团名称"
            />
          </label>
          <label className="field">
            <span>声优</span>
            <input
              className="text-input"
              value={draft.va}
              onChange={(event) => patch({ va: event.target.value })}
              placeholder="声优名称"
            />
          </label>
          <label className="field">
            <span>年龄分级</span>
            <select
              className="select-input"
              value={draft.age}
              onChange={(event) => patch({ age: event.target.value as SearchParams["age"] })}
            >
              <option value="">全部</option>
              <option value="general">全年龄</option>
              <option value="adult">R18</option>
            </select>
          </label>
          <label className="field">
            <span>排序</span>
            <select
              className="select-input"
              value={draft.order}
              onChange={(event) =>
                patch({ order: event.target.value as SearchParams["order"] })
              }
            >
              {ORDER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={draft.asc}
              onChange={(event) => patch({ asc: event.target.checked })}
            />
            <span>升序</span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={draft.subtitle}
              onChange={(event) => patch({ subtitle: event.target.checked })}
            />
            <span>仅字幕</span>
          </label>
        </div>
      )}

      <div className="tag-section catalog-section">
        <div className="catalog-tabs">
          {(Object.keys(CATALOG_LABELS) as CatalogKind[]).map((entry) => (
            <button
              key={entry}
              type="button"
              className={`catalog-tab${kind === entry ? " active" : ""}`}
              onClick={() => {
                setKind(entry);
                setQuery("");
                setLimit(CATALOG_PAGE);
              }}
            >
              {CATALOG_LABELS[entry]}
              {catalog && (
                <span className="catalog-tab-count">
                  {(entry === "greyTags" ? catalog.tags : catalog[entry]).length}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="catalog-search-row">
          <Search size={12} className="search-icon" />
          <input
            className="text-input catalog-search"
            value={query}
            placeholder={`在${CATALOG_LABELS[kind]}中筛选…`}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(CATALOG_PAGE);
            }}
          />
          {query && (
            <button type="button" className="icon-btn" onClick={() => setQuery("")}>
              <X size={12} />
            </button>
          )}
        </div>

        {catalogLoading && !catalog ? (
          <div className="loading-text">分类加载中…</div>
        ) : (
          <>
            <div className="tag-cloud catalog-cloud">
              {visible.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`chip chip-button${isActive(entry.name) ? " active" : ""}`}
                  onClick={() => toggleEntry(entry.name)}
                  title={entry.count ? `${entry.count} 个作品` : entry.name}
                  aria-label={entry.count ? `${entry.count} 个作品` : entry.name}
                >
                  {entry.name}
                </button>
              ))}
              {!visible.length && (
                <span className="loading-text">{query ? "没有匹配项。" : "暂无数据。"}</span>
              )}
            </div>
            <div className="catalog-footer">
              <span className="loading-text">
                {query ? `匹配 ${filtered.length} 项` : `共 ${entries.length} 项`}
                {filtered.length > visible.length ? `，已显示 ${visible.length}` : ""}
              </span>
              {filtered.length > visible.length && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setLimit((value) => value + 80)}
                >
                  显示更多
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
