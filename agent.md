# 智能体操作指南（agent.md）

本文档面向接入本项目的 AI 智能体与自动化脚本，说明如何规范地**上传视频素材、补传封面、登记台账、查询状态与触发发布**。

> 代码修改与 Git 同步规则请遵循根目录的 `AGENTS.md`。本仓库为公开仓库，**严禁**将账号配置、凭据、浏览器目录、私人素材、发布台账（`发布管理.md`）或运行日志提交到 Git。

---

## 一、工作台服务地址与前置检查

本地工作台常驻运行在 `http://127.0.0.1:38176`（启动器默认 `38180`，请按实际监听端口访问）。所有接口仅接受本机 `Host` / `Origin` 请求。

执行任何写操作前，先调用以下只读接口核对服务与账号状态：

1. **查询发布池全量状态**：`GET /api/pool`
   - 返回当前北京时间 `now`、各状态计数 `counts`、排期配额 `quota`、异常列表 `issues` 及所有作品 `entries`。
   - 检查 `uploadSupported === true` 确认支持流式上传接口。
2. **查询平台与账号状态**：`GET /api/workbench/status`
   - 返回 `installed`（媒体工作台是否就绪）、`accounts`（已同步的微信视频号列表）、`douyin.accounts`（已配置的抖音账号 `key` 与 `label`）以及 `activeRun`（当前运行中的任务）。
   - 若 `activeRun.status === "running"`，**禁止并发触发新发布任务**。

---

## 二、上传新素材（推荐：HTTP 接口）

通过 `POST /api/entry/upload` 使用 `multipart/form-data` 一次提交成片、封面、文案与发布范围。后端会流式写入临时目录、严格校验图片比例与格式、防止覆盖已有作品，校验全部通过后原子移入 `待发布/<目录名>/` 并自动在 `发布管理.md` 登记台账。

### 1. 请求字段说明

| 字段名 | 类型 | 必填 | 说明与校验规则 |
| --- | --- | --- | --- |
| `video` | File | **是** | 视频成片，支持 `.mp4` / `.mov` / `.m4v` / `.webm` / `.mkv`，最大 2 GB |
| `cover34` | File | 否（发前必填） | 3:4 竖封面，JPG 或 PNG，≤ 20 MB，像素宽高比必须严格等于 `3:4`（如 `1080×1440`） |
| `cover43` | File | 否 | 4:3 横封面，JPG 或 PNG，≤ 20 MB，像素宽高比必须严格等于 `4:3`（如 `1440×1080`） |
| `copyFile` | File | 否 | 文案文件（`.txt` / `.md`，UTF-8 或 GB18030）；传入后优先于表单文本字段 |
| `scopeFile` | File | 否 | 发布范围文件（`.txt` / `.md`），保存为 `发布范围.txt` |
| `folder` | Text | 否 | `待发布/` 下的作品目录名；留空时按 `title` 或视频文件名自动生成。若该名称已存在于任意状态目录将返回 `400` 防覆盖 |
| `title` | Text | **是**（或文案内提供） | 发布标题：**上传时必须严格控制在 8–16 个字符之间（含标点、空格、字母、数字）**；不符合范围将直接返回 `400` 禁止上传，须修改后再试 |
| `shortTitle` | Text | 否 | 微信视频号短标题（填写时须控制在 **8–16 个字符**，含标点） |
| `body` | Text | **是**（或文案内提供） | 发布文案 / 简介正文：**必须控制在 55 个字符以内（含标点、空格、字母、数字）**；超出 55 字将被禁止上传，且勿包含本地路径、LUFS 或内部核验备注 |
| `tags` | Text | 否 | 话题标签，空格分隔（建议 5 个，含 `#3Q` 或 `#3Q智能` 均可） |
| `comment` | Text | 否 | 评论区问题 / 首评（解析器会与正文隔离，不会混入发布正文） |
| `copyText` | Text | 否 | 完整 `发布文案.txt` 原文（传入后直接作为文案保存，优先于 `title/body/tags`） |
| `scope` | Text | 否 | 发布范围文本（例如 `仅发布：微信视频号「示例频道」`） |
| `accountTier` | Text | 否 | 用户明确指定「一级号」或「二级号」时，传对应级别。先从工作台状态的 `accountGroups` 核对配对和 `available`，可同时传 `expectedDouyin`（抖音 key）、`expectedLabel` 和 `expectedWechat` 防止分组变化。同一份素材将登记到一对账号。不要同时传单独账号、跳过视频号或另指定平台范围 |
| `wechatAccount` | Text | 否 | 指定微信视频号昵称（写入台账为 `<昵称> 未提交`，发布时自动做防串号校验） |
| `skipWechat` | Text | 否 | 传 `1` 或 `true` 时，台账微信视频号列记为 `不发布` |
| `douyinAccounts` | Text | 否 | 允许发布的抖音账号列表，支持 JSON 数组（如 `["demoA"]`）或逗号分隔；**未包含的抖音账号自动记为 `不发布`** |
| `note` | Text | 否 | 台账备注 |

