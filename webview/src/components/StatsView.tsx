import {
  BarChart3,
  CalendarDays,
  Clock,
  Disc3,
  Flame,
  Heart,
  Loader2,
  Mic,
  RotateCcw,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ListeningStats, StatsNamedEntry } from "../../../shared/protocol";
import { t } from "../../../shared/i18n";
import { formatCount, truncate } from "../types";

interface StatsViewProps {
  stats: ListeningStats | null;
  loading: boolean;
  onReset: () => void;
}

function formatLong(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return `0 ${t("分钟")}`;
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours} ${t("小时")} ${minutes} ${t("分")}`;
  if (minutes > 0) return `${minutes} ${t("分钟")}`;
  return `${total} ${t("秒")}`;
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function StatCell({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="stats-cell">
      <span className="stats-cell-icon">{icon}</span>
      <span className="stats-cell-value">{value}</span>
      <span className="stats-cell-label">{label}</span>
    </div>
  );
}

interface RankEntry {
  key: string;
  label: string;
  sub?: string;
  seconds: number;
  cover?: string;
}

function StatsRank({ title, entries }: { title: string; entries: RankEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="stats-section">
      <div className="stats-section-title">{title}</div>
      {entries.map((entry, index) => (
        <div key={entry.key} className="stats-rank-row">
          <span className="stats-rank-index">{index + 1}</span>
          {entry.cover ? (
            <img className="stats-rank-cover" src={entry.cover} alt="" loading="lazy" />
          ) : (
            <span className="stats-rank-cover" />
          )}
          <span className="stats-rank-main">
            <span className="stats-rank-label">{truncate(entry.label, 42)}</span>
            {entry.sub && <span className="stats-rank-sub">{truncate(entry.sub, 42)}</span>}
          </span>
          <span className="stats-rank-value">{formatLong(entry.seconds)}</span>
        </div>
      ))}
    </div>
  );
}

function StatsNamed({ title, entries }: { title: string; entries: StatsNamedEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="stats-section">
      <div className="stats-section-title">{title}</div>
      <div className="stats-chips">
        {entries.map((entry, index) => (
          <span key={entry.name} className="chip stats-chip">
            <b>{index + 1}</b>
            {truncate(entry.name, 24)}
            <span className="stats-chip-time">{formatLong(entry.seconds)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function StatsView({ stats, loading, onReset }: StatsViewProps) {
  const hasData = Boolean(stats && (stats.totalPlays > 0 || stats.totalSeconds > 0));
  const dayMap = new Map((stats?.days || []).map((day) => [day.day, day.seconds]));
  const last7 = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    const key = dayKey(date);
    return { day: key, seconds: dayMap.get(key) || 0 };
  });
  const maxDay = Math.max(1, ...last7.map((day) => day.seconds));

  return (
    <div className="stats-view">
      <div className="list-header">
        <div className="list-title">统计</div>
        {hasData && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
            <RotateCcw size={12} /> 重置
          </button>
        )}
      </div>

      {loading && !stats ? (
        <div className="state-block">
          <Loader2 size={22} className="spin" />
          <p>加载中…</p>
        </div>
      ) : !hasData || !stats ? (
        <div className="state-block">
          <BarChart3 size={28} />
          <p>还没有收听记录。</p>
          <span className="state-hint">播放作品后会自动统计。</span>
        </div>
      ) : (
        <>
          <div className="stats-hero">
            <div className="stats-hero-icon">
              <Clock size={18} />
            </div>
            <div className="stats-hero-value">{formatLong(stats.totalSeconds)}</div>
            <div className="stats-hero-label">累计收听</div>
            <div className="stats-hero-sub">
              {formatCount(stats.totalPlays)} 次播放 · {formatCount(stats.workCount)} 个作品 ·{" "}
              {formatCount(stats.trackCount)} 条音轨
            </div>
          </div>

          <div className="stats-grid">
            <StatCell
              icon={<Flame size={14} />}
              label="连续天数"
              value={`${formatCount(stats.streak)} 天`}
            />
            <StatCell
              icon={<CalendarDays size={14} />}
              label="活跃天数"
              value={`${formatCount(stats.activeDays)} 天`}
            />
            <StatCell
              icon={<Disc3 size={14} />}
              label="平均每天"
              value={formatLong(
                stats.activeDays ? stats.totalSeconds / stats.activeDays : 0,
              )}
            />
            <StatCell
              icon={<Mic size={14} />}
              label="声优"
              value={formatCount(stats.vaCount)}
            />
            <StatCell
              icon={<Users size={14} />}
              label="社团"
              value={formatCount(stats.circleCount)}
            />
            <StatCell
              icon={<Heart size={14} />}
              label="收藏"
              value={formatCount(stats.favoriteCount)}
            />
          </div>

          <div className="stats-section">
            <div className="stats-section-title">最近 7 天</div>
            <div className="stats-chart">
              {last7.map((day) => (
                <div
                  key={day.day}
                  className="stats-bar"
                  title={`${day.day} · ${formatLong(day.seconds)}`}
                >
                  <div className="stats-bar-track">
                    <div
                      className="stats-bar-fill"
                      style={{
                        height: `${day.seconds > 0 ? Math.max(6, (day.seconds / maxDay) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <span className="stats-bar-label">{day.day.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>

          <StatsRank
            title="最常听的作品"
            entries={stats.topWorks.map((work) => ({
              key: String(work.workId),
              label: work.title,
              sub: work.circle,
              seconds: work.seconds,
              cover: work.coverUrl,
            }))}
          />
          <StatsNamed title="最常听的社团" entries={stats.topCircles} />
          <StatsNamed title="最常听的声优" entries={stats.topVas} />
        </>
      )}
    </div>
  );
}
