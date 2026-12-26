# 跨平台视频发布工作台

Windows 本地工作台，集中管理抖音和微信视频号的作品、文案、封面及发布记录。支持按平台、账号和状态筛选，单条发布、批量排期和手动归档。

## 首次运行

建议使用 Windows 10 或 11、Python 3.11 及以上、Node.js 24、Google Chrome。视频号快捷登录还需桌面微信。请在项目根目录打开 PowerShell。

1. 安装依赖并准备运行目录。

   ```powershell
   py -3 -m pip install -r .panel/requirements.txt
   npm.cmd ci --prefix .\媒体工作台
   New-Item -ItemType Directory -Force .\媒体工作台\runtime\node, .\媒体工作台\runtime\ffmpeg
   ```

2. 将 Node.js 的 `node.exe` 和必要的运行库放入 `媒体工作台/runtime/node/`，将 FFmpeg 的 `ffprobe.exe` 及必要的运行库放入 `媒体工作台/runtime/ffmpeg/`。本地评论草稿功能另需在 `媒体工作台/runtime/models/` 下提供 `qwen2.5-3b-instruct-q4_k_m.gguf`。
3. 首次使用时复制 `.panel/douyin-accounts.example.json` 为 `.panel/douyin-accounts.local.json`，编辑后保存为 UTF-8。每个键是独立浏览器目录名，只能包含英文字母、数字、下划线和短横线。值由“抖音 ”和实际账号昵称组成。请勿将同一目录改给其他账号使用。已有台账时请保持账号列和顺序一致。
4. 初始化发布池并打开工作台。

   ```powershell
   py -3 -X utf8 .panel/init_pool.py
   .\打开发布池面板.cmd
   ```

## 使用

每条作品在 `待发布` 中使用独立文件夹，放入成片、`发布文案.txt`、`封面_3比4.jpg` 和可选的 `封面_4比3.jpg`。也可直接点击工作台顶部的「上传素材」按钮，在页面内拖拽上传视频、封面与文案并自动登记台账。在文案中分段填写发布标题、视频号短标题、简介和话题。登录对应平台并核对账号后再发起发布。

AI 智能体与自动化脚本接入方式（含 HTTP 上传接口、文案规范与防误发规则）见 [agent.md](agent.md)。

批量排期按每个账号每天最多三条计算，默认时段为 08:00、14:30、21:00，含周末。任务运行中请保持工作台打开。若提示已提交但未核验，请先核对平台记录再决定是否重试。

同一批中的视频号任务会共用工作台打开的助手窗口。每条上传前都会核对账号，身份匹配时继续发布，账号不符时按原流程重新选择运营者。最后一条视频号任务完成后正常关闭窗口，保留登录状态。提前停止批量或检测到未保存的作品时，可能会保留窗口供你核对。

## 数据与测试

仓库仅包含源码、界面资源、示例配置和测试。登录态、个人账号配置、发布台账、素材、日志、采集结果、依赖与运行程序保存在本机。迁移时请单独备份个人工作数据。请勿将账号配置、浏览器目录或访问令牌提交到公开仓库。

安装依赖后可执行以下本地测试。生成离线视频样本的测试需要额外安装 Python 包 `imageio-ffmpeg`。

```powershell
py -3 -X utf8 .panel/test_panel.py
node --test 媒体工作台/tests/*.test.mjs
& .\媒体工作台\tests\wechat-switch.ps1
& .\媒体工作台\tests\login-policy.test.ps1
```
