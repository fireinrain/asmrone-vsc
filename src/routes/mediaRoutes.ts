import * as vscode from "vscode";
import type { DownloadTask, DlsiteReviewPage } from "../../shared/protocol";
import { listBuiltinBackgrounds } from "../backgrounds";
import { translationLanguage } from "../dlsite";
import { num, str, type Params } from "../routerParams";
import type { RouteDeps, RouteHandler } from "./routeDeps";

async function ensureDownloadDir(deps: RouteDeps): Promise<string> {
  const current = deps.ctx.downloads.downloadDir;
  if (current) return current;
  const picked = await pickDownloadDir(deps);
  if (!picked) throw new Error("已取消选择下载目录。");
  return picked;
}

async function pickDownloadDir(deps: RouteDeps): Promise<string> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: "选择下载目录",
    title: "选择 ASMR.ONE 作品下载目录",
  });
  const dir = picked?.[0]?.fsPath;
  if (!dir) return "";
  const persisted = await deps.ctx.downloads.setDownloadDir(dir);
  if (persisted) {
    deps.ctx.onSettingsChanged(deps.settings());
  } else {
    deps.ctx.toast(
      "无法写入 asmrOne.downloadDir 设置，已在扩展本地存储中记住该目录。",
      "error",
    );
  }
  return dir;
}

async function startDownload(deps: RouteDeps, p: Params): Promise<DownloadTask> {
  const workId = Math.floor(num(p.workId, 0));
  if (!workId) throw new Error("缺少作品 ID。");
  await ensureDownloadDir(deps);
  const work = await deps.ctx.library.getDetail(workId);
  const task = await deps.ctx.downloads.start(work);
  if (task.status === "completed") {
    deps.ctx.toast("该作品已下载。", "info");
  } else if (task.status === "queued" || task.status === "downloading") {
    deps.ctx.toast("已加入下载队列。", "success");
  }
  return task;
}

async function revealLocal(deps: RouteDeps, p: Params): Promise<{ ok: boolean }> {
  const workId = Math.floor(num(p.workId, 0));
  const dir = await deps.ctx.downloads.localDirectory(workId);
  if (!dir) throw new Error("本地作品不存在或已被删除。");
  await vscode.env.openExternal(vscode.Uri.file(dir));
  return { ok: true };
}

async function builtinBackgrounds(
  deps: RouteDeps,
): Promise<Array<{ name: string; url: string }>> {
  const names = await listBuiltinBackgrounds(deps.ctx.builtinBackgroundsDir);
  return names.map((name) => ({ name, url: deps.ctx.media.backgroundUrl(name) }));
}

async function pickBackgroundImage(
  deps: RouteDeps,
): Promise<{ file: string; url: string } | null> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: true,
    canSelectFolders: false,
    canSelectMany: false,
    openLabel: "选择背景图片",
    filters: { 图片: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"] },
  });
  const file = picked?.[0]?.fsPath;
  if (!file) return null;
  const ok = await deps.applySetting("backgroundImage", file);
  if (!ok) deps.noteUnregistered(["backgroundImage"]);
  const settings = deps.settings();
  deps.ctx.onSettingsChanged(settings);
  return { file, url: settings.backgroundImageUrl || "" };
}

async function dlsiteReviews(deps: RouteDeps, p: Params): Promise<DlsiteReviewPage> {
  const page = Math.max(1, Math.floor(num(p.page, 1)));
  const pageSize = Math.max(1, Math.min(50, Math.floor(num(p.pageSize, 20))));
  return deps.ctx.dlsite.getReviews(
    str(p.sourceId),
    page,
    pageSize,
    Math.max(0, Math.floor(num(p.total, 0))),
  );
}

async function dlsiteTranslate(deps: RouteDeps, p: Params): Promise<string[]> {
  const texts = Array.isArray(p.texts)
    ? p.texts.filter((value): value is string => typeof value === "string").slice(0, 80)
    : [];
  const target = translationLanguage(deps.settings().language);
  return deps.ctx.dlsite.translate(texts, target);
}

function openVideo(deps: RouteDeps, p: Params): { ok: boolean } {
  const url = str(p.url);
  if (!/^https?:\/\//i.test(url)) throw new Error("只能播放 http(s) 媒体。");
  deps.ctx.openVideo(url, str(p.title, "视频"));
  return { ok: true };
}

/** Download, local file, cache, background and DLsite routes. */
export const mediaRoutes: Record<string, RouteHandler> = {
  "download/start": (deps, p) => startDownload(deps, p),
  "download/cancel": (deps, p) => deps.ctx.downloads.cancel(str(p.id)),
  "download/pause": (deps, p) => deps.ctx.downloads.pause(str(p.id)),
  "download/resume": (deps, p) => deps.ctx.downloads.resume(str(p.id)),
  "download/list": (deps) => deps.ctx.downloads.list(),
  "download/clear": (deps) => deps.ctx.downloads.clearFinished(),
  "download/pickDir": (deps) => pickDownloadDir(deps),
  "cache/info": (deps) => deps.ctx.cache.info(),
  "cache/clear": (deps) => deps.ctx.cache.clear(),
  "local/list": (deps) => deps.ctx.downloads.listLocal(),
  "local/remove": (deps, p) => deps.ctx.downloads.removeLocal(Math.floor(num(p.workId, 0))),
  "local/reveal": (deps, p) => revealLocal(deps, p),
  "local/play": (deps, p) =>
    deps.ctx.downloads.playLocal(
      Math.floor(num(p.workId, 0)),
      str(p.folder) || undefined,
      Math.max(0, Math.floor(num(p.startIndex, 0))),
    ),
  "background/pickImage": (deps) => pickBackgroundImage(deps),
  "background/builtins": (deps) => builtinBackgrounds(deps),
  "video/open": (deps, p) => openVideo(deps, p),
  "dlsite/reviews": (deps, p) => dlsiteReviews(deps, p),
  "dlsite/translate": (deps, p) => dlsiteTranslate(deps, p),
};