### 2. 成功响应示例（HTTP 201）

```json
{
  "ok": true,
  "entryId": "待发布/示例车型_深度评测",
  "folder": "示例车型_深度评测",
  "title": "2026款示例车型深度评测，到底值不值得买？",
  "ready": true,
  "missing": [],
  "warnings": []
}
```

- 上传后务必检查返回中的 `ready`、`missing` 与 `warnings`：
  - 若 `missing` 非空（如缺少 `3:4 竖封面` 或 `发布文案`），需补齐后才可发起自动发布。
  - 若 `warnings` 非空（如话题不足 5 个、缺少 `#3Q` / `#3Q智能` 或正文疑似泄露内部备注），应修正文案后再发布。

### 3. 调用示例

**Python（无第三方依赖，或使用 `requests` / `curl.exe`）**

```powershell
# 使用 Windows 自带 curl.exe 上传完整作品包（标题 8-16 字，正文 <=55 字）
curl.exe -X POST "http://127.0.0.1:38176/api/entry/upload" `
  -F "video=@D:\exports\demo.mp4" `
  -F "cover34=@D:\exports\cover_3x4.jpg" `
  -F "title=示例车型深度体验，到底值吗？" `
  -F "shortTitle=示例车型深度体验值吗" `
  -F "body=这是一段精简后的多平台发布简介正文，控制在55字以内。" `
  -F "tags=#示例车型 #3Q智能 #新能源 #汽车评测 #硬核科普" `
  -F "wechatAccount=示例频道" `
  -F "douyinAccounts=[\"demoA\"]"
```

```python
import subprocess, json

cmd = [
    "curl.exe", "-sS", "-X", "POST", "http://127.0.0.1:38176/api/entry/upload",
    "-F", r"video=@D:\exports\demo.mp4",
    "-F", r"cover34=@D:\exports\cover_3x4.jpg",
    "-F", r"copyFile=@D:\exports\发布文案.txt",
    "-F", "folder=示例车型_深度体验",
]
result = json.loads(subprocess.check_output(cmd, text=True, encoding="utf-8"))
assert result.get("ok"), result
```

---

## 三、补传封面与直接写入目录（离线/本地方式）

### 1. 为已有作品补传封面

当某个作品已在 `待发布/` 或 `发布中/` 且缺少 `3:4` 或 `4:3` 封面时，调用：

- `POST /api/entry/cover?entryId=待发布%2F作品目录&slot=34`（或 `slot=43`）
- `Content-Type: image/jpeg` 或 `image/png`，请求体为图片原始二进制字节（≤ 20 MB）。
- 该接口默认**不会覆盖**已存在的同比例封面；如需替换已有封面，可显式附加 `&overwrite=1`（先校验新图尺寸编码无误再原子替换）。

### 2. 直接写入本地目录的规范

若工作台未启动、需由智能体直接落盘文件到 `待发布/<作品目录>/`，必须满足以下目录结构：

```text
待发布/<作品目录>/
├── <成片名>.mp4           # 建议每目录只放最终交付成片 1 个
├── 封面_3比4.jpg          # 必填：严格 3:4（JPG/PNG，扩展名须与真实编码一致）
├── 封面_4比3.jpg          # 选填：严格 4:3（若存在则自动参与双封面校验）
├── 发布文案.txt           # 必填：UTF-8 编码，见下方标准模板
└── 发布范围.txt           # 选填：明确限定账号或「不发布」规则
```

**标准 `发布文案.txt` 模板**：

