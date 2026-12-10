import * as vscode from "vscode";
import type { PlayerState } from "../shared/protocol";
import { formatDuration } from "./convert";
import type { Store } from "./store";

export class StatusBar {
  private readonly previous = this.create(-128);
  private readonly play = this.create(-129);
  private readonly next = this.create(-130);
  private readonly repeat = this.create(-131);
  private readonly shuffle = this.create(-132);
  private readonly favorite = this.create(-133);
  private readonly volume = this.create(-134);
  private readonly speed = this.create(-135);
  private readonly title = this.create(-136);
  private state?: PlayerState;
  private visible = true;

  private create(priority: number): vscode.StatusBarItem {
    return vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      priority,
    );
  }

  constructor(
    private readonly store: Store,
    private readonly openPlayer: () => void,
  ) {
    this.previous.text = "$(chevron-left)";
    this.previous.tooltip = "上一首";
    this.previous.command = "asmrOne.previous";
    this.play.text = "$(play)";
    this.play.tooltip = "播放 / 暂停";
    this.play.command = "asmrOne.togglePlay";
    this.next.text = "$(chevron-right)";
    this.next.tooltip = "下一首";
    this.next.command = "asmrOne.next";
    this.repeat.text = "$(sync-ignored)";
    this.repeat.tooltip = "循环：关闭";
    this.repeat.command = "asmrOne.toggleRepeat";
    this.shuffle.text = "$(arrow-swap)";
    this.shuffle.tooltip = "随机播放：关闭";
    this.shuffle.command = "asmrOne.toggleShuffle";
    this.favorite.text = "$(heart)";
    this.favorite.tooltip = "收藏当前作品";
    this.favorite.command = "asmrOne.toggleFavorite";
    this.volume.text = "$(unmute)";
    this.volume.tooltip = "音量";
    this.volume.command = "asmrOne.volume";
    this.speed.text = "$(dashboard)";
    this.speed.tooltip = "播放速度";
    this.speed.command = "asmrOne.speed";
    this.title.text = "$(music) ASMR.ONE";
    this.title.tooltip = "打开 ASMR.ONE 播放器";
    this.title.command = "asmrOne.openPlayer";
    this.title.show();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.hideAll();
    else this.update(this.state);
  }

  update(state?: PlayerState): void {
    if (state) this.state = state;
    if (!this.visible) return;
    const current = this.state?.current;
    if (!current) {
      this.hideAll();
      this.title.text = "$(music) ASMR.ONE";
      this.title.tooltip = "打开 ASMR.ONE 播放器";
      this.title.show();
      return;
    }
    this.showAll();
    this.previous.show();
    this.play.text = this.state?.playing ? "$(debug-pause)" : "$(play)";
    this.play.tooltip = this.state?.playing ? "暂停" : "播放";
    this.next.show();
    const repeat = this.state?.repeat || "off";
    this.repeat.text =
      repeat === "off" ? "$(sync-ignored)" : repeat === "one" ? "$(sync)" : "$(sync)";
    this.repeat.tooltip =
      repeat === "off" ? "循环：关闭" : repeat === "one" ? "循环：单曲" : "循环：列表";
    this.shuffle.tooltip = this.state?.shuffle ? "随机播放：开启" : "随机播放：关闭";
    this.favorite.text = this.store.isFavorite(current.workId) ? "$(heart-filled)" : "$(heart)";
    this.favorite.tooltip = this.store.isFavorite(current.workId)
      ? "取消收藏当前作品"
      : "收藏当前作品";
    const volume = this.state?.volume ?? 80;
    this.volume.text = volume <= 0 ? "$(mute)" : "$(unmute)";
    this.volume.tooltip = `音量：${volume}%`;
    this.speed.tooltip = `播放速度：${(this.state?.speed ?? 1).toFixed(2)}x`;
    const label = `${current.workTitle} · ${current.trackTitle}`;
    this.title.text = truncate(label, 52);
    const pos = this.state ? `${formatDuration(this.state.position)} / ${formatDuration(this.state.duration)}` : "";
    const md = new vscode.MarkdownString();
    md.isTrusted = true;
    md.supportHtml = true;
    md.appendMarkdown(`**${escapeMd(current.workTitle)}**\n\n`);
    md.appendMarkdown(`${escapeMd(current.trackTitle)}  \n`);
    md.appendMarkdown(`${pos}${this.state?.playing ? " · 正在播放" : " · 已暂停"}  \n\n`);
    if (current.coverUrl) {
      md.appendMarkdown(`![cover](${current.coverUrl}|width=180)\n\n`);
    }
    md.appendMarkdown(
      `[上一首](command:asmrOne.previous) · [播放/暂停](command:asmrOne.togglePlay) · [下一首](command:asmrOne.next) · [打开播放器](command:asmrOne.openPlayer)`,
    );
    this.title.tooltip = md;
  }

  private showAll(): void {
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

  private hideAll(): void {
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
      item.dispose();
    }
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function escapeMd(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!]/g, "\\$&");
}
