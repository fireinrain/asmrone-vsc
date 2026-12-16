#!/usr/bin/env node
// Creates a release commit, tag and VSIX after running the checks.
// Usage: npm run release -- 0.2.28
// It does not push; the workflow publishes on tag push.
import { execSync } from "node:child_process";
import process from "node:process";

const version = (process.argv[2] || "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("用法: npm run release -- <major.minor.patch>");
  process.exit(1);
}

const run = (command) => execSync(command, { stdio: "inherit" });
const out = (command) => execSync(command, { encoding: "utf8" }).trim();

if (out("git status --porcelain")) {
  console.error("工作区有未提交的改动,请先提交或暂存。");
  process.exit(1);
}
if (out("git tag -l v" + version)) {
  console.error(`标签 v${version} 已存在。`);
  process.exit(1);
}

run(`npm version ${version} --no-git-tag-version`);
run("npm run typecheck");
run("npm test");
run("npm run package");

run(`git add -A`);
run(`git commit -m "release: v${version}"`);
run(`git tag -a v${version} -m "ASMR.ONE ${version}"`);

console.log(`\n已创建 v${version} 提交与标签。${out("git log --oneline -1")}`);
console.log(`推送以触发发布: git push origin main && git push origin v${version}`);