```text
发布标题
这里写发布标题（上传须 8–16 字符，含标点）

视频号短标题
8到16字短标题（选填）

简介
这里写精简后的发布文案（上传须控制在 55 字符以内，含标点）。
严禁在正文写入本地路径、混音参数或内部核验备注。

评论区问题
这里写互动引导问题（可选，不会被混入正文）

话题
#话题1 #3Q #话题3 #话题4 #话题5
```

> 说明：话题中包含 `#3Q` 或 `#3Q智能` 均可；解析器已兼容纯文本、Markdown 标题（`## 简介正文`）及中文方括号（`【发布简介】`），并会自动忽略 `制作与合规核验记录`、`物料与合规核验备注`、`指定发布范围` 等内部段落；但为稳定起见，智能体生成文案时应优先输出上述标准纯文本模板。

直接落盘后，若工作台在线，建议调用 `POST /api/entry/status` 将该作品写入 `发布管理.md` 台账。

---

## 四、其他常用管理与发布接口

所有 JSON 接口均需 `Content-Type: application/json`，且仅限本机调用：

| 接口 | 用途 | 关键参数 |
| --- | --- | --- |
| `POST /api/entry/copy` | 在线修改作品的 `发布文案.txt` 并同步台账标题 | `entryId`、`title`、`shortTitle`、`body`、`tags`、`comment`、`scope`（或 `copyText`） |
| `POST /api/entry/settle-overdue` | 将已过排期时间的 `已排期` 条目转为 `已发布` 并按需自动归档 | `entryIds`（可选数组，留空处理全部逾期项）、`autoArchive`（默认 `true`） |
| `POST /api/entry/status` | 更新或新增 `发布管理.md` 台账行 | `entryId`、账号列名（如 `微信视频号`）、`备注`、`title` |
| `POST /api/entry/move` | 流转作品目录并同步更新台账路径 | `entryId`、`targetState`（`待发布` / `发布中` / `已经发布`） |
| `POST /api/douyin/publish` | 触发抖音发布或预检 | `entryId`、`accountKey`、`schedule`（可选 `YYYY-MM-DD HH:MM`）、`aiDeclaration`、`dryRun`、`coverHashes` |
| `POST /api/workbench/publish` | 触发微信视频号发布、草稿或预检 | `entryId`、`account`、`mode`（`publish` / `draft`）、`schedule`、`declareOriginal`、`dryRun` |
| `POST /api/workbench/collect` | 触发微信视频号播放与互动数据采集并更新复盘看板 | `accounts`（可选逗号分隔昵称，留空采集全部已配置视频号） |
| `GET /api/analytics/summary` | 读取视频号与抖音复盘看板汇总指标 | 无 |
| `POST /api/run/cancel` | 中止当前本机直接托管的运行中任务 | `{}` |
| `POST /api/maintenance/cleanup` | 清理历史 `console-batches` 缓存与临时文件 | `{}` |

---

## 五、智能体安全与防误发红线

1. **严禁覆盖已有作品**：上传前勿重用已存在的目录名；封面若需替换必须由人工确认后手动处理。
2. **先预检、再发布**：不确定账号登录态或素材完整性时，先传 `"dryRun": true` 执行预检。
3. **尊重范围拦截**：若台账或 `发布范围.txt` 标明某账号为「不发布」或限定了具体视频号，严禁强行传 `forceAccount: true` 绕过。
4. **严禁盲目重试 `needs_verify`**：若任务状态返回 `needs_verify`（已点击发布但平台列表暂未检索到），必须先到对应平台后台核对作品列表，禁止直接重发造成重复内容。
5. **字数硬约束（上传前置拦截）**：
   - 上传新视频素材到工作台时，**发布标题必须严格控制在 8–16 个字符之间（含标点、空格与中英文数字）**；若填写视频号短标题同样须在 **8–16 个字符**内；
   - **发布文案（简介正文）必须控制在 55 个字符以内（含标点与字符）**；
   - 不满足上述字数要求的素材会被接口拒绝入库，智能体须先精简改写文案后再上传。已有历史作品发布到抖音时标题亦必须严格 `< 30` 字。
6. **发布时间规范**：
   - 抖音定时发布须提前至少 **2 小时**且在 **14 天内**，同一抖音账号相邻发布间隔须超过 **6 小时**。
   - 微信视频号定时发布须提前至少 **10 分钟**。
   - 所有时间均按**北京时间（UTC+8）** `YYYY-MM-DD HH:MM` 格式填写。
