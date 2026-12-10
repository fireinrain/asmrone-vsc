import * as vscode from "vscode";
import type { AuthState, UserInfo } from "../shared/protocol";
import { AsmrApi, type ApiUser } from "./api";
import { log, logError } from "./logger";

const SECRET_KEY = "asmrOne.auth.v1";
const GUEST_NAME = "guest";

interface StoredAuth {
  token: string;
  user: ApiUser;
  apiBaseUrl: string;
  savedAt: number;
}

function decodeExpiry(token: string): number | undefined {
  try {
    const payload = token.split(".")[1];
    if (!payload) return undefined;
    const json = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
      "utf8",
    );
    const parsed = JSON.parse(json) as { exp?: number };
    return typeof parsed.exp === "number" ? parsed.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

function toUserInfo(user: ApiUser | undefined): UserInfo {
  const name = user?.name || GUEST_NAME;
  const loggedIn = Boolean(user?.loggedIn) && Boolean(name);
  return {
    loggedIn,
    name,
    group: user?.group || "guest",
    recommenderUuid: user?.recommenderUuid || "",
    isGuest: name === GUEST_NAME,
  };
}

export class AuthService {
  private token?: string;
  private user: UserInfo = toUserInfo(undefined);
  private apiBaseUrl = "";
  private hasStoredToken = false;
  private initialized = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly api: AsmrApi,
    private readonly getApiBaseUrl: () => string,
  ) {}

  get authState(): AuthState {
    return {
      user: this.user,
      apiBaseUrl: this.apiBaseUrl || this.getApiBaseUrl(),
      hasStoredToken: this.hasStoredToken,
    };
  }

  get currentToken(): string | undefined {
    return this.token;
  }

  get currentUser(): UserInfo {
    return this.user;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.apiBaseUrl = this.getApiBaseUrl();
    try {
      const raw = await this.context.secrets.get(SECRET_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as StoredAuth;
        const expiry = stored.token ? decodeExpiry(stored.token) : undefined;
        const expired = expiry !== undefined && expiry <= Date.now();
        if (stored.token && !expired) {
          this.token = stored.token;
          this.user = toUserInfo(stored.user);
          this.apiBaseUrl = stored.apiBaseUrl || this.apiBaseUrl;
          this.hasStoredToken = true;
          log(`已恢复登录状态：${this.user.name}`);
        } else if (expired) {
          log("登录令牌已过期，将重新登录");
        }
      }
    } catch (error) {
      logError("读取登录状态失败", error);
    }
    if (!this.token) {
      await this.ensureGuest();
    }
  }

  async ensureGuest(): Promise<void> {
    if (this.token && this.user.isGuest) return;
    await this.performLogin(GUEST_NAME, GUEST_NAME, false);
  }

  async login(name: string, password: string): Promise<AuthState> {
    await this.performLogin(name.trim() || GUEST_NAME, password || GUEST_NAME, true);
    return this.authState;
  }

  async register(name: string, password: string, recommenderUuid?: string): Promise<AuthState> {
    const result = await this.api.register(name.trim(), password, recommenderUuid);
    this.token = result.token;
    this.user = toUserInfo(result.user);
    this.apiBaseUrl = this.getApiBaseUrl();
    this.hasStoredToken = true;
    const stored: StoredAuth = {
      token: result.token,
      user: { ...result.user, loggedIn: true },
      apiBaseUrl: this.apiBaseUrl,
      savedAt: Date.now(),
    };
    await this.context.secrets.store(SECRET_KEY, JSON.stringify(stored));
    log(`注册并登录成功：${this.user.name}`);
    return this.authState;
  }

  private async performLogin(name: string, password: string, remember: boolean): Promise<void> {
    try {
      const result = await this.api.login(name, password);
      this.token = result.token;
      this.user = toUserInfo(result.user);
      this.apiBaseUrl = this.getApiBaseUrl();
      this.hasStoredToken = remember;
      if (remember) {
        const stored: StoredAuth = {
          token: result.token,
          user: { ...result.user, loggedIn: true },
          apiBaseUrl: this.apiBaseUrl,
          savedAt: Date.now(),
        };
        await this.context.secrets.store(SECRET_KEY, JSON.stringify(stored));
      } else {
        await this.clearStored();
      }
      log(`登录成功：${this.user.name}${this.user.isGuest ? "（访客）" : ""}`);
    } catch (error) {
      logError(`登录失败：${name}`, error);
      throw error;
    }
  }

  async logout(): Promise<AuthState> {
    await this.clearStored();
    this.token = undefined;
    this.user = toUserInfo(undefined);
    this.hasStoredToken = false;
    await this.ensureGuest();
    return this.authState;
  }

  async handleUnauthorized(): Promise<AuthState> {
    log("API 返回 401，重新建立会话");
    await this.clearStored();
    this.token = undefined;
    this.user = toUserInfo(undefined);
    this.hasStoredToken = false;
    await this.ensureGuest();
    return this.authState;
  }

  private async clearStored(): Promise<void> {
    try {
      await this.context.secrets.delete(SECRET_KEY);
    } catch (error) {
      logError("清除登录状态失败", error);
    }
  }
}
