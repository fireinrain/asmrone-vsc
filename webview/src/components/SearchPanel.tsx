import { Filter, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { useState } from "react";
import type { SearchParams, TagInfo } from "../../../shared/protocol";

interface SearchPanelProps {
  draft: SearchParams;
  tags: TagInfo[];
  tagsLoading: boolean;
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

export function SearchPanel({
  draft,
  tags,
  tagsLoading,
  inputRef,
  onChange,
  onSubmit,
  onReset,
}: SearchPanelProps) {
  const [advanced, setAdvanced] = useState(false);
  const patch = (value: Partial<SearchParams>) => onChange({ ...draft, ...value });
  const toggleTag = (name: string) => {
    const tags = draft.tags.includes(name)
      ? draft.tags.filter((tag) => tag !== name)
      : [...draft.tags, name];
    patch({ tags });
  };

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
        {draft.tags.length > 0 && (
          <span className="filter-hint">已选 {draft.tags.length} 个标签</span>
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
              onChange={(event) =>
                patch({ age: event.target.value as SearchParams["age"] })
              }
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

      <div className="tag-section">
        <div className="tag-section-title">热门标签</div>
        {tagsLoading ? (
          <div className="loading-text">标签加载中…</div>
        ) : (
          <div className="tag-cloud">
            {tags.slice(0, 36).map((tag) => (
              <button
                key={tag.id}
                type="button"
                className={`chip chip-button${draft.tags.includes(tag.name) ? " active" : ""}`}
                onClick={() => toggleTag(tag.name)}
                title={tag.count ? `${tag.count} 个作品` : tag.name}
              >
                {tag.name}
              </button>
            ))}
            {!tags.length && <span className="loading-text">暂无标签。</span>}
          </div>
        )}
      </div>
    </div>
  );
}
