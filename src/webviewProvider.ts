import * as vscode from "vscode";
import type { ClientMessage, RpcResponse, ServerMessage } from "../shared/protocol";

export interface WebviewProviderHooks {
  onReady: () => void;
  onRpc: (method: string, params: unknown) => Promise<unknown>;
  onPlayerEvent: (event: Extract<ClientMessage, { type: "playerEvent" }>["event"]) => void;
}

export class WebviewProvider {
  private view?: vscode.WebviewView;
  private hooks?: WebviewProviderHooks;
  private ready = false;
  private pending: ServerMessage[] = [];

  constructor(private readonly extensionUri: vscode.Uri) {}

  setHooks(hooks: WebviewProviderHooks): void {
    this.hooks = hooks;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.ready = false;
    this.pending = [];
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "dist"),
        vscode.Uri.joinPath(this.extensionUri, "media"),
      ],
    };
    view.webview.html = this.html(view.webview);

    view.webview.onDidReceiveMessage((message: ClientMessage) => {
      void this.handleMessage(message);
    });

    view.onDidDispose(() => {
      this.view = undefined;
      this.ready = false;
    });
  }

  private async handleMessage(message: ClientMessage): Promise<void> {
    if (!message || typeof message !== "object") return;
    if (message.type === "ready") {
      this.ready = true;
      this.pending = [];
      this.hooks?.onReady();
      return;
    }
    if (message.type === "rpc") {
      const { id, method, params } = message.request || {};
      if (typeof id !== "number" || typeof method !== "string") return;
      let response: RpcResponse;
      try {
        const result = await this.hooks?.onRpc(method, params);
        response = { id, ok: true, result };
      } catch (error) {
        const maybe = error as { message?: string; code?: string };
        response = {
          id,
          ok: false,
          error: { message: maybe?.message || String(error), code: maybe?.code },
        };
      }
      this.post({ type: "rpcResult", response });
      return;
    }
    if (message.type === "playerEvent") {
      this.hooks?.onPlayerEvent(message.event);
    }
  }

  post(message: ServerMessage): void {
    if (!this.view || !this.ready) {
      this.pending.push(message);
      if (this.pending.length > 80) this.pending.shift();
      return;
    }
    void this.view.webview.postMessage(message);
  }

  sendEvent(method: string, params?: unknown): void {
    this.post({ type: "event", method, params });
  }

  sendToast(message: string, kind: "info" | "success" | "error" = "info"): void {
    this.post({ type: "toast", message, kind });
    if (kind === "error") {
      vscode.window.setStatusBarMessage(`ASMR.ONE: ${message}`, 5000);
    }
  }

  /** Webview URI for a bundled background, or undefined when unavailable. */
  backgroundUri(value: string): string | undefined {
    if (!this.view || !value.startsWith("builtin:")) return undefined;
    const name = value.slice("builtin:".length);
    if (!name) return undefined;
    return this.view.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "backgrounds", name))
      .toString();
  }

  reveal(): void {
    void vscode.commands.executeCommand("asmrOne.sidebar.focus").then(undefined, () => {
      void vscode.commands.executeCommand("workbench.view.extension.asmrOne");
    });
  }

  /** Shows the sidebar player, or hides the sidebar when it is already visible. */
  toggle(): void {
    if (this.view?.visible) {
      void vscode.commands.executeCommand("workbench.action.toggleSidebarVisibility");
    } else {
      this.reveal();
    }
  }

  reload(): void {
    if (!this.view) return;
    this.ready = false;
    this.pending = [];
    this.view.webview.html = this.html(this.view.webview);
  }

  dispose(): void {
    const view = this.view;
    if (view && "dispose" in view && typeof view.dispose === "function") {
      view.dispose();
    }
    this.view = undefined;
  }

  private html(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "dist", "webview.js"),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "dist", "webview.css"),
    );
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data: http://127.0.0.1:* http://localhost:*`,
      `media-src http://127.0.0.1:* http://localhost:* blob:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `connect-src http://127.0.0.1:* http://localhost:*`,
      "base-uri 'none'",
    ].join("; ");
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>ASMR.ONE</title>
</head>
<body>
  <div id="root"></div>
  <script src="${scriptUri}"></script>
</body>
</html>`;
  }
}
