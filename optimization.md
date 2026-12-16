# ASMR.ONE Player 优化诊断说明书

> 扫描范围:`src/`、`shared/`、`webview/src/`、`dist/` 产物、`package.json`、VSIX。
> 目的:找出影响性能、可维护性、体积和可靠性的优化空间,给出理由与改善方法。
> 本文件只做诊断,未修改任何代码。

---

## 一、扫描摘要

| 指标 | 数值 |
| --- | --- |
| 源码总行数(ts/tsx) | 17,664 |
| 最大文件 | `webview/src/App.tsx` 1,706 行 |
| 其他大文件 | `src/router.ts` 1,130、`SettingsDialog.tsx` 956、`src/downloadManager.ts` 937、`shared/protocol.ts` 634 |
| `styles.css` | 3,927 行 |
| RPC 路由 | 79 条(`router.ts`,61 个私有方法) |
| App.tsx 状态 | 58 个 `useState`、20 个 `useMemo/useCallback` |
| webview 内 RPC 调用点 | 60 |
| 重复的错误提示写法 | 27 处 `pushToast(getErrorMessage(...))` |
| 空 `catch` | 44 处 |
| `as never` / `as unknown as` | 7 处 |
| 语言词典 | 每语言约 451–452 条 |
| 运行时依赖 | 2 个(`@vscode/os-proxy-resolver`、`google-translate-api-x`) |
| 仓库内自动化测试 | 0 个 |
| 生产构建 | `extension.js` 604 KB、`webview.js` 419 KB、`webview.css` 48 KB |
| VSIX | 6.5 MB(主要是 4 张壁纸约 3.4 MB 与原生代理解析器) |

---

## 二、诊断与改善建议

### P0 · 性能与体验

#### 1. 播放位置更新导致整个界面重渲染

**现象/证据**
- `AudioEngine.handleTimeUpdate` 每次 `timeupdate`(约每秒 4 次)调用 `onTime`。
- `App` 中 `engine.onTime` 直接 `setLivePosition(...)`,而 `App` 有 58 个 state、持有整棵组件树。
- 每次位置更新都会重渲染 `WorkList`(可能几十上百张卡片)、`PlayerBar`、`SubtitlePanel`、`SearchPanel` 等。

**理由**
- 位置是高频、局部的数据,却被放在全局根状态里,违背“状态尽可能靠近使用它的组件”的原则。
- 列表卡片与位置无关,却被迫参与 diff。

**改善方法**
1. 把播放位置/时长拆到独立 Context 或 `useSyncExternalStore` 的小 store,只有进度条、字幕高亮、时间文本订阅它。
2. 用 `React.memo` 包裹 `WorkList` / `WorkCard`,并保证传入的回调稳定。
3. 或在 `PlayerBar` / 字幕组件内部自行监听 `timeupdate`,App 不再接收高频事件。
4. 改完用 React DevTools Profiler 对比:目标是把每秒 4 次的“整树渲染”降为“仅进度组件渲染”。

#### 2. DOM 级国际化与高频文本更新叠加

**现象/证据**
- `i18nDom.ts` 用 `MutationObserver` 监听所有文本与属性变化,每次变化都查词典。
- 播放时间文本每秒变化多次,会不断触发翻译流程。

**理由**
- 运行时翻译层本身开销不大,但与高频更新叠加后会产生无谓的重复工作。
- 基于 DOM 的翻译也较脆弱:新增文案若漏进词典就静默回退中文。

**改善方法**
1. 短期:在翻译层跳过纯数字/时间文本(如 `^\d+:\d+`)、跳过 `[data-no-i18n]`,并用微任务批量处理一次 mutation。
2. 中期:改为源码级 `t("key")`,词典按 key 组织;语言切换时只重渲染 React。
3. 词典按语言动态加载(见 P3-9)。

#### 3. 长列表没有虚拟化

**现象/证据**
- `WorkList` 直接 `works.map(...)` 渲染全部已加载卡片;「加载更多」只增不减,搜索/推荐可增长到数百条。
- 每张卡片含图片、若干按钮与事件处理。

