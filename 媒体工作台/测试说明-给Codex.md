# 媒体工作台 v2026.11.23.3 测试说明（给 Codex）

## 0. 背景与原则

本版在 v2026.11.19.16 基础上集中修复了一批问题（明细见 `版本说明.txt`）。修改是在 Linux 上完成的：
**所有 Node 脚本已通过语法检查和单测；PowerShell 脚本没有在 Windows 上运行过**，需要你先做第 1 步静态检查。

测试原则：
- 只用**测试视频号**（员工实验号或专门的测试号），不要用客户号/主力号。
- 真实发表前先跑「预览」和「仅存草稿」；每一步发现问题就停下，修复后再往下走。
- 修改代码时保持现有防错发机制：账号昵称 4 次核对、线上同文案查重、本机回执。不要为了“跑通”而放松这些检查。
- 每项测试记录：结论（通过/失败/需调整）、关键日志行、截图（`.tmp\sph-shots\`、`logs\diag\`）。

### 本版改动的文件

| 文件 | 改动 |
|---|---|
| `read-copy.mjs` | 重写：BOM、GBK 自动转换、保留换行、`定时：` 字段、旧格式警告、预览打印正文 |
| `publish-video.mjs` | 素材预检前置；正文按行写入并读回核对；固定 sleep 改条件等待；上传超时按大小算并打印进度；`定时：` 指定时间（实验）；回执补字段；`FAIL_REASON:` 输出；新退出码 21/30 |
| `auto-publish.ps1` | 预览封面规则与真跑一致（含比例）；横竖屏考虑旋转；授权点击超时 5→12 秒；失败原因透传；`-SwitchInSession` 实验切号；视频间等待 3→1 秒 |
| `confirm-wechat.ps1` | 原生调用编译结果缓存到 `runtime\cache`（`Add-CachedType`）；跳过主窗口控件遍历；修正点击边界 |
| `gui.ps1` | 新增「换号不退出登录（实验）」「待核对记录」；日志增量读取+界面限长；启动环境检查只跑一次；只采集模式状态列；提示文案更新 |
| `portable-settings.ps1` | 看板服务默认 127.0.0.1（可用 settings.json `DashboardHost` 覆盖） |
| `collect-data.mjs` | 快照目录按本地日期（原 UTC） |
| `workspace\视频号复盘\build-data.mjs` | 北京时间；无历史快照不报错；多天快照串成单条 series；互动/达标字段（`PASS_LINE`，默认 100） |
| `workspace\可视化看板\index.html / app.js` | 新增「实验达标」页 |
| `extensions\视频号扩展\receiver.mjs` | 工作区改相对路径；只接受扩展/本机来源请求；本地日期 |
| `extensions\视频号扩展\background.js / README.md` | 看板端口 8791、路径说明 |
| 新增 | `tests\read-copy.test.mjs`、`tests\build-data.test.mjs`、`tests\make-preview-fixtures.mjs`、`tools\migrate-data.ps1`、`迁移旧版数据.cmd`、`tools\make-clean-package.ps1` |
| 删除 | `confirm-wechat-universal.ps1`（未被调用）；旧更新说明移至 `历史更新说明\` |
| 数据 | 整合包已去掉原电脑的账号数据、回执、截图；看板为空数据 |

---

## 1. 静态检查（必须先过）

在 Windows 10/11、**Windows PowerShell 5.1**（不是 pwsh 7）下，于整合包根目录执行：

```powershell
# 1.1 所有 ps1 语法解析（应无输出）
Get-ChildItem -Recurse -Filter *.ps1 | ForEach-Object {
  $e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$null, [ref]$e)
  if ($e) { "$($_.FullName)"; $e | ForEach-Object { "  L$($_.Extent.StartLineNumber): $($_.Message)" } }
}
# 1.2 所有 mjs 语法
Get-ChildItem -Recurse -Filter *.mjs | Where-Object FullName -notmatch '\\runtime\\' | ForEach-Object { & .\runtime\node\node.exe --check $_.FullName; if ($LASTEXITCODE) { "FAIL $($_.FullName)" } }
# 1.3 单测
.\runtime\node\node.exe tests\read-copy.test.mjs
.\runtime\node\node.exe tests\online-check.test.mjs
.\runtime\node\node.exe tests\build-data.test.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File tests\login-policy.test.ps1
# 1.4 控制台自检（不登录、不发布）
powershell -NoProfile -ExecutionPolicy Bypass -STA -File gui.ps1 -SelfTest
```

期望：
- 1.1/1.2 无报错；1.3 全部 passed。
- 1.4 输出中 `SELFTEST args-switch:` 那一行含 `-SwitchInSession`，默认参数行不含；`SELFTEST pending-receipts: 0`。
- 检查所有含中文的 `.ps1` 都是 **UTF-8 带 BOM**（PowerShell 5.1 读无 BOM 文件会按 GBK 解析导致乱码）。新增的 `tools\*.ps1` 已带 BOM，如你新建/改写 ps1 也要保持。

## 2. 离线功能测试（不登录）

### 2.1 授权点击脚本的原生调用缓存
```powershell
Remove-Item .\runtime\cache -Recurse -Force -ErrorAction SilentlyContinue
Measure-Command { powershell -NoProfile -ExecutionPolicy Bypass -File .\confirm-wechat.ps1 } | Select TotalSeconds   # 第一次：会编译并生成 DLL
Measure-Command { powershell -NoProfile -ExecutionPolicy Bypass -File .\confirm-wechat.ps1 } | Select TotalSeconds   # 第二次：应明显更快
Get-ChildItem .\runtime\cache
```
期望：`runtime\cache` 下出现 `Local.Win-*.dll`、`Local2.Win-*.dll`；第二次耗时明显低于第一次（没有弹窗时脚本以 exit 2 + DIAG 结束是正常的）。
**需重点确认**：PowerShell 5.1 的 `Add-Type -MemberDefinition ... -OutputAssembly` 编译后能否正常 `Add-Type -Path` 加载；若不行，调整 `Add-CachedType`（例如改用 `-TypeDefinition` 写完整类），但要保留“缓存不可用时退回内存编译”的兜底。
另测：把 `runtime\cache` 设为只读后再跑，脚本仍能工作（走内存编译）。

### 2.2 预览模式：文案与封面
准备一条竖屏 mp4、一条横屏 mp4（任意短视频即可；如有手机拍的“旋转标记”竖屏视频更好），以及两个**本机微信能管理的测试号昵称**：
```powershell
.\runtime\node\node.exe tests\make-preview-fixtures.mjs D:\fx D:\样例\竖屏.mp4 D:\样例\横屏.mp4 测试号昵称A 测试号昵称B
```
控制台 → 选 `D:\fx` → 识别账号 → 保持「预览模式」→ 预览计划。对照 `D:\fx\期望结果.txt`：

| 用例 | 期望 |
|---|---|
| 01 BOM 带标题 | 「发布正文」只有 `BOM 用例正文 #测试`，没有“标题” |
| 02 GBK | 出现 GB18030 转换 WARN，正文为 `中文测试 #10` |
| 03 多行 | 正文按 3 行打印 |
| 04 旧格式 | WARN：第一行当标题丢弃 |
| 05 定时字段 | 打印“文案指定定时发表：明天 20:00” |
| 06 缺封面 | ERROR 缺少 封面_3比4，预览结论为失败 |
| 07 横屏缺 4:3 | 竖封面校验通过，跳过可选的横封面 |
| 08 封面比例 | ERROR 实际 1000x1000 不是 3:4 |
| 09（单独目录 `D:\fx_单独测定时格式错`） | 计划阶段报“文案预检失败：定时时间格式不对” |

