import type {
  ClientMessage,
  PlayerClientEvent,
  RpcError,
  RpcResponse,
  ServerMessage,
} from "../../shared/protocol";

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

function createApi(): VsCodeApi {
  try {
    if (typeof acquireVsCodeApi === "function") return acquireVsCodeApi();
  } catch {
    // Running outside VS Code (e.g. a plain browser during development).
  }
  return {
    postMessage: (message: unknown) => console.debug("[asmr] postMessage", message),
    getState: () => undefined,
    setState: () => undefined,
  };
}

const vscode = createApi();

type Listener = (message: ServerMessage) => void;

const listeners = new Set<Listener>();
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: RpcError) => void }
>();
let nextId = 1;
let readySent = false;

window.addEventListener("message", (event: MessageEvent) => {
  const message = event.data as ServerMessage | undefined;
  if (!message || typeof message !== "object" || typeof message.type !== "string") return;
  if (message.type === "rpcResult") {
    handleResponse(message.response);
  }
  for (const listener of listeners) {
    try {
      listener(message);
    } catch (error) {
      console.error("[asmr] listener error", error);
    }
  }
});

function handleResponse(response: RpcResponse): void {
  const entry = pending.get(response.id);
  if (!entry) return;
  pending.delete(response.id);
  if (response.ok) {
    entry.resolve(response.result);
  } else {
    entry.reject(response.error || { message: "未知错误" });
  }
}

export function rpc<T = unknown>(method: string, params?: unknown): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    vscode.postMessage({
      type: "rpc",
      request: { id, method, params },
    } satisfies ClientMessage);
  });
}

export function postPlayerEvent(event: PlayerClientEvent): void {
  vscode.postMessage({ type: "playerEvent", event } satisfies ClientMessage);
}

export function onServerMessage(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyReady(): void {
  if (readySent) return;
  readySent = true;
  vscode.postMessage({ type: "ready" } satisfies ClientMessage);
}

export function getErrorCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  if (typeof error === "string") return error;
  return "发生未知错误";
}

export const vscodeState = {
  get<T>(): T | undefined {
    try {
      return vscode.getState() as T | undefined;
    } catch {
      return undefined;
    }
  },
  set(state: unknown): void {
    try {
      vscode.setState(state);
    } catch {
      // ignore
    }
  },
};
