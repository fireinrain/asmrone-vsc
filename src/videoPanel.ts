import crypto from "node:crypto";
import * as vscode from "vscode";
import type { MediaServer } from "./mediaServer";

/**
 * A standalone webview panel for video resources. It has its own <video>
 * element and native controls, independent from the sidebar audio player.
 */
export class VideoPanel {
  private panel?: vscode.WebviewPanel;
  private currentRemoteUrl = "";

  constructor(private readonly media: MediaServer) {}

  private ensurePanel(): vscode.WebviewPanel {
    if (this.panel) return this.panel;
    const panel = vscode.window.createWebviewPanel(
      "asmrOne.video",
      "ASMR.ONE 视频",
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    panel.webview.onDidReceiveMessage((message: unknown) => {
      const type = (message as { type?: string } | undefined)?.type;
      if (type === "openExternal" && this.currentRemoteUrl) {
        void vscode.env.openExternal(vscode.Uri.parse(this.currentRemoteUrl));
      }
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
    });
    this.panel = panel;
    return panel;
  }

  open(remoteUrl: string, title: string): void {
    const panel = this.ensurePanel();
    this.currentRemoteUrl = remoteUrl;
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
  video { max-width: 100%; max-height: 76vh; border-radius: 6px; background: #000; }
  audio { width: min(640px, 100%); }
  .hint, .error { text-align: center; font-size: 11px; }
  .hint { color: #888; }
  .error { color: #ff8a8a; }
  .actions { display: flex; gap: 8px; }
  button { padding: 4px 10px; border: 1px solid #444; border-radius: 4px; background: #1e1e1e; color: #ccc; font-size: 11px; cursor: pointer; }
  button:hover { border-color: #888; color: #fff; }
</style>
</head>
<body>
  <div class="title">${safeTitle}</div>
  <video src="${safeUrl}" controls playsinline></video>
  <div class="hint" id="hint"></div>
  <div class="error" id="error"></div>
  <div class="actions">
    <button id="open" type="button">在浏览器中打开</button>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const video = document.querySelector("video");
    const hint = document.getElementById("hint");
    const error = document.getElementById("error");
    video.volume = 1;
    video.muted = false;

    document.getElementById("open").addEventListener("click", () => {
      vscode.postMessage({ type: "openExternal" });
    });

    video.play().catch(() => {
      hint.textContent = "浏览器阻止了自动播放，请点击播放按钮。";
    });

    video.addEventListener("loadedmetadata", () => {
      if (video.videoWidth > 0) return;
      // Audio-only MP4: swap in a proper audio player.
      const audio = document.createElement("audio");
      audio.src = video.currentSrc || video.src;
      audio.controls = true;
      audio.volume = 1;
      video.replaceWith(audio);
      hint.textContent = "此文件仅包含音频。";
      void audio.play().catch(() => {});
    });

    video.addEventListener("error", () => {
      const code = video.error ? video.error.code : "?";
      error.textContent = "无法播放此媒体（错误码 " + code + "），可尝试在浏览器中打开。";
    });

    // Chromium exposes decoded audio bytes; 0 while playing means no audio
    // track was decoded (unsupported codec or silent file).
    setTimeout(() => {
      if (!video.paused && video.webkitAudioDecodedByteCount === 0) {
        hint.textContent = "正在播放，但没有解码到音频数据（可能是不支持的音频编码）。";
      }
    }, 5000);
  </script>
</body>
</html>`;
  }
}
