import { LogOut, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import type { AuthState } from "../../../shared/protocol";
import { getErrorMessage } from "../vscode";
import { Modal } from "./Toasts";

interface LoginDialogProps {
  auth: AuthState | null;
  onClose: () => void;
  onLogin: (name: string, password: string) => Promise<void>;
  onRegister: (name: string, password: string, recommenderUuid?: string) => Promise<void>;
  onCheckRegistration: () => Promise<boolean>;
  onLogout: () => Promise<void>;
}

export function LoginDialog({
  auth,
  onClose,
  onLogin,
  onRegister,
  onCheckRegistration,
  onLogout,
}: LoginDialogProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [invite, setInvite] = useState("");
  const [regOpen, setRegOpen] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setName(auth && !auth.user.isGuest ? auth.user.name : "");
    setPassword("");
    setConfirm("");
    setInvite("");
    setError("");
  }, [auth?.user.name, auth?.user.isGuest]);

  const submit = async (username: string, secret: string) => {
    if (!username.trim() || !secret) {
      setError("请输入用户名和密码。");
      return;
    }
    if (mode === "register" && secret !== confirm) {
      setError("两次输入的密码不一致。");
      return;
    }
    if (mode === "register" && regOpen === false) {
      setError("当前暂不开放注册。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "register") {
        await onRegister(username.trim(), secret, invite.trim() || undefined);
      } else {
        await onLogin(username.trim(), secret);
      }
      onClose();
    } catch (loginError) {
      setError(getErrorMessage(loginError));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = async () => {
    const next = mode === "register" ? "login" : "register";
    setMode(next);
    setError("");
    setConfirm("");
    if (next === "register") {
      setRegOpen(null);
      try {
        setRegOpen(await onCheckRegistration());
      } catch {
        setRegOpen(true);
      }
    }
  };

  const guest = async () => {
    setBusy(true);
    setError("");
    try {
      await onLogin("guest", "guest");
      onClose();
    } catch (loginError) {
      setError(getErrorMessage(loginError));
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    setError("");
    try {
      await onLogout();
      onClose();
    } catch (logoutError) {
      setError(getErrorMessage(logoutError));
    } finally {
      setBusy(false);
    }
  };

  const user = auth?.user;
  const registering = mode === "register";

  return (
    <Modal
      title={registering ? "注册账号" : "账号"}
      onClose={onClose}
      footer={
        <div className="modal-footer-row">
          <button type="button" className="btn btn-ghost" onClick={guest} disabled={busy}>
            使用访客账号
          </button>
          {user && !user.isGuest && (
            <button type="button" className="btn" onClick={logout} disabled={busy}>
              <LogOut size={13} /> 退出登录
            </button>
          )}
        </div>
      }
    >
      <div className="account-card">
        <div className={`account-avatar${user?.isGuest ? " guest" : ""}`}>
          <UserRound size={20} />
        </div>
        <div className="account-info">
          <div className="account-name">{user?.name || "guest"}</div>
          <div className="account-badges">
            <span className="chip">{user?.isGuest ? "访客" : user?.group || "用户"}</span>
            {user?.loggedIn ? (
              <span className="chip chip-ok">已登录</span>
            ) : (
              <span className="chip">未登录</span>
            )}
          </div>
        </div>
      </div>

      <div className="dialog-hint">
        默认访客账号为 <code>guest / guest</code>。登录自己的 asmr.one 账号可同步收藏与推荐。
      </div>

      <label className="field">
        <span>用户名</span>
        <input
          className="text-input"
          value={name}
          autoComplete="username"
          onChange={(event) => setName(event.target.value)}
          placeholder="asmr.one 用户名"
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit(name, password);
          }}
        />
      </label>
      <label className="field">
        <span>密码</span>
        <input
          className="text-input"
          type="password"
          value={password}
          autoComplete={registering ? "new-password" : "current-password"}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="密码"
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit(name, password);
          }}
        />
      </label>
      {registering && (
        <>
          <label className="field">
            <span>确认密码</span>
            <input
              className="text-input"
              type="password"
              value={confirm}
              autoComplete="new-password"
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="再次输入密码"
              onKeyDown={(event) => {
                if (event.key === "Enter") void submit(name, password);
              }}
            />
          </label>
          <label className="field">
            <span>邀请码（可选）</span>
            <input
              className="text-input"
              value={invite}
              onChange={(event) => setInvite(event.target.value)}
              placeholder="推荐人 UUID"
            />
          </label>
          {regOpen === false && (
            <div className="dialog-hint">当前暂不开放注册，请稍后再试。</div>
          )}
        </>
      )}

      {error && <div className="form-error">{error}</div>}

      <button
        type="button"
        className="btn btn-primary btn-block"
        onClick={() => void submit(name, password)}
        disabled={busy || (registering && regOpen === false)}
      >
        {busy ? (registering ? "注册中…" : "登录中…") : registering ? "注册并登录" : "登录"}
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-block"
        onClick={() => void switchMode()}
        disabled={busy}
      >
        {registering ? "已有账号？返回登录" : "没有账号？注册"}
      </button>
    </Modal>
  );
}
