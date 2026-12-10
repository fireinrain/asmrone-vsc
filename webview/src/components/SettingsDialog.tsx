import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  AppSettings,
  ProxyResolution,
  ProxySource,
  ProxyTestResult,
} from "../../../shared/protocol";
import { getErrorMessage } from "../vscode";
import { Modal } from "./Toasts";

interface SettingsDialogProps {
  settings: AppSettings;
  proxyResolution: ProxyResolution | null;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
  onTest: (candidate: {
    proxy: string;
    apiBaseUrl: string;
    proxyMode: AppSettings["proxyMode"];
  }) => Promise<ProxyTestResult>;
  onDetectProxy: () => Promise<ProxyResolution>;
  onOpenVSCodeSettings: () => void;
}

const PROXY_MODE_OPTIONS: Array<{
  value: AppSettings["proxyMode"];
  label: string;
  hint: string;
}> = [
  {
    value: "auto",
    label: "自动（优先系统代理）",
    hint: "先探测系统 / 环境代理，可用则使用；否则回退到自定义代理，最后直连。",
  },
  {
    value: "system",
    label: "仅系统代理",
    hint: "只使用系统 / 环境代理；不可用时直连，不使用自定义代理。",
  },
  {
    value: "custom",
    label: "仅自定义代理",
    hint: "只使用下面的自定义代理；不可用时直连。",
  },
  {
    value: "direct",
    label: "直连",
    hint: "不使用扩展代理，仍受 VS Code 自身 http.proxy 设置影响。",
  },
];

function sourceLabel(source: ProxySource): string {
  if (source === "system") return "系统代理";
  if (source === "custom") return "自定义代理";
  return "直连";
}

function candidateTarget(url: string): string {
  return url || "直连";
}

