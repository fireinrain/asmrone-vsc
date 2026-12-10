import {
  Ban,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  Pause,
  Play,
  XCircle,
} from "lucide-react";
import type { DownloadTask } from "../../../shared/protocol";
import { formatBytes, truncate } from "../types";

interface DownloadViewProps {
  tasks: DownloadTask[];
  onCancel: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onClear: () => void;
  onReveal: (task: DownloadTask) => void;
}

const STATUS_LABEL: Record<DownloadTask["status"], string> = {
  queued: "排队中",
  downloading: "下载中",
  paused: "已暂停",
  completed: "已完成",
  cancelled: "已取消",
  failed: "失败",
};

function percent(task: DownloadTask): number {
  if (task.status === "completed") return 100;
  if (task.bytesTotal > 0) return Math.min(100, (task.bytesDone / task.bytesTotal) * 100);
  if (task.filesTotal > 0) return Math.min(100, (task.filesDone / task.filesTotal) * 100);
  return 0;
}

export function DownloadView({
  tasks,
  onCancel,
  onPause,
  onResume,
  onClear,
  onReveal,
}: DownloadViewProps) {
  const finished = tasks.filter(
    (task) =>
      task.status !== "queued" &&
      task.status !== "downloading" &&
      task.status !== "paused",
  ).length;
  return (
    <div className="download-view">
      <div className="list-header">
        <div className="list-title">
          下载
          <span className="list-total">{tasks.length}</span>
        </div>
        {finished > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>
            清除记录
          </button>
        )}
      </div>

      {tasks.length ? (
        <div className="download-list">
          {tasks.map((task) => {
            const active =
              task.status === "queued" ||
              task.status === "downloading" ||
              task.status === "paused";
            const pct = percent(task);
            return (
              <div key={task.id} className={`download-card status-${task.status}`}>
                <div className="download-head">
                  <span className="download-title" title={task.title}>
                    {truncate(task.title, 60)}
                  </span>
                  <span className={`download-status ${task.status}`}>
                    {task.status === "downloading" && <Loader2 size={10} className="spin" />}
                    {task.status === "paused" && <Pause size={10} />}
                    {task.status === "completed" && <CheckCircle2 size={10} />}
                    {task.status === "failed" && <XCircle size={10} />}
                    {task.status === "cancelled" && <Ban size={10} />}
                    {STATUS_LABEL[task.status]}
                  </span>
                </div>
                <div className="download-bar">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="download-meta">
                  <span>
                    {task.filesDone}/{task.filesTotal || "?"} 个文件
                  </span>
                  {task.bytesTotal > 0 && (
                    <span>
                      {formatBytes(task.bytesDone)} / {formatBytes(task.bytesTotal)}
                    </span>
                  )}
                  {task.error && (
                    <span className="download-error" title={task.error}>
                      {truncate(task.error, 30)}
                    </span>
                  )}
                </div>
                <div className="download-actions">
                  {task.status === "paused" ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onResume(task.id)}
                    >
                      <Play size={12} /> 继续
                    </button>
                  ) : task.status === "queued" || task.status === "downloading" ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onPause(task.id)}
                    >
                      <Pause size={12} /> 暂停
                    </button>
                  ) : null}
                  {active ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onCancel(task.id)}
                    >
                      <Ban size={12} /> 取消
                    </button>
                  ) : task.status === "completed" ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onReveal(task)}
                    >
                      <FolderOpen size={12} /> 打开目录
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="state-block">
          <Download size={28} />
          <p>还没有下载任务。</p>
          <span className="state-hint">在作品详情页点击「打包下载」。</span>
        </div>
      )}
    </div>
  );
}
