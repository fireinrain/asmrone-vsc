import * as vscode from "vscode";
import type { MediaServer } from "./mediaServer";

/**
 * A standalone webview panel for video resources. It uses Plyr for the
 * controls and has its own media element, independent from the sidebar audio
 * player.
 */
export class VideoPanel {
  private panel?: vscode.WebviewPanel;

  constructor(
    private readonly media: MediaServer,
    private readonly extensionUri: vscode.Uri,
  ) {}

  private ensurePanel(): vscode.WebviewPanel {
    if (this.panel) return this.panel;
    const panel = vscode.window.createWebviewPanel(
      "asmrOne.video",
      "ASMR.ONE 视频",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
      },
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
    const webview = panel.webview;
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "dist", "videoPanel.js"),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "dist", "videoPanel.css"),
    );
    panel.webview.html = this.html(
      this.media.streamUrl(remoteUrl),
      title,
      scriptUri.toString(),
      styleUri.toString(),
      webview.cspSource,
    );
    panel.reveal(vscode.ViewColumn.Active, false);
  }

  private html(
    url: string,
    title: string,
    scriptUri: string,
    styleUri: string,
    cspSource: string,
  ): string {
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src http://127.0.0.1:*; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource}; img-src ${cspSource} data:; font-src ${cspSource} data:;" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="${styleUri}" />
<style>
  html, body { height: 100%; margin: 0; background: #111; color: #ddd; font-family: var(--vscode-font-family, sans-serif); }
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 14px; box-sizing: border-box; }
  .title { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
  .stage { width: min(1100px, 100%); }
  video { width: 100%; max-height: 76vh; border-radius: 6px; background: #000; }
  .hint, .error { min-height: 14px; text-align: center; font-size: 11px; }
  .hint { color: #888; }
  .error { color: #ff8a8a; }
  .plyr { border-radius: 6px; }
</style>
</head>
<body>
  <div class="title">${safeTitle}</div>
  <div class="stage">
    <video id="player" src="${safeUrl}" playsinline></video>
  </div>
  <div class="hint" id="hint"></div>
  <div class="error" id="error"></div>
  <script src="${scriptUri}"></script>
</body>
</html>`;
  }
}
