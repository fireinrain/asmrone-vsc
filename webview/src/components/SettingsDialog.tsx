import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  AppSettings,
  ApiMirrorProbe,
  ProxyResolution,
  ProxySource,
  ProxyTestResult,
} from "../../../shared/protocol";
import { API_MIRRORS, LANGUAGE_NAMES } from "../../../shared/protocol";
import { DEFAULT_SETTINGS } from "../../../shared/protocol";
import { THEME_ACCENTS } from "../../../shared/protocol";
import { LANGUAGE_LABELS } from "../../../shared/i18n";
import { applyBackground } from "../background";
import { getErrorMessage } from "../vscode";
import { BackgroundCropDialog, type CropResult } from "./BackgroundCropDialog";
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
  onPickDownloadDir: () => Promise<string>;
  onPickBackgroundImage: () => Promise<{ file: string; url: string } | null>;
  onProbeMirrors: () => Promise<ApiMirrorProbe[]>;
  onListBuiltins: () => Promise<Array<{ name: string; url: string }>>;
  onClearCache: () => Promise<void>;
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

const THEME_OPTIONS: Array<{ value: AppSettings["theme"]; label: string; color: string }> = [
  { value: "red", label: "绯红", color: "#e5484d" },
  { value: "blue", label: "靛蓝", color: "#4f8cff" },
  { value: "green", label: "松绿", color: "#3fb27f" },
  { value: "purple", label: "紫罗兰", color: "#a06bff" },
  { value: "amber", label: "琥珀", color: "#e0a458" },
  { value: "pink", label: "樱粉", color: "#f06aa8" },
  { value: "teal", label: "青碧", color: "#2fb8c0" },
];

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
  onPickDownloadDir,
  onPickBackgroundImage,
  onProbeMirrors,
  onListBuiltins,
  onClearCache,
  onOpenVSCodeSettings,
}: SettingsDialogProps) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [resolution, setResolution] = useState<ProxyResolution | null>(proxyResolution);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState("");
  const [crop, setCrop] = useState<{ url: string } | null>(null);
  const [mirrorProbes, setMirrorProbes] = useState<ApiMirrorProbe[] | null>(null);
  const [probing, setProbing] = useState(false);
  const [builtins, setBuiltins] = useState<Array<{ name: string; url: string }>>([]);
  const [builtinsLoaded, setBuiltinsLoaded] = useState(false);

  useEffect(() => {
    if (form.backgroundType !== "image" || builtinsLoaded) return;
    setBuiltinsLoaded(true);
    onListBuiltins()
      .then((list) => setBuiltins(Array.isArray(list) ? list : []))
      .catch(() => setBuiltins([]));
  }, [form.backgroundType, builtinsLoaded, onListBuiltins]);

  // Live preview while editing, restored to the saved values on close.
  useEffect(() => {
    applyBackground(form);
  }, [
    form.backgroundType,
    form.backgroundColor,
    form.backgroundImageUrl,
    form.backgroundOpacity,
    form.backgroundFit,
    form.backgroundPositionX,
    form.backgroundPositionY,
    form.backgroundZoom,
  ]);

  useEffect(() => {
    return () => applyBackground(settings);
  }, [settings]);

  useEffect(() => {
    setResolution(proxyResolution);
  }, [proxyResolution]);

  const patch = (value: Partial<AppSettings>) =>
    setForm((previous) => ({ ...previous, ...value }));

  const modeHint =
    PROXY_MODE_OPTIONS.find((option) => option.value === form.proxyMode)?.hint || "";
  const customProxyEnabled =
    form.proxyMode === "auto" || form.proxyMode === "custom" || form.forceCustomProxy;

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

  const pickImage = async () => {
    setError("");
    try {
      const picked = await onPickBackgroundImage();
      if (picked) {
        patch({ backgroundImage: picked.file, backgroundImageUrl: picked.url });
        if (picked.url) setCrop({ url: picked.url });
      }
    } catch (pickError) {
      setError(getErrorMessage(pickError));
    }
  };

  const applyCrop = (result: CropResult) => {
    patch({
      backgroundZoom: result.zoom,
      backgroundPositionX: result.x,
      backgroundPositionY: result.y,
    });
    setCrop(null);
  };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await onSave({
        proxy: form.proxy.trim(),
        forceCustomProxy: form.forceCustomProxy,
        proxyMode: form.proxyMode,
        apiMirror: form.apiMirror,
        apiBaseUrl: form.apiBaseUrl.trim(),
        pageSize: form.pageSize,
        preferredAudio: form.preferredAudio,
        preferSoundEffect: form.preferSoundEffect,
        autoNext: form.autoNext,
        defaultVolume: form.defaultVolume,
        defaultSpeed: form.defaultSpeed,
        hideNsfw: form.hideNsfw,
        showStatusBar: form.showStatusBar,
        subtitleStatusBar: form.subtitleStatusBar,
        subtitleColor: form.subtitleColor,
        subtitleHighlightColor: form.subtitleHighlightColor,
        subtitleFontSize: form.subtitleFontSize,
        subtitleTextOpacity: form.subtitleTextOpacity,
        subtitleBackgroundOpacity: form.subtitleBackgroundOpacity,
        subtitleBackgroundSync: form.subtitleBackgroundSync,
        downloadDir: form.downloadDir.trim(),
        downloadPreference: form.downloadPreference,
        downloadLimit: form.downloadLimit.trim(),
        cacheLimit: form.cacheLimit.trim(),
        theme: form.theme,
        language: form.language,
        dlsiteReviews: form.dlsiteReviews,
        dlsiteTranslate: form.dlsiteTranslate,
        dlsiteTranslateMode: form.dlsiteTranslateMode,
        backgroundType: form.backgroundType,
        backgroundColor: form.backgroundColor,
        backgroundImage: form.backgroundImage,
        backgroundOpacity: form.backgroundOpacity,
        backgroundFit: form.backgroundFit,
        backgroundPositionX: form.backgroundPositionX,
        backgroundPositionY: form.backgroundPositionY,
        backgroundZoom: form.backgroundZoom,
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
    <>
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
          <div className="field">
            <div className="field-head">
              <span>自定义代理</span>
              <label className="inline-check" title="即使检测到系统代理也强制使用自定义代理">
                <input
                  type="checkbox"
                  checked={form.forceCustomProxy}
                  onChange={(event) => patch({ forceCustomProxy: event.target.checked })}
                />
                <span>强制使用</span>
              </label>
            </div>
            <input
              className="text-input"
              value={form.proxy}
              placeholder="socks5://127.0.0.1:7890"
              disabled={!customProxyEnabled}
              onChange={(event) => patch({ proxy: event.target.value })}
            />
            <small className="field-hint">
              支持
              http://、https://、socks5://；留空表示不使用自定义代理。自动模式下作为系统代理不可用时的回退。
            </small>
          </div>
          <label className="field">
            <span>API 节点</span>
            <select
              className="select-input"
              value={form.apiMirror}
              onChange={(event) => {
                const apiMirror = event.target.value as AppSettings["apiMirror"];
                const mirror = API_MIRRORS.find((entry) => entry.id === apiMirror);
                patch({ apiMirror, apiBaseUrl: mirror ? mirror.url : form.apiBaseUrl });
              }}
            >
              <option value="auto">自动（延迟最低）</option>
              {API_MIRRORS.map((mirror) => (
                <option key={mirror.id} value={mirror.id}>
                  {mirror.label} · {mirror.url}
                </option>
              ))}
              <option value="custom">自定义</option>
            </select>
          </label>
          <label className="field">
            <span>API 地址</span>
            <input
              className="text-input"
              value={form.apiBaseUrl}
              readOnly={form.apiMirror !== "custom"}
              onChange={(event) => patch({ apiBaseUrl: event.target.value })}
            />
            {form.apiMirror !== "custom" && (
              <small className="field-hint">由上方节点决定；选择「自定义」后可编辑。</small>
            )}
          </label>
          <div className="test-row">
            <button
              type="button"
              className="btn btn-sm"
              disabled={probing}
              onClick={() => {
                setProbing(true);
                setError("");
                onProbeMirrors()
                  .then((results) => setMirrorProbes(results))
                  .catch((probeError) => setError(getErrorMessage(probeError)))
                  .finally(() => setProbing(false));
              }}
            >
              {probing ? <Loader2 size={13} className="spin" /> : null} 检测节点延迟
            </button>
            {mirrorProbes && (
              <div className="mirror-probes">
                {mirrorProbes.map((probe) => (
                  <span
                    key={probe.id}
                    className={`mirror-probe${probe.ok ? " ok" : " bad"}`}
                    title={probe.error || probe.url}
                  >
                    {probe.label}: {probe.ok ? `${probe.latency} ms` : "不可用"}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="test-row">
            <button type="button" className="btn btn-sm" onClick={test} disabled={testing}>
              {testing ? <Loader2 size={13} className="spin" /> : null} 测试连接
            </button>
            <button type="button" className="btn btn-sm" onClick={detect} disabled={detecting}>
              {detecting ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}{" "}
              检测代理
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
          <div className="settings-section-title">外观</div>
          <label className="field">
            <span>语言</span>
            <select
              className="select-input"
              value={form.language}
              onChange={(event) =>
                patch({ language: event.target.value as AppSettings["language"] })
              }
            >
              {LANGUAGE_NAMES.map((name) => (
                <option key={name} value={name}>
                  {LANGUAGE_LABELS[name]}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>主题</span>
            <div className="theme-swatches">
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`theme-swatch${form.theme === option.value ? " active" : ""}`}
                  style={{ background: option.color }}
                  title={option.label}
                  onClick={() => patch({ theme: option.value })}
                  aria-label={option.label}
                />
              ))}
            </div>
          </div>
          <label className="field">
            <span>播放器背景</span>
            <select
              className="select-input"
              value={form.backgroundType}
              onChange={(event) =>
                patch({
                  backgroundType: event.target.value as AppSettings["backgroundType"],
                })
              }
            >
              <option value="none">默认</option>
              <option value="color">纯色</option>
              <option value="image">图片</option>
            </select>
          </label>
          {form.backgroundType === "color" && (
            <label className="field">
              <span>背景颜色</span>
              <div className="input-with-button">
                <input
                  type="color"
                  className="color-input"
                  value={form.backgroundColor}
                  onChange={(event) => patch({ backgroundColor: event.target.value })}
                />
                <input
                  className="text-input"
                  value={form.backgroundColor}
                  onChange={(event) => patch({ backgroundColor: event.target.value })}
                />
              </div>
            </label>
          )}
          {form.backgroundType === "image" && (
            <div className="field">
              <span>背景图片</span>
              <div className="input-with-button">
                <input
                  className="text-input"
                  value={form.backgroundImage}
                  readOnly
                  placeholder="选择一张图片"
                  title={form.backgroundImage}
                />
                <button type="button" className="btn btn-sm" onClick={() => void pickImage()}>
                  选择
                </button>
              </div>
              {form.backgroundImage && (
                <small className="field-hint">{form.backgroundImage}</small>
              )}
              {builtins.length > 0 && (
                <div className="field">
                  <span>
                    内置背景
                    <span className="field-note">（切换内置需再次点击调整图片位置生效）</span>
                  </span>
                  <div className="builtin-grid">
                    {builtins.map((item) => (
                      <button
                        key={item.name}
                        type="button"
                        className={`builtin-thumb${
                          form.backgroundImage === `builtin:${item.name}` ? " active" : ""
                        }`}
                        style={{ backgroundImage: `url("${item.url}")` }}
                        title={item.name}
                        onClick={() =>
                          patch({
                            backgroundImage: `builtin:${item.name}`,
                            backgroundImageUrl: item.url,
                          })
                        }
                        aria-label={item.name}
                      />
                    ))}
                  </div>
                </div>
              )}
              <label className="field">
                <span>填充方式</span>
                <select
                  className="select-input"
                  value={form.backgroundFit}
                  onChange={(event) =>
                    patch({
                      backgroundFit: event.target.value as AppSettings["backgroundFit"],
                    })
                  }
                >
                  <option value="cover">铺满并裁剪</option>
                  <option value="contain">完整显示</option>
                  <option value="stretch">拉伸铺满</option>
                </select>
              </label>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  if (form.backgroundImageUrl) {
                    setCrop({ url: form.backgroundImageUrl });
                  } else {
                    setError("请先选择背景图片。");
                  }
                }}
              >
                调整图片位置 / 缩放
              </button>
            </div>
          )}
          {form.backgroundType !== "none" && (
            <label className="field">
              <span>背景透明度：{form.backgroundOpacity}%</span>
              <input
                type="range"
                className="range"
                min={0}
                max={100}
                value={form.backgroundOpacity}
                onChange={(event) => patch({ backgroundOpacity: Number(event.target.value) })}
              />
            </label>
          )}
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
                <option value="auto">
                  自动（mp3 &gt; flac &gt; wav &gt; opus &gt; m4a &gt; aac）
                </option>
                <option value="mp3">优先 MP3</option>
                <option value="flac">优先 FLAC</option>
                <option value="wav">优先 WAV</option>
                <option value="opus">优先 OPUS</option>
                <option value="m4a">优先 M4A</option>
                <option value="aac">优先 AAC</option>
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
              checked={form.preferSoundEffect}
              onChange={(event) => patch({ preferSoundEffect: event.target.checked })}
            />
            <span>优先进入包含效果音的音源文件夹</span>
          </label>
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
          <label className="check-field">
            <input
              type="checkbox"
              checked={form.subtitleStatusBar}
              onChange={(event) => patch({ subtitleStatusBar: event.target.checked })}
            />
            <span>在状态栏同步显示字幕</span>
          </label>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">字幕弹窗外观</div>
          <div className="settings-grid">
            <label className="field">
              <span>文字颜色</span>
              <div className="input-with-button">
                <input
                  type="color"
                  className="color-input"
                  value={form.subtitleColor}
                  onChange={(event) => patch({ subtitleColor: event.target.value })}
                />
                <input
                  className="text-input"
                  value={form.subtitleColor}
                  onChange={(event) => patch({ subtitleColor: event.target.value })}
                />
              </div>
            </label>
            <label className="field">
              <span>文字大小</span>
              <input
                className="text-input"
                type="number"
                min={8}
                max={24}
                value={form.subtitleFontSize}
                onChange={(event) => patch({ subtitleFontSize: Number(event.target.value) })}
              />
            </label>
          </div>
          <label className="field">
            <span>高亮颜色</span>
            <div className="input-with-button">
              <input
                type="color"
                className="color-input"
                value={form.subtitleHighlightColor || THEME_ACCENTS[form.theme]}
                onChange={(event) => patch({ subtitleHighlightColor: event.target.value })}
              />
              <input
                className="text-input"
                value={form.subtitleHighlightColor}
                placeholder="跟随主题"
                onChange={(event) => patch({ subtitleHighlightColor: event.target.value })}
              />
            </div>
          </label>
          <div className="field-hint">仅影响字幕弹窗，不影响编辑器底部状态栏的字幕大小。</div>
          <label className="field">
            <span>文字透明度：{form.subtitleTextOpacity}%</span>
            <input
              type="range"
              className="range"
              min={0}
              max={100}
              value={form.subtitleTextOpacity}
              onChange={(event) => patch({ subtitleTextOpacity: Number(event.target.value) })}
            />
          </label>
          <label className="field">
            <span>弹窗背景透明度：{form.subtitleBackgroundOpacity}%</span>
            <input
              type="range"
              className="range"
              min={0}
              max={100}
              disabled={form.subtitleBackgroundSync}
              value={
                form.subtitleBackgroundSync
                  ? form.backgroundOpacity
                  : form.subtitleBackgroundOpacity
              }
              onChange={(event) =>
                patch({ subtitleBackgroundOpacity: Number(event.target.value) })
              }
            />
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={form.subtitleBackgroundSync}
              onChange={(event) => patch({ subtitleBackgroundSync: event.target.checked })}
            />
            <span>同步全局背景透明度</span>
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              patch({
                subtitleColor: DEFAULT_SETTINGS.subtitleColor,
                subtitleHighlightColor: DEFAULT_SETTINGS.subtitleHighlightColor,
                subtitleFontSize: DEFAULT_SETTINGS.subtitleFontSize,
                subtitleTextOpacity: DEFAULT_SETTINGS.subtitleTextOpacity,
                subtitleBackgroundOpacity: DEFAULT_SETTINGS.subtitleBackgroundOpacity,
                subtitleBackgroundSync: DEFAULT_SETTINGS.subtitleBackgroundSync,
              })
            }
          >
            恢复默认
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">DLsite 评论</div>
          <label className="check-field">
            <input
              type="checkbox"
              checked={form.dlsiteReviews}
              onChange={(event) => patch({ dlsiteReviews: event.target.checked })}
            />
            <span>开启 DLsite 评论获取</span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={form.dlsiteTranslate}
              disabled={!form.dlsiteReviews}
              onChange={(event) => patch({ dlsiteTranslate: event.target.checked })}
            />
            <span>开启评论翻译</span>
          </label>
          <label className="field">
            <span>翻译模式</span>
            <select
              className="select-input"
              value={form.dlsiteTranslateMode}
              disabled={!form.dlsiteReviews || !form.dlsiteTranslate}
              onChange={(event) =>
                patch({
                  dlsiteTranslateMode: event.target.value as AppSettings["dlsiteTranslateMode"],
                })
              }
            >
              <option value="auto">自动（使用界面语言）</option>
              <option value="manual">手动</option>
            </select>
          </label>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">下载与本地</div>
          <label className="field">
            <span>下载目录</span>
            <div className="input-with-button">
              <input
                className="text-input"
                value={form.downloadDir}
                placeholder="留空则第一次下载时选择"
                onChange={(event) => patch({ downloadDir: event.target.value })}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  setError("");
                  try {
                    const dir = await onPickDownloadDir();
                    if (dir) patch({ downloadDir: dir });
                  } catch (pickError) {
                    setError(getErrorMessage(pickError));
                  }
                }}
              >
                选择
              </button>
            </div>
            <small className="field-hint">
              作品的全部媒体文件会保存到该目录；第一次下载时若为空会弹出系统目录选择框。
            </small>
          </label>
          <label className="field">
            <span>下载偏好</span>
            <select
              className="select-input"
              value={form.downloadPreference}
              onChange={(event) =>
                patch({
                  downloadPreference: event.target.value as AppSettings["downloadPreference"],
                })
              }
            >
              <option value="all">全部资源</option>
              <option value="displayed">详情页展示的全部资源</option>
              <option value="default">默认(非音频标签 + 默认音频格式)</option>
            </select>
            <small className="field-hint">
              默认会下载字幕、图片、其他资源,以及默认选中音频格式下的全部音轨。
            </small>
          </label>
          <label className="field">
            <span>下载存储上限</span>
            <input
              className="text-input"
              value={form.downloadLimit}
              placeholder="10GB"
              onChange={(event) => patch({ downloadLimit: event.target.value })}
            />
            <small className="field-hint">
              支持 B / KB / MB / GB / TB，默认 10GB；不能超过下载目录所在磁盘的可用空间。
            </small>
          </label>
          <label className="field">
            <span>媒体缓存上限</span>
            <input
              className="text-input"
              value={form.cacheLimit}
              placeholder="2GB"
              onChange={(event) => patch({ cacheLimit: event.target.value })}
            />
            <small className="field-hint">
              缓存位于系统缓存目录，超出上限时按 LRU 淘汰旧音频缓存。
            </small>
          </label>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setError("");
              void onClearCache().catch((cacheError) => setError(getErrorMessage(cacheError)));
            }}
          >
            清空媒体缓存
          </button>
        </div>

        {error && <div className="form-error">{error}</div>}
        <div className="dialog-hint">
          提示：修改音量、速度、循环等播放状态会立即生效并保存在本地。
        </div>
      </Modal>
      {crop && (
        <BackgroundCropDialog
          imageUrl={crop.url}
          initial={{
            zoom: form.backgroundZoom,
            x: form.backgroundPositionX,
            y: form.backgroundPositionY,
          }}
          onClose={() => setCrop(null)}
          onConfirm={applyCrop}
        />
      )}
    </>
  );
}

function ProxyStatus({ resolution }: { resolution: ProxyResolution | null }) {
  if (!resolution) {
    return (
      <div className="proxy-status">
        <div className="proxy-status-empty">
          尚未探测代理。点击「检测代理」查看系统代理状态。
        </div>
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