旋转视频：若有带 rotate=90 的竖屏手机视频，预览应显示“竖屏”（旧版会误判为横屏）。

### 2.3 看板
```powershell
.\打开看板.cmd
netstat -ano | findstr :8791      # 期望只有 127.0.0.1:8791 LISTENING，没有 0.0.0.0:8791
```
- 首次运行不应弹 Windows 防火墙“允许 node.exe 访问网络”提示。
- 空数据看板各页无报错（F12 控制台无红色错误），「实验达标」页显示 0。
- 在 settings.json 加 `"DashboardHost": "0.0.0.0"` 后重启看板服务，确认可以切回局域网模式；测完删掉该项。

### 2.4 扩展接收服务（可选组件）
```powershell
.\runtime\node\node.exe extensions\视频号扩展\receiver.mjs     # 另开窗口
curl.exe -s http://127.0.0.1:8795/api/status                       # 无 Origin：200，dataRoot 指向本包 workspace\.data\sph
curl.exe -s -H "Origin: https://evil.example" -X POST -H "Content-Type: application/json" -d "{\"name\":\"x\",\"purge\":true}" http://127.0.0.1:8795/api/accounts/hide   # 期望 403
curl.exe -s -H "Origin: http://127.0.0.1:8791" http://127.0.0.1:8795/api/ping   # 期望 200
```
如装了扩展，确认扩展采集仍能写入（扩展请求的 Origin 是 `chrome-extension://<id>`，已放行）。

### 2.5 迁移与出包
- `迁移旧版数据.cmd` → 选旧版目录（v2026.11.19.16，带数据）：`workspace\.data`、`publish-history`、`wechat-accounts*.json` 被复制，看板重建后能看到旧数据和「实验达标」页。
- 迁移后，旧版回执仍生效：拿一条旧版发过的视频目录做预览→真跑（测试号），应被“线上已有相同文案”跳过（正文保留换行不影响查重，`normalizeCopy` 归一空白）。
- `powershell -File tools\make-clean-package.ps1 -Target D:\分发测试\媒体工作台`：目标目录不含 `.data` 下的账号、`publish-history` 回执、`wechat-accounts*.json`、`logs`、`.browser`；看板为空；能正常启动。

## 3. 联机测试（测试号）

建议顺序：草稿 → 单号单条真发 → 单号多条 → 多号 → 实验功能。每一步都看 `logs\gui-*.log`。