**理由**
- DOM 节点数量随滚动累积,内存与布局成本线性增长;与第 1 条叠加时更明显。

**改善方法**
- 引入窗口化(如 `react-virtuoso`/`@tanstack/react-virtual`),或至少对不可见区间用 `content-visibility: auto` + 固定占位高度。
- 图片保持 `loading="lazy"`。

---

### P1 · 架构与可维护性

#### 4. 超大组件/模块

**现象/证据**
- `App.tsx` 1,706 行、58 个 state;`router.ts` 79 条路由、1,130 行;`SettingsDialog.tsx` 956 行;`downloadManager.ts` 937 行;`styles.css` 3,927 行。

**理由**
- 单文件承担太多职责,修改冲突概率高、review 困难、难以单测。
- `styles.css` 长期追加式修改,存在重复/覆盖规则,难以判断最终生效值。

**改善方法**
- App 拆分为 hooks + 视图:`usePlayer`、`useLibraryList`、`useDownloads`、`useDlsiteReviews`、`useSubtitles`。
- `router.ts` 按领域拆成 `routes/library.ts`、`routes/player.ts`、`routes/settings.ts`、`routes/dlsite.ts` 等,由一个表聚合。
- 设置弹窗按分区分组件(网络/外观/字幕/下载/评论)。
- CSS 按组件拆分或至少按区块重排,删除被后续覆盖的旧规则。

#### 5. `RouterContext` 接近“上帝对象”

**现象/证据**
- 上下文包含 api、auth、library、store、player、media、downloads、dlsite、cache、proxy、若干回调与设置访问器;每加一个功能就多一个字段。

**理由**
- Router 与所有子系统强耦合,构造函数参数多,测试需大量桩对象。

**改善方法**
- 聚合为 `{ services: {...}, hooks: {...} }` 两个对象,或让各路由模块只接收自己需要的子集。
- 测试时可为每个路由模块构造最小上下文。

#### 6. 缺少仓库内测试与静态检查

**现象/证据**
- 仓库内没有任何 `*.test.ts`;验证脚本都是在临时目录里手工搭建的。
- 没有 ESLint/Prettier 配置与脚本。

**理由**
- 目前每次改动都依赖手工验证与打包发布,回归风险高。
- 代码风格靠自觉,长文件与重复模式难以及时发现。

**改善方法**
1. 引入 Vitest;先把已手工验证过的纯函数固化:
   - `convert.buildWorkTracks`(音源/效果音排序、去重)
   - `subtitles.parseSubtitles`(VTT/SRT/LRC/ASS/MicroDVD)
   - `textEncoding.decodeText`(Shift_JIS/EUC-JP/GBK/Big5/…)
   - `downloadManager.selectResources`
   - `apiMirrors.resolveApiBase`
2. Router 集成测试继续用 `stub-vscode` 方式,但放进仓库 `test/`。
3. 加 ESLint + Prettier,CI 增加 `lint` 步骤。

#### 7. 国际化架构较脆弱

**现象/证据**
- 三套词典各约 450 条,key 是中文原文;翻译发生在 DOM 上。
- 动态拼接的中文(模板字符串、属性 title)常无法命中。

**理由**
- 文案与翻译分离不彻底,漏译不会报错;重构文案时 key 随之失效。

**改善方法**
- 新代码改用显式 key;逐步迁移旧文案。
- 增加一个“覆盖率检查”脚本:扫描源码中的中文,报告词典缺失项(现有流程可参考)。
- 对中文原文 key 的词典保留自动回退,保证过渡期不崩。

---

### P2 · 网络、存储与数据

#### 8. 收藏 ID 串行分页加载

**现象/证据**
- `getAllReviewIds` 从第 1 页起逐页请求,每页 100,最多 50 页,全部串行。

**理由**
- 登录后启动/刷新收藏索引时,收藏多的大账号会经历多次串行往返。

