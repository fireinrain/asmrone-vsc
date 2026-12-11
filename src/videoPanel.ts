import crypto from "node:crypto";
import * as vscode from "vscode";
import type { MediaServer } from "./mediaServer";

/**
 * A standalone webview panel for video resources. It has its own <video>
 * element and native controls, independent from the sidebar audio player.
 */
export class VideoPanel {
  private panel?: vscode.WebviewPanel;

  constructor(private readonly media: MediaServer) {}

  private ensurePanel(): vscode.WebviewPanel {
    if (this.panel) return this.panel;
    const panel = vscode.window.createWebviewPanel(
      "asmrOne.video",
      "ASMR.ONE 视频",
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    panel.onDidDispose(() => {
      this.panel = undefined;
    });
    this.panel = panel;
    return panel;
  }

  open(remoteUrl: string, title: string): void {
    const panel = this.ensurePanel();
    panel.title = title ? `视频 · ${title}` : "ASMR.ONE 视频";
    panel.webview.html = this.html(this.media.streamUrl(remoteUrl), title);
    panel.reveal(vscode.ViewColumn.Active, false);
  }

  private html(url: string, title: string): string {
    const nonce = crypto.randomBytes(16).toString("hex");
    const safeUrl = url
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;");
    const safeTitle = title
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src http://127.0.0.1:*; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
<style>
  html, body { height: 100%; margin: 0; background: #111; color: #ddd; font-family: var(--vscode-font-family, sans-serif); }
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 14px; box-sizing: border-box; }
  .title { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
  video { max-width: 100%; max-height: 80vh; border-radius: 6px; background: #000; }
  audio { width: min(640px, 100%); }
  .hint { color: #888; font-size: 11px; }
  .error { color: #ff8a8a; font-size: 12px; }
</style>
</head>
<body>
  <div class="title">${safeTitle}</div>
  <video src="${safeUrl}" controls autoplay playsinline></video>
  <div class="hint" id="hint"></div>
  <div class="error" id="error"></div>
  <script nonce="${nonce}">
    const video = document.querySelector("video");
    const hint = document.getElementById("hint");
    video.addEventListener("loadedmetadata", () => {
      if (video.videoWidth > 0) return;
      // Audio-only MP4: swap in a proper audio player.
      const audio = document.createElement("audio");
      audio.src = video.currentSrc || video.src;
      audio.controls = true;
      audio.autoplay = true;
      video.replaceWith(audio);
      hint.textContent = "此文件仅包含音频。";
    });
    video.addEventListener("error", () => {
      document.getElementById("error").textContent = "无法播放此媒体，可能是格式不受支持。";
    });
  </script>
</body>
</html>`;
  }
}
