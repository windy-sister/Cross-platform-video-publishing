# 共享素材库接入

以用户提供的「新素材库」根目录为准。本次 Windows 路径为 `Z:/公共素材/新素材库`，其他机器先定位当前可读的映射。先读库根 `AGENTS.md`，再读 `管理数据/规范/ai-material-library/SKILL.md` 以及 `references/检索规则.md`、`references/Skill素材方案.md`。在本地工作区生成剪辑与交付文件。

## 文案与风格

在 `能力素材/Skills/条目` 下读取各条目的 `manifest.json`。先用项目锁定版或用户指名版，其次用 `recommended_version`，然后打开 `releases/<版本>/SKILL.md`。

- `short-video-copywriting` 是中文版短视频文案入口。汽车题材读取相应版本的 `references/automotive.md` 与 `references/writing.md`。需要结构化交接时按 `references/motion-tts.md` 获取逐句 `text`、`est_sec`、镜头意图和屏幕字，再按实际画面或声音调整镜头长度。文案估时仅用于排剪。保留用户定稿。
- `video-style-15-owner-ugc` 的 `references/editorial.md` 和 `references/flash-review.md` 提供车主主观视角、动作承接、大字幕和防跳闪的编辑依据。明确点名车主端或绑定账号时继承其适用的样式与时长。用户仅要求本地裁剪时使用本 Skill 的本地渲染流程。仅在明确要求用 3Q Video 制作时走宿主接入流程。

## 选材与追溯

按车型、场景和完整动作检索，优先用户供片和索引中来源、权限与视角清楚的实拍。库服务可用时查看检索状态，再用镜头检索和精确定位。服务不可达时使用库中最新的可读索引，必要时读取视频及镜头快照 `管理数据/索引/videos.json` 和 `管理数据/索引/video_segments.json`，按 `id` 和 `asset_id` 对应，记录实际覆盖范围。确认实际源路径、源时间码与画面。检索候选不等于可上片，按当前任务用途核对素材权利与限制。

在时间线的镜头对象中保留 `asset_id`、`segment_id`（如有）、`sha256`、`rights` 以及备注。用当前库根定位索引中的相对路径。镜头区间以实际打开的文件为基准，子片段另记原长片偏移。来源不明、车型无法确认或缺核心动作时，补找同车实拍或缩小文案主张。
