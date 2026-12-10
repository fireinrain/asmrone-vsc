# ASMR.ONE Player for VS Code

在 VS Code 侧边栏里浏览、搜索并播放 [asmr.one](https://asmr.one) 上的音声作品。界面和交互参考了 Cloudmusic 插件的状态栏播放器风格，并针对音声作品做了音轨、音源和队列方面的适配。

## 功能

- **侧边栏播放器**：推荐、最新、热门、搜索、收藏、列表、随心听、历史、本地、下载，卡片式作品浏览。
- **作品详情**：封面、标签、声优、评分与音轨列表，支持在多个音源之间切换。
- **音源偏好**：优先选择指定音频类型（mp3 > flac > wav > opus > m4a > aac），并可优先进入包含效果音（SE）的文件夹。
- **本地流代理**：音频、封面与字幕通过本机 `127.0.0.1` 回环服务转发，支持 HTTP Range 拖动进度，并走你配置的网络代理。
- **账号**：内置 `guest / guest` 访客登录，可注册 / 登录自己的 asmr.one 账号获取个性化推荐。
- **播放控制**：上一首/下一首、进度拖动、音量、倍速、循环（关闭/列表/单曲）、随机播放、播放队列。
- **状态栏控制**：播放/暂停、上下曲、循环、随机、收藏、音量、倍速，以及带封面的 Markdown 悬浮信息。
- **同步字幕**：自动匹配音轨同名的 `.vtt` / `.srt` 字幕，提供可点击跳转的完整时间轴面板，等待下一句时显示闪烁星芒，并可在状态栏同步显示当前字幕。
- **收藏与列表**：收藏对应 asmr.one 的「评分 + 评论 + 听感进度」，列表对应站内歌单，全部以服务器数据为准。
- **下载与本地**：一键下载作品的全部媒体文件，显示进度并支持取消；已下载作品在「本地」页可直接播放、打开目录或删除。
- **主题与语言**：7 套强调色主题，支持简体中文、繁體中文、English、日本語。
- **播放历史与队列恢复**：记录播放历史，重启 VS Code 后自动恢复队列与播放进度。

## 安装与运行

### 开发模式

```bash
npm install
npm run build
```

在 VS Code 中打开本目录，按 `F5`（或运行 **Run ASMR.ONE Extension**）启动扩展宿主。扩展启动后会出现在活动栏，点击耳机图标打开侧边栏。

### 打包

```bash
npm run package
```

会生成 `asmr-one-<version>.vsix`，可通过 VS Code 的「扩展 → 从 VSIX 安装」安装。

### 发布

推送到 `v*` 标签会触发 `.github/workflows/release.yml`：安装依赖、类型检查、打包 VSIX，并自动创建 / 更新对应的 GitHub Release 附件。标签版本必须与 `package.json` 的 `version` 一致。

```bash
npm version patch --no-git-tag-version
git tag v0.1.12
git push origin main --tags
```

## 网络代理

asmr.one 在部分网络环境下无法直连。扩展默认使用 **自动代理**：先探测系统 / 环境代理，可用则直接用；不可用时回退到自定义代理；仍不可用则直连。

### 代理模式

通过 `asmrOne.proxyMode` 选择策略：

| 模式 | 说明 |
| --- | --- |
| `auto`（默认） | 系统 / 环境代理 → 自定义代理 → 直连 |
| `system` | 只使用系统 / 环境代理，不可用时直连 |
| `custom` | 只使用 `asmrOne.proxy` 自定义代理，不可用时直连 |
| `direct` | 始终直连（仍受 VS Code 自身 `http.proxy` 影响） |

### 系统代理探测来源

系统代理优先使用微软开源的 [`@vscode/os-proxy-resolver`](https://github.com/microsoft/os-proxy-resolver) 解析，可正确处理 PAC / WPAD、`no_proxy` 例外列表以及各平台原生代理设置；解析失败时会回退到下面的平台实现。

| 平台 | 来源 |
| --- | --- |
| 跨平台 | `@vscode/os-proxy-resolver`（PAC / WPAD / 系统设置 / 环境变量）；需要 VS Code 运行在 Node 22.15+，随包携带构建平台的二进制，缺失时自动回退到下面的实现 |
| macOS | `scutil --proxy`（通过纯 JS 的 [`mac-system-proxy`](https://www.npmjs.com/package/mac-system-proxy) 解析，无原生依赖）；读取 HTTP / HTTPS / SOCKS |
| Windows | 注册表 `HKCU\...\Internet Settings` 的 `ProxyEnable` / `ProxyServer` |
| Linux | GNOME `gsettings`（`org.gnome.system.proxy`）与 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` 环境变量 |
| 通用 | `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` 环境变量（优先级最高） |

探测会按优先级顺序逐个尝试，命中第一个可用代理即停止（启动时更快）；在设置页点击「检测代理」或「测试连接」时会探测全部候选并展示每个结果。

### 自定义代理

```jsonc
{
  "asmrOne.proxyMode": "auto",
  "asmrOne.proxy": "socks5://127.0.0.1:7890"
}
```

支持：

- `http://127.0.0.1:7890`
- `https://127.0.0.1:7890`
- `socks5://127.0.0.1:7890`
- `socks5h://127.0.0.1:7890`（远程 DNS，推荐）
- `socks4://127.0.0.1:1080`

`asmrOne.proxy` 在 `auto` / `custom` 模式下生效，`system` 模式会忽略它。可以执行命令 **ASMR.ONE: 设置自定义网络代理**，或在播放器右上角的设置里填写并「测试连接」；**ASMR.ONE: 检测系统代理** 会重新探测并输出每个候选的状态。本项目的开发工作区已在 `.vscode/settings.json` 中预置了 `socks5://127.0.0.1:7890`。

音频、封面与字幕由扩展内的本地媒体服务转发，因此 webview 不需要直接跨域访问媒体域名。媒体服务仅监听 `127.0.0.1` 随机端口，并要求一次性会话 token。

> 说明：VS Code 扩展宿主会用 `@vscode/proxy-agent` 接管 `http` / `https` 请求，并在 `http.proxySupport` 默认的 `override` 模式下丢弃扩展自带的代理 Agent。为此，只要解析出代理，本扩展就会直接通过 `http.ClientRequest` 建立连接，确保 SOCKS5 / HTTP(S) 代理真正生效；直连时则回退到 VS Code 自身的网络设置（系统代理或 `http.proxy`）。网络请求失败时会触发后台重新探测，以便系统代理恢复后自动接管。

## 命令

| 命令 | 说明 |
| --- | --- |
| `ASMR.ONE: 打开播放器` | 聚焦侧边栏播放器 |
| `ASMR.ONE: 搜索作品` | 打开搜索面板 |
| `ASMR.ONE: 登录 / 切换账号` | 登录或切换账号 |
| `ASMR.ONE: 退出登录（切回访客）` | 清除本地登录令牌 |
| `ASMR.ONE: 播放 / 暂停` | 切换播放状态，快捷键 `Cmd/Ctrl+Alt+P` |
| `ASMR.ONE: 下一首` / `上一首` | 快捷键 `Cmd/Ctrl+Alt+→` / `←` |
| `ASMR.ONE: 快进 / 快退 15 秒` | 调整进度 |
| `ASMR.ONE: 切换循环模式` | 关闭 → 列表 → 单曲 |
| `ASMR.ONE: 切换随机播放` | 开关随机播放 |
| `ASMR.ONE: 收藏 / 取消收藏当前作品` | 收藏当前播放作品 |
| `ASMR.ONE: 调整音量` / `调整播放速度` | 使用快速选择器 |
| `ASMR.ONE: 刷新` | 清空缓存并刷新 |
| `ASMR.ONE: 设置自定义网络代理` | 输入并测试自定义代理 |
| `ASMR.ONE: 检测系统代理` | 重新探测系统 / 环境代理并输出结果 |
| `ASMR.ONE: 打开设置` | 打开扩展设置页 |
| `ASMR.ONE: 查看收藏` / `查看播放历史` / `查看我的列表` | 跳转到对应列表 |

## 设置项

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `asmrOne.proxyMode` | `auto` | 代理选择策略：`auto` / `system` / `custom` / `direct` |
| `asmrOne.proxy` | `""` | 自定义 HTTP/HTTPS/SOCKS 代理，作为系统代理不可用时的回退 |
| `asmrOne.apiBaseUrl` | `https://api.asmr-200.com/api/` | API 地址，需保留 `/api/` 后缀 |
| `asmrOne.pageSize` | `20` | 每次加载的作品数量（5–50） |
| `asmrOne.preferredAudio` | `auto` | 多音源优先级：`auto` / `mp3` / `flac` / `wav` / `opus` / `m4a` / `aac`；`auto` 按 mp3 > flac > wav > opus > m4a > aac |
| `asmrOne.preferSoundEffect` | `false` | 优先进入包含效果音（SE）的音源文件夹 |
| `asmrOne.autoNext` | `true` | 播放结束后自动下一首 |
| `asmrOne.defaultVolume` | `80` | 默认音量（0–100） |
| `asmrOne.defaultSpeed` | `1` | 默认倍速（0.5–2） |
| `asmrOne.hideNsfw` | `false` | 在列表和搜索结果中隐藏 R18 作品 |
| `asmrOne.showStatusBar` | `true` | 显示底部状态栏播放控制 |
| `asmrOne.subtitles` | `true` | 音轨带字幕时自动载入显示，可在播放条上手动开关 |
| `asmrOne.subtitleStatusBar` | `true` | 在状态栏同步显示当前字幕（标题长度固定为 1/4，字幕占 3/4） |
| `asmrOne.downloadDir` | `""` | 作品下载目录；留空时第一次下载会弹出系统目录选择框 |
| `asmrOne.theme` | `red` | 强调色主题：`red` / `blue` / `green` / `purple` / `amber` / `pink` / `teal` |
| `asmrOne.language` | `zh-cn` | 界面语言：`zh-cn` / `zh-tw` / `en` / `ja` |
| `asmrOne.requestTimeout` | `30000` | API 请求超时（毫秒） |

## 字幕

当音轨旁存在同名的 `.vtt` 或 `.srt` 字幕文件时，播放该音轨会自动载入字幕：

- 播放条上会显示当前时间点的字幕行，点击字幕行可展开 / 收起字幕面板。
- 字幕面板列出完整时间轴，当前行高亮并自动滚动，点击任意行即可跳转到对应时间。
- 可通过播放条的 `CC` 按钮或 `asmrOne.subtitles` 设置全局开关。

## 收藏与列表

这两个功能都对应 asmr.one 站内的真实数据，而不是本地副本：

- **收藏**就是站内的「标记 + 评论 + 听感进度」：可给作品打 1–5 星、写评论，并标记想听 / 在听 / 听过 / 重听 / 搁置。收藏页可按进度筛选。
- **列表**是你在 asmr.one 上的歌单：作品卡片或详情页的「添加到列表」会把作品加入已有歌单,也可以当场新建。
- 访客账号是共享的,因此访客模式下不会读取或展示他人的收藏/歌单;写操作会提示先登录。
- 登录自己的账号后,收藏与列表会与 asmr.one 网站同步。

## 下载与本地

- 在作品详情页点击「打包下载」,会下载该作品全部音源文件夹中的音频、字幕与封面。
- 「下载」页显示每个任务的进度、文件数、体积,可取消进行中的任务或清除已完成记录。
- 下载目录可在设置中选择;第一次下载时若未设置,会弹出系统目录选择框,并把结果保存为默认目录。
- 「本地」页扫描下载目录中的 `manifest.json`,支持筛选、直接播放、打开目录和删除本地文件。本地音频通过带 Range 的本地路由提供,可正常拖动进度。

## 播放器背景

- 设置 →「外观」→「播放器背景」支持 **默认 / 纯色 / 图片**,并可调节透明度。
- 纯色使用调色盘选色;图片以 `cover` 铺满整个播放器,可在裁剪弹窗中拖动定位、缩放,选择想要展示的部分。
- **内置背景图片**:把图片放进 `media/backgrounds/`(支持 png / jpg / webp / gif / bmp / avif),打包后会随扩展一起分发,并在设置里以缩略图列出。对应的设置值为 `builtin:<文件名>`,例如 `"asmrOne.backgroundImage": "builtin:night.jpg"`。

## 项目结构

```
shared/protocol.ts      扩展与 webview 共享的类型、RPC 与事件协议
shared/i18n.ts          界面语言查找（zh-cn / zh-tw / en / ja）
shared/locales/         各语言词典
src/extension.ts        激活入口、命令、配置监听
src/router.ts           RPC 路由（列表、详情、播放器、收藏、列表、下载、账号、设置等）
src/api.ts              asmr.one API 客户端
src/auth.ts             SecretStorage 登录、注册与访客会话
src/downloadManager.ts  下载队列、进度、清单与本地作品管理
src/http.ts             axios 与 HTTP/SOCKS 代理 Agent
src/systemProxy.ts      系统 / 环境代理探测（os-proxy-resolver、macOS scutil、Windows 注册表、Linux gsettings、环境变量）
src/proxyResolver.ts    代理候选优先级、连通性探测与自动回退
src/mediaServer.ts      本地媒体代理：远程流 + 本地文件（Range、CORS、缓存）
src/library.ts          作品与音轨缓存
src/convert.ts          API 数据到 UI 类型、音源选择与队列转换
src/player.ts           队列、播放状态、循环/随机与持久化
src/store.ts            播放历史与播放器状态的 globalState 持久化
src/statusBar.ts        状态栏播放控制与字幕
src/webviewProvider.ts  侧边栏 webview、CSP 与消息桥
webview/src/            React + lucide-react 播放器界面
webview/src/i18nDom.ts  跟随 React 更新的运行时界面翻译
webview/src/subtitles.ts VTT / SRT 字幕解析与当前时间轴定位
```

## 说明

- 在线播放 asmr.one 的音声作品；下载后的作品也可以从本地目录播放。
- 收藏与列表以 asmr.one 服务器为准；播放历史、下载记录与播放器状态保存在 VS Code 的 `globalState`，登录令牌保存在 `SecretStorage`。
- 字幕来自 asmr.one 提供的同名 `.vtt` / `.srt` 文件，经本地媒体服务转发，不额外请求第三方服务。
- 默认代理策略为「系统代理优先」；所有候选都不可用时会尝试直连，但直连失败属预期（asmr.one 在部分网络不可直连）。
- 媒体代理只信任 asmr.one 系列域名和当前 API 域名，避免把本地代理变成任意 URL 转发器；本地文件路由只允许访问下载目录内的文件。
- 本项目仅用于个人学习与自用，请遵守 asmr.one 的服务条款并支持创作者。
