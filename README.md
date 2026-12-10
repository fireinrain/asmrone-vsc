# ASMR.ONE Player for VS Code

在 VS Code 侧边栏里浏览、搜索并播放 [asmr.one](https://asmr.one) 上的音声作品。界面和交互参考了 Cloudmusic 插件的状态栏播放器风格，并针对音声作品做了音轨、音源和队列方面的适配。

## 功能

- **侧边栏播放器**：推荐、最新、热门、搜索、收藏、历史、我的列表七个列表，卡片式作品浏览。
- **作品详情**：封面、标签、声优、评分与音轨列表，支持在 `mp3` / `wav` 等多个音源之间切换。
- **本地流代理**：音频、封面与字幕通过本机 `127.0.0.1` 回环服务转发，支持 HTTP Range 拖动进度，并走你配置的网络代理。
- **账号**：内置 `guest / guest` 访客登录，也可登录自己的 asmr.one 账号获取个性化推荐。
- **播放控制**：上一首/下一首、进度拖动、音量、倍速、循环（关闭/列表/单曲）、随机播放、播放队列。
- **状态栏控制**：播放/暂停、上下曲、循环、随机、收藏、音量、倍速，以及带封面的 Markdown 悬浮信息。
- **同步字幕**：自动匹配音轨同名的 `.vtt` / `.srt` 字幕，提供可点击跳转的完整时间轴面板，并在播放条上实时显示当前字幕。
- **我的列表**：把任意作品标记（可选评论）存入自建列表，支持新建 / 编辑 / 删除列表、修改评论、移除作品。
- **本地收藏与历史**：收藏作品、记录播放历史，重启 VS Code 后自动恢复队列与播放进度。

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

会生成 `asmr-one-0.1.0.vsix`，可通过 VS Code 的「扩展 → 从 VSIX 安装」安装。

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
| `asmrOne.preferredAudio` | `auto` | 多音源作品优先使用的格式：`auto` / `mp3` / `wav` |
| `asmrOne.autoNext` | `true` | 播放结束后自动下一首 |
| `asmrOne.defaultVolume` | `80` | 默认音量（0–100） |
| `asmrOne.defaultSpeed` | `1` | 默认倍速（0.5–2） |
| `asmrOne.hideNsfw` | `false` | 在列表和搜索结果中隐藏 R18 作品 |
| `asmrOne.showStatusBar` | `true` | 显示底部状态栏播放控制 |
| `asmrOne.subtitles` | `true` | 音轨带字幕时自动载入显示，可在播放条上手动开关 |
| `asmrOne.requestTimeout` | `30000` | API 请求超时（毫秒） |

## 字幕

当音轨旁存在同名的 `.vtt` 或 `.srt` 字幕文件时，播放该音轨会自动载入字幕：

- 播放条上会显示当前时间点的字幕行，点击字幕行可展开 / 收起字幕面板。
- 字幕面板列出完整时间轴，当前行高亮并自动滚动，点击任意行即可跳转到对应时间。
- 可通过播放条的 `CC` 按钮或 `asmrOne.subtitles` 设置全局开关。

## 我的列表

「我的列表」是保存在本地的自定义列表，用于收藏和整理作品，与 asmr.one 账号无关：

- 在任意作品卡片的文件夹图标或详情页工具栏中，选择「标记到我的列表」。
- 可以选择已有列表或直接新建列表，并附带一条评论；同一作品在不同列表中可以有不同的评论。
- 在「我的列表」标签页中查看列表、播放作品、编辑评论或移除作品，也可以重命名 / 删除整个列表。
- 已存入列表的作品卡片会显示一个角标，方便识别。

## 项目结构

```
shared/protocol.ts      扩展与 webview 共享的类型、RPC 与事件协议
src/extension.ts        激活入口、命令、配置监听
src/router.ts           RPC 路由（列表、详情、播放器、收藏、账号、设置等）
src/api.ts              asmr.one API 客户端
src/auth.ts             SecretStorage 登录与访客会话
src/http.ts             axios 与 HTTP/SOCKS 代理 Agent
src/systemProxy.ts      系统 / 环境代理探测（os-proxy-resolver、macOS scutil、Windows 注册表、Linux gsettings、环境变量）
src/proxyResolver.ts    代理候选优先级、连通性探测与自动回退
src/mediaServer.ts      本地音频流 / 封面代理（Range、CORS、缓存）
src/library.ts          作品与音轨缓存
src/convert.ts          API 数据到 UI 类型、音源选择与队列转换
src/player.ts           队列、播放状态、循环/随机与持久化
src/store.ts            收藏、历史与播放器状态的 globalState 持久化
src/statusBar.ts        状态栏播放控制
src/webviewProvider.ts  侧边栏 webview、CSP 与消息桥
webview/src/            React + lucide-react 播放器界面
webview/src/subtitles.ts VTT / SRT 字幕解析与当前时间轴定位
```

## 说明

- 播放器只播放 asmr.one 的音声作品，不读取本地音频文件。
- 收藏、播放历史与「我的列表」保存在 VS Code 的 `globalState`，登录令牌保存在 `SecretStorage`。
- 字幕来自 asmr.one 提供的同名 `.vtt` / `.srt` 文件，经本地媒体服务转发，不额外请求第三方服务。
- 默认代理策略为「系统代理优先」；所有候选都不可用时会尝试直连，但直连失败属预期（asmr.one 在部分网络不可直连）。
- 媒体代理只信任 asmr.one 系列域名和当前 API 域名，避免把本地代理变成任意 URL 转发器。
- 本项目仅用于个人学习与自用，请遵守 asmr.one 的服务条款并支持创作者。