**改善方法**
- 先取第一页拿到 `totalCount`,再用小并发(3–4)并行取其余页。
- 或在有 `review_count`/索引接口时避免全量拉取。

#### 9. `Store` 全量写盘

**现象/证据**
- 历史、播放器队列和统计共用一个 `globalState` key;任何一处变化都序列化整个对象写回。
- 播放中每 5 秒、统计更新都会触发写入。

**理由**
- 队列可能包含数百项并带完整 WorkSummary,统计 map 也会增长;写放大明显。

**改善方法**
- 拆成 `...history.v1`、`...player.v1`、`...stats.v1` 三个 key,按需写入。
- 统计改为更长的节流(如 30 秒)并在窗口关闭时 flush。
- 队列持久化只存播放所需的精简字段。

#### 10. 媒体缓存策略

**现象/证据**
- 封面内存缓存用 `Map` 的插入顺序淘汰(FIFO),命中时不会移到队尾。
- 磁盘 `MediaCache` 每次提交都 `readdir + stat` 全部文件做 LRU 计算。
- `DownloadManager.currentUsage()` 每次都扫描全部 manifest。

**理由**
- FIFO 会淘汰仍在使用中的热门封面;全量扫描在缓存/下载很多时增长成本。

**改善方法**
- 内存缓存命中时 `delete` 再 `set`,实现真正 LRU。
- 磁盘缓存维护一个轻量索引文件(或把 mtime 列表缓存在内存),提交时增量更新。
- 下载用量缓存 manifest 索引,下载完成/删除时增量维护。

#### 11. 详情数据重复传输

**现象/证据**
- `WorkTracks` 同时返回 `folders`、`groups`、`resources`(去重前的完整列表),同一资源多次出现。

**理由**
- 大作品的 tracks 响应体明显变大,增加 RPC 序列化与内存开销。

**改善方法**
- 只返回 `groups`,由需要播放的路径按需从 group 构造队列。
- 若保留 `folders`,至少不要同时返回原始 `resources` 和去重后的 `groups`。

---

### P3 · 打包与体积

#### 12. `google-translate-api-x` 的双重存在

**现象/证据**
- 它被 esbuild 打进 `extension.js`(构建成功),同时又列在 `dependencies`,VSIX 会额外携带一份 `node_modules`。

**改善方法**
- 二选一:确认已打包则移到 `devDependencies`;或设为 external 并依赖 VSIX 内的 node_modules。
- 还可以改为按需 `require`,只有第一次翻译时才加载。

#### 13. 三套词典全部打进 webview

**现象/证据**
- `en/ja/zh-tw` 词典全部被 `shared/i18n.ts` 静态导入,约 1,500 行。

**改善方法**
- 用动态 `import()` 按当前语言加载;或构建时只保留需要的语言。

#### 14. 壁纸体积

**现象/证据**
- `media/backgrounds/*.jpg` 约 3.4 MB,占 VSIX 一半以上。

**改善方法**
- 转成 WebP / 降低分辨率(背景本身被模糊或裁剪);
- 或改为首次使用时从 Release 下载,VSIX 只保留 1 张默认图。
- 注意:这是产品取舍,不影响代码正确性。

---

### P4 · 代码质量与小问题

| 项 | 证据 | 建议 |
| --- | --- | --- |
| 空 `catch` | 44 处 | 区分“可忽略”与“应记录”;至少 `logError` 或写明注释 |
| 强制类型断言 | 7 处 `as never`/`as unknown as` | 用最小接口或泛型替代,避免绕过类型检查 |
| 重复错误处理 | 27 处 `pushToast(getErrorMessage(...))` | 抽 `withToast(promise)` 辅助函数 |
| `readSettings()` 调用 | 7 处 | 保持现状即可,但如果后续更多,可传入一次快照 |
| 无障碍 | 大量纯图标按钮只有 `title` | 补 `aria-label`,尤其是播放/收藏等关键操作 |
| 版本发布 | 每次手工 bump/打包/tag/push | 增加 `npm run release` 脚本(校验版本、打包、打 tag) |

---

