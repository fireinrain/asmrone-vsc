import type { AppSettings } from "../../../shared/protocol";
import { DEFAULT_SETTINGS, THEME_ACCENTS } from "../../../shared/protocol";
import { getErrorMessage } from "../vscode";

interface SettingsFormProps {
  form: AppSettings;
  patch: (value: Partial<AppSettings>) => void;
}

export function PlaybackSection({ form, patch }: SettingsFormProps) {
  return (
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
  );
}

export function SubtitleAppearanceSection({ form, patch }: SettingsFormProps) {
  return (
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
          onChange={(event) => patch({ subtitleBackgroundOpacity: Number(event.target.value) })}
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
  );
}

export function DlsiteSection({ form, patch }: SettingsFormProps) {
  return (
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
  );
}

interface DownloadSectionProps extends SettingsFormProps {
  onPickDownloadDir: () => Promise<string>;
  onClearCache: () => Promise<void>;
  onError: (message: string) => void;
}

export function DownloadSection({
  form,
  patch,
  onPickDownloadDir,
  onClearCache,
  onError,
}: DownloadSectionProps) {
  return (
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
              onError("");
              try {
                const dir = await onPickDownloadDir();
                if (dir) patch({ downloadDir: dir });
              } catch (pickError) {
                onError(getErrorMessage(pickError));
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
          onError("");
          void onClearCache().catch((cacheError) => onError(getErrorMessage(cacheError)));
        }}
      >
        清空媒体缓存
      </button>
    </div>
  );
}
