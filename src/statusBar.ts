import * as vscode from "vscode";
import type { PlayerState } from "../shared/protocol";
import { t } from "../shared/i18n";
import { formatDuration } from "./convert";

export class StatusBar {
  private readonly brand = this.create(-120);
  private readonly previous = this.create(-128);
  private readonly play = this.create(-129);
  private readonly next = this.create(-130);
  private readonly repeat = this.create(-131);
  private readonly shuffle = this.create(-132);
  private readonly favorite = this.create(-133);
  private readonly volume = this.create(-134);
  private readonly speed = this.create(-135);
  private readonly title = this.create(-136);
  private readonly subtitle = this.create(-137);
  private state?: PlayerState;
  private controlsVisible = true;
  private subtitleText = "";
  private subtitleEnabled = true;
  private lastTrackKey = "";
  private titleLabel = "";

  private create(priority: number): vscode.StatusBarItem {
    return vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      priority,
    );
  }

  constructor(
    private readonly isFavorite: (workId: number) => boolean,
    private readonly openPlayer: () => void,
  ) {
    this.previous.text = "$(chevron-left)";    this.previous.tooltip = t("上一首");
    this.previous.command = "asmrOne.previous";
    this.play.text = "$(play)";
    this.play.tooltip = t("播放 / 暂停");
    this.play.command = "asmrOne.togglePlay";
    this.next.text = "$(chevron-right)";
    this.next.tooltip = t("下一首");
    this.next.command = "asmrOne.next";
    this.repeat.text = "$(sync-ignored)";
    this.repeat.tooltip = t("循环：关闭");
    this.repeat.command = "asmrOne.toggleRepeat";
    this.shuffle.text = "$(arrow-swap)";
    this.shuffle.tooltip = t("随机播放：关闭");
    this.shuffle.command = "asmrOne.toggleShuffle";
    this.favorite.text = "$(heart)";
    this.favorite.tooltip = t("收藏当前作品");
    this.favorite.command = "asmrOne.toggleFavorite";
    this.volume.text = "$(unmute)";
    this.volume.tooltip = t("音量");
    this.volume.command = "asmrOne.volume";
    this.speed.text = "$(dashboard)";
    this.speed.tooltip = t("播放速度");
    this.speed.command = "asmrOne.speed";
    this.title.text = "$(music) ASMR.ONE";
    this.title.tooltip = t("打开 ASMR.ONE 播放器");
    this.title.command = "asmrOne.openPlayer";
    this.subtitle.tooltip = t("当前字幕");
    this.subtitle.command = "asmrOne.openPlayer";
    this.brand.text = "$(music) ASMR.ONE";
    this.brand.tooltip = "显示 / 隐藏 ASMR.ONE 播放器";
    this.brand.command = "asmrOne.togglePlayer";
    this.brand.show();
    this.title.show();
  }

  /** Playback controls are independent from the subtitle mirror. */
  setControlsVisible(visible: boolean): void {
    this.controlsVisible = visible;
    if (!visible) this.hideControls();
    this.update(this.state);
  }

  update(state?: PlayerState): void {
    if (state) {
      const trackKey = state.current?.key || "";
      if (trackKey !== this.lastTrackKey) {
        this.lastTrackKey = trackKey;
        this.subtitleText = "";
      }
      this.state = state;
    }
    const current = this.state?.current;
    if (!current) {
      this.hideControls();
      this.subtitle.hide();
      return;
    }

    if (this.controlsVisible) {
      this.showControls();
      this.previous.show();
      this.play.text = this.state?.playing ? "$(debug-pause)" : "$(play)";
      this.play.tooltip = this.state?.playing ? t("暂停") : t("播放");
      this.next.show();
      const repeat = this.state?.repeat || "off";
      this.repeat.text =
        repeat === "off" ? "$(sync-ignored)" : repeat === "one" ? "$(sync)" : "$(sync)";
      this.repeat.tooltip =
        repeat === "off" ? t("循环：关闭") : repeat === "one" ? t("循环：单曲") : t("循环：列表");
      this.shuffle.text = this.state?.shuffle
        ? "$(arrow-swap)"
        : "$(arrow-swap)$(circle-slash)";
      this.shuffle.tooltip = this.state?.shuffle ? t("随机播放：开启") : t("随机播放：关闭");
      this.favorite.text = this.isFavorite(current.workId) ? "$(heart-filled)" : "$(heart)";
      this.favorite.tooltip = this.isFavorite(current.workId)
        ? t("查看 / 修改收藏")
        : t("收藏当前作品");
      const volume = this.state?.volume ?? 80;
      this.volume.text = volume <= 0 ? "$(mute)" : "$(unmute)";
      this.volume.tooltip = `${t("音量")}：${volume}%`;
      this.speed.tooltip = `${t("播放速度")}：${(this.state?.speed ?? 1).toFixed(2)}x`;
      const label = `${current.workTitle} · ${current.trackTitle}`;
      this.titleLabel = label;
      this.renderTitle();
      const pos = this.state
        ? `${formatDuration(this.state.position)} / ${formatDuration(this.state.duration)}`
        : "";
      const md = new vscode.MarkdownString();
      md.isTrusted = true;
      md.supportHtml = true;
      md.appendMarkdown(`**${escapeMd(current.workTitle)}**\n\n`);
      md.appendMarkdown(`${escapeMd(current.trackTitle)}  \n`);
      md.appendMarkdown(
        `${pos}${this.state?.playing ? ` · ${t("正在播放")}` : ` · ${t("已暂停")}`}  \n\n`,
      );
      if (current.coverUrl) {
        md.appendMarkdown(`![cover](${current.coverUrl}|width=180)\n\n`);
      }
      md.appendMarkdown(
        `[${t("上一首")}](command:asmrOne.previous) · [${t("播放 / 暂停")}](command:asmrOne.togglePlay) · [${t("下一首")}](command:asmrOne.next) · [${t("打开 ASMR.ONE 播放器")}](command:asmrOne.openPlayer)`,
      );
      this.title.tooltip = md;
    } else {
      this.hideControls();
    }
    this.renderSubtitle();
  }

  setSubtitleEnabled(enabled: boolean): void {
    this.subtitleEnabled = enabled;
    this.renderTitle();
    this.renderSubtitle();
  }

  setSubtitleText(text: string): void {
    this.subtitleText = (text || "").replace(/\s+/g, " ").trim();
    this.renderTitle();
    this.renderSubtitle();
  }

  /** The title shrinks to one quarter while the subtitle mirror is enabled. */
  private renderTitle(): void {
    if (!this.state?.current || !this.controlsVisible) return;
    // Keep the title at a fixed length for as long as the setting is on, so it
    // does not alternate between long (subtitle gap) and short (subtitle line).
    const compact = this.subtitleEnabled;
    this.title.text = truncate(this.titleLabel, compact ? TITLE_COMPACT_MAX : TITLE_MAX);
  }

  private renderSubtitle(): void {
    if (!this.subtitleEnabled) {
      this.subtitle.hide();
      return;
    }
    // The icon stays visible at all times; only the text after it changes.
    const max = this.controlsVisible ? SUBTITLE_MAX : SUBTITLE_FULL_MAX;
    const text = this.subtitleText ? ` ${truncate(this.subtitleText, max)}` : "";
    this.subtitle.text = `$(comment-discussion)${text}`;
    this.subtitle.tooltip = this.subtitleText || t("当前字幕");
    this.subtitle.show();
  }

  private showControls(): void {
    for (const item of [
      this.previous,
      this.play,
      this.next,
      this.repeat,
      this.shuffle,
      this.favorite,
      this.volume,
      this.speed,
      this.title,
    ]) {
      item.show();
    }
  }

  private hideControls(): void {
    for (const item of [
      this.previous,
      this.play,
      this.next,
      this.repeat,
      this.shuffle,
      this.favorite,
      this.volume,
      this.speed,
      this.title,
    ]) {
      item.hide();
    }
  }

  dispose(): void {
    for (const item of [
      this.brand,
      this.previous,
      this.play,
      this.next,
      this.repeat,
      this.shuffle,
      this.favorite,
      this.volume,
      this.speed,
      this.title,
      this.subtitle,
    ]) {
      item.dispose();
    }
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Status-bar text budget: normally the title owns all of it. When subtitles
// are mirrored alongside the controls, the title keeps one quarter and the
// subtitle gets three quarters; a subtitle shown alone gets the full width.
const TITLE_MAX = 52;
const TITLE_COMPACT_MAX = Math.max(8, Math.round(TITLE_MAX / 4));
const SUBTITLE_MAX = Math.max(12, Math.round((TITLE_MAX * 3) / 4));
const SUBTITLE_FULL_MAX = 84;

function escapeMd(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!]/g, "\\$&");
}