### 3.1 仅存草稿（1 个测试号、2 条视频）
- 草稿箱里出现 2 条，正文与文案一致（多行用例检查换行是否保留）。
- 日志里每条有“文案完成（已读回核对…）”。

### 3.2 正文写入与读回核对（重点）
用 03 多行正文 和 一个“最后一行是 #话题”的文案各发 1 条（可先草稿）：
- 检查发出去的正文：换行是否保留、话题是否正常成为话题、没有被话题联想框选错词。
- 若按行回车不稳定（日志出现“按行写入后核对不一致…改用单行写入重试”），记录编辑器实际内容；可调整 `publish-video.mjs` 里 `pressEnter`（例如改 Shift+Enter 或先按 Escape 关联想框）。**不要去掉读回核对。**

### 3.3 直接发表 + 定时（1 个测试号、2~3 条）
- 第 1 条直接发、第 2 条定时（页面默认时间）；`publish-history` 回执里有 `account / dir / desc` 字段，`confirmed: true`。
- 失败原因透传：临时删掉某条的 封面_3比4 后真跑，控制台弹窗和状态列应显示“缺少封面_3比4…”而不是“code=1”；这种情况应在**打开发表页之前**退出（publish-video 退出码 30）。

### 3.4 文案指定定时（实验，预计需要按页面结构调整）
用 05 定时字段 用例真跑：
- 期望页面“发表时间”被设成文案时间，日志 `设置定时时间: set → 页面显示 …` 与文案一致，发表后在视频号助手看到对应定时。
- 如果日期控件是自定义组件，直接写 input 不生效，脚本会报“未能把定时时间设为…已停止，未发表”——这是预期的安全行为。请用浏览器 DevTools 看清控件结构，改写 `publish-video.mjs` 里 `copy.schedAt` 那段（例如点开面板选日期/时间，或调用组件实例方法），**保持“设置不上就停止”**。

### 3.5 中途停止 → 待核对记录
- 在某条视频“点击发表”之后、日志出现“确认发表成功”之前点「停止」。
- 再次运行同一批：若平台已收到，应显示“已发表，跳过”；若没收到，应被拦下（退出码 21，原因里有账号/文件名）。
- 点「待核对记录」：能看到该条（时间·账号·文件·正文摘要）；勾选清除后重跑能正常发出。启动控制台时日志区会提示待核对条数。

### 3.6 授权弹窗与登录（多号，常规模式）
3~5 个测试号各 1 条：
- 日志中“已按微信授权弹窗的「允许」确认 @x,y（green/ocr/…）”；统计每个号登录耗时，与旧版日志对比。
- 不应再出现授权脚本“登录步骤超时：5 秒”。
- 在 125%/150% 缩放的显示器上各跑一次。

### 3.7 换号不退出登录（实验，重点验证）
勾选「换号不退出登录（实验）」，3 个测试号各 1~2 条：
- 期望：只有第一个号弹微信授权；之后日志为“实验模式：保留登录态…”→“已进入账号选择阶段”→“目标账号身份已确认”。
- 每条发表日志都有 4 次账号复核且一致；去视频号助手逐个确认作品**发在了正确的号上**。
- 若切号失败，应看到“首次登录未完成，重启调试浏览器后重试一次”并回到常规登录，最终仍成功。
- 若平台切号后需要重新授权或频繁失败，记录现象；结论写“不可行/需改造”即可，常规模式不受影响。
- 记录耗时：同一批素材，常规模式 vs 实验模式的总耗时、每次换号耗时（看日志时间戳或回执 time）。

### 3.8 采集与日期
- 只采集模式跑 2 个号：状态列实时显示“登录/选号中 → 采集数据中… → 已完成”。
- 生成的目录名 `workspace\.data\sph\<号>\<日期>` 为**本地日期**。有条件的话在北京时间 0~8 点之间跑一次（或临时把系统时间调到 01:00）确认不再落到前一天。
- 连续两天采集同一号后，看板「实验达标」页“较上次采集”有增量数字；矩阵与排行与后台数据吻合（互动 = 喜欢+评论+转发+推荐/收藏）。

### 3.9 长批次稳定性
10 个号以上（可草稿模式）连续跑：控制台界面不卡顿、日志区滚动正常；`logs` 完整；结束后 Edge 调试窗口关闭、`.browser` 被清理。

## 4. 回报格式

请按下面格式回报（每项一行）：
```
[编号] 通过/失败/已调整 —— 现象/关键日志 —— 如有修改：文件+改动摘要
```
另附：常规模式 vs 实验切号模式的耗时对比；所有失败项的 `logs\gui-*.log` 片段和 `.tmp\sph-shots\`、`logs\diag\` 截图。

## 5. 回滚

整合包是独立目录，回滚＝继续用旧版目录。新版产生的数据可用 `迁移旧版数据.cmd` 反向思路手工复制 `workspace\.data`、`publish-history` 回旧版（旧版不认识回执新增字段，但不影响使用）。