export function SettingsDialog({
  settings,
  proxyResolution,
  onClose,
  onSave,
  onTest,
  onDetectProxy,
  onOpenVSCodeSettings,
}: SettingsDialogProps) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [resolution, setResolution] = useState<ProxyResolution | null>(proxyResolution);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setResolution(proxyResolution);
  }, [proxyResolution]);

  const patch = (value: Partial<AppSettings>) => setForm((previous) => ({ ...previous, ...value }));

  const modeHint =
    PROXY_MODE_OPTIONS.find((option) => option.value === form.proxyMode)?.hint || "";
  const customProxyEnabled = form.proxyMode === "auto" || form.proxyMode === "custom";

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    setError("");
    try {
      const result = await onTest({
        proxy: form.proxy,
        apiBaseUrl: form.apiBaseUrl,
        proxyMode: form.proxyMode,
      });
      setTestResult({ ok: result.ok, message: result.message });
      if (result.resolution) setResolution(result.resolution);
    } catch (testError) {
      setTestResult({ ok: false, message: getErrorMessage(testError) });
    } finally {
      setTesting(false);
    }
  };

  const detect = async () => {
    setDetecting(true);
    setError("");
    try {
      setResolution(await onDetectProxy());
    } catch (detectError) {
      setError(getErrorMessage(detectError));
    } finally {
      setDetecting(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await onSave({
        proxy: form.proxy.trim(),
        proxyMode: form.proxyMode,
        apiBaseUrl: form.apiBaseUrl.trim(),
        pageSize: form.pageSize,
        preferredAudio: form.preferredAudio,
        autoNext: form.autoNext,
        defaultVolume: form.defaultVolume,
        defaultSpeed: form.defaultSpeed,
        hideNsfw: form.hideNsfw,
        showStatusBar: form.showStatusBar,
        requestTimeout: form.requestTimeout,
      });
      onClose();
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="设置"
      onClose={onClose}
      wide
      footer={
        <div className="modal-footer-row">
          <button type="button" className="btn btn-ghost" onClick={onOpenVSCodeSettings}>
            <ExternalLink size={13} /> VS Code 设置
          </button>
          <div className="footer-spacer" />
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      }
    >
      <div className="settings-section">
        <div className="settings-section-title">网络</div>
        <label className="field">
          <span>代理模式</span>
          <select
            className="select-input"
            value={form.proxyMode}
            onChange={(event) =>
              patch({ proxyMode: event.target.value as AppSettings["proxyMode"] })
            }
          >
            {PROXY_MODE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <small className="field-hint">{modeHint}</small>
        </label>
        <label className="field">
          <span>自定义代理</span>
          <input
            className="text-input"
            value={form.proxy}
            placeholder="socks5://127.0.0.1:7890"
            disabled={!customProxyEnabled}
            onChange={(event) => patch({ proxy: event.target.value })}
          />
          <small className="field-hint">
            支持 http://、https://、socks5://；留空表示不使用自定义代理。自动模式下作为系统代理不可用时的回退。
          </small>
        </label>
        <label className="field">
          <span>API 地址</span>
          <input
            className="text-input"
            value={form.apiBaseUrl}
            onChange={(event) => patch({ apiBaseUrl: event.target.value })}
          />
        </label>
        <div className="test-row">
          <button type="button" className="btn btn-sm" onClick={test} disabled={testing}>
            {testing ? <Loader2 size={13} className="spin" /> : null} 测试连接
          </button>
          <button type="button" className="btn btn-sm" onClick={detect} disabled={detecting}>
            {detecting ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} 检测代理
          </button>
          {testResult && (
            <span className={`test-result ${testResult.ok ? "ok" : "bad"}`}>
              {testResult.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              {testResult.message}
            </span>
          )}
        </div>
        <ProxyStatus resolution={resolution} />
      </div>

      <div className="settings-section">
        <div className="settings-section-title">播放</div>
        <div className="settings-grid">
          <label className="field">
            <span>音源格式</span>
            <select
              className="select-input"
              value={form.preferredAudio}
              onChange={(event) =>
                patch({ preferredAudio: event.target.value as AppSettings["preferredAudio"] })
              }
            >
              <option value="auto">自动</option>
              <option value="mp3">优先 MP3</option>
              <option value="wav">优先 WAV</option>
            </select>
          </label>
          <label className="field">
            <span>每页数量</span>
            <input
              className="text-input"
              type="number"
              min={5}
              max={50}
              value={form.pageSize}
              onChange={(event) => patch({ pageSize: Number(event.target.value) })}
            />
          </label>
          <label className="field">
            <span>默认音量</span>
            <input
              className="text-input"
              type="number"
              min={0}
              max={100}
              value={form.defaultVolume}
              onChange={(event) => patch({ defaultVolume: Number(event.target.value) })}
            />
          </label>
          <label className="field">
            <span>默认速度</span>
            <input
              className="text-input"
              type="number"
              min={0.5}
              max={2}
              step={0.05}
              value={form.defaultSpeed}
              onChange={(event) => patch({ defaultSpeed: Number(event.target.value) })}
            />
          </label>
          <label className="field">
            <span>请求超时（毫秒）</span>
            <input
              className="text-input"
              type="number"
              min={5000}
              step={1000}
              value={form.requestTimeout}
              onChange={(event) => patch({ requestTimeout: Number(event.target.value) })}
            />
          </label>
        </div>
        <label className="check-field">
          <input
            type="checkbox"
            checked={form.autoNext}
            onChange={(event) => patch({ autoNext: event.target.checked })}
          />
          <span>自动播放下一首</span>
        </label>
        <label className="check-field">
          <input
            type="checkbox"
            checked={form.hideNsfw}
            onChange={(event) => patch({ hideNsfw: event.target.checked })}
          />
          <span>在列表中隐藏 R18 作品</span>
        </label>
        <label className="check-field">
          <input
            type="checkbox"
            checked={form.showStatusBar}
            onChange={(event) => patch({ showStatusBar: event.target.checked })}
          />
          <span>显示状态栏播放控制</span>
        </label>
      </div>

      {error && <div className="form-error">{error}</div>}
      <div className="dialog-hint">
        提示：修改音量、速度、循环等播放状态会立即生效并保存在本地。
      </div>
    </Modal>
  );
}

function ProxyStatus({ resolution }: { resolution: ProxyResolution | null }) {
  if (!resolution) {
    return (
      <div className="proxy-status">
        <div className="proxy-status-empty">尚未探测代理。点击「检测代理」查看系统代理状态。</div>
      </div>
    );
  }
  const effective = resolution.effective || "直连";
  return (
    <div className="proxy-status">
      <div className="proxy-status-head">
        <span className="proxy-status-effective">
          当前生效：<b>{effective}</b>
          <span className={`proxy-badge proxy-badge-${resolution.source}`}>
            {sourceLabel(resolution.source)}
          </span>
        </span>
        <span className="proxy-status-time">
          已保存配置 · {resolution.candidates.length} 个候选
        </span>
      </div>
      <ul className="proxy-candidates">
        {resolution.candidates.map((candidate) => (
          <li
            key={`${candidate.kind}:${candidate.url || "direct"}`}
            className={candidate.ok ? "ok" : "bad"}
          >
            <span className="proxy-candidate-origin">{candidate.origin}</span>
            <span className="proxy-candidate-url">{candidateTarget(candidate.url)}</span>
            <span className="proxy-candidate-state">
              {candidate.ok ? `可用 · ${candidate.latency} ms` : candidate.error || "不可用"}
            </span>
          </li>
        ))}
      </ul>
      {resolution.error && <div className="proxy-status-error">{resolution.error}</div>}
    </div>
  );
}