## 三、不建议改动的部分

- **代理解析与回退**(`proxyResolver` / `systemProxy`):分层清晰,候选探测有超时与回退,是项目中较成熟的部分。
- **本地媒体服务的安全校验**(token、可信域名、路径白名单、Range)。
- **下载队列的暂停/恢复/取消清理**逻辑,已有明确语义。
- **编码探测**:多语言评分已覆盖主要编码,继续加语言模型收益递减。

---

## 四、建议路线图

**短期(1–2 天,收益最大)**
1. 隔离播放位置状态 + memo 列表组件(诊断 1)。
2. 翻译层跳过纯数字/时间文本(诊断 2)。
3. 封面缓存改 LRU(诊断 10)。
4. `withToast` 与 `google-translate-api-x` 依赖位置整理(诊断 12、P4)。

**中期(1–2 周)**
5. 引入 Vitest,把已有的临时验证脚本迁入仓库(诊断 6)。
6. 拆分 `App.tsx` 与 `router.ts`(诊断 4、5)。
7. 虚拟化长列表(诊断 3)。
8. `Store` 拆 key + 收藏分页并行(诊断 8、9)。

**长期(按需)**
9. 源码级 i18n 迁移(诊断 7)。
10. 词典/壁纸按需加载,压缩 VSIX(诊断 13、14)。

---

## 五、如何验证效果

| 目标 | 验证方式 |
| --- | --- |
| 减少重渲染 | React DevTools Profiler;对照每秒渲染次数与耗时 |
| 列表流畅度 | 加载 300+ 作品后滚动,比较 FPS 与 DOM 节点数 |
| 编码/字幕/音源逻辑 | Vitest 用例(见诊断 6) |
| VSIX 体积 | `ls -lh` 对比;`vsce ls --tree` 检查多余文件 |
| 启动网络成本 | 输出面板日志中的请求数与耗时 |

---

## 六、执行进展(2026-12-16)

已完成:

- 播放位置与列表重渲染隔离(`WorkList` memo + 稳定回调);
- 运行时翻译层跳过数字 / 时间文本;
- 封面内存缓存改为 LRU;
- 收藏索引并发分页;
- `Store` 按历史 / 播放器 / 统计拆分 key(含旧数据迁移);
- 作品卡片 `content-visibility`;
- 外观、睡眠定时、DLsite 评论状态抽成 hooks;
- 壁纸压缩(3.4 MB → 1.1 MB,VSIX 6.47 MB → 4.26 MB);
- 仓库内 Vitest 测试(46 个用例);
- `RouterContext` 与参数工具移出 `router.ts`。

调整:

- 按使用方要求,**不再**对 `router.ts` 做更细的路由拆分,保持单一路由文件;`router.ts` 仍按领域组织方法。

### 未完成项

- [x] 真正的虚拟列表(`@tanstack/react-virtual`,共享主滚动容器)。
- [x] 完整的位置状态隔离(播放位置改为外部 store,仅进度条 / 字幕 / 状态栏桥接组件订阅)。
- [~] 源码级 i18n 迁移:按使用方决定保留现有「中文原文 key + DOM 翻译」架构,暂不迁移。
- [~] 多语言词典按需加载:使用方选择静态打包(约 +60 KB),已回退,不再保留该 RPC。
- [x] ESLint / Prettier 配置与 CI 步骤。
- [x] `SettingsDialog` 拆分(外观/网络留在主文件,播放、字幕、DLsite、下载迁出)。
- [x] 详情 payload 去重:webview 不再接收重复的原始 `resources` 列表(下载管理仍使用)。
- [x] 磁盘媒体缓存索引(避免每次提交全目录扫描)。
- [x] 下载用量索引(避免每次下载扫描全部 manifest)。
- [x] 清理空 `catch`:已无真正为空的 catch,21 处为带注释的兜底。
- [x] 清理 7 处 `as never` / `as unknown as`。
- [x] 图标按钮补充 `aria-label`。
- [x] `npm run release` 发布脚本(版本校验、打包、tag)。
