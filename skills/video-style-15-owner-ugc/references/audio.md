# 配音、配乐与剪辑入口

本系列默认 Fish Audio drama-3、东北男 c3f9566c861b4c87aa5ec1e8bce058e0，原调，1.0 倍。像给朋友解释眼前的用车细节，先说看到什么，再轻落在判断上。按用户锁稿合成，保留原始人声；识别字词后剪气口，复核否定词、车型和动作词。记录模型、音色、输入文本、输出采样率/声道、句首预留、气口缩短量、变速、输出编码和归一化目标/实测值。终轨重新对字、动作和真实同期声。历史 demo 仅有 48 kHz 单声道 AAC 最终混音，缺少独立人声、BGM 和现场声，历史合成参数、曲名、推子及原始气口不详。

找曲、核界两条命令在本 Skill 根目录运行；其余旧包命令相对已部署的 3Q 工具根目录。工具与凭据由接手环境提供。原包内有这些脚本，本交接包不重复分发公共运行时。

- 找曲：python scripts/find_bgm.py --root <公司新BGM库> --query <查询词>。精确筛曲目级「抖音热门」，比较实际乐句开头和人声空间。偏温暖、松弛、克制的吉他或稀疏钢琴，随题调整。选定记录录音 ID、实际母带、源入出点和首个听点。用户锁定曲目时先核来源和可用段。
- 核原段：python scripts/bgm_segment_bounds.py <录音ID> <段ID> <源入> <源出> <使用秒数> --root <库>。此脚本只验证整段吻合。延用同一录音母带时探测母带时长并实际解码所选连续区间，记录范围和试听位置。
- 配音与对词：python src/fish_client.py tts --text <文字文件> --output <原始音频> --voice dongbei_male --profiles <账号配置> --model drama-3；asr --audio <人声> --output <词时码>。src/pause_editor.py edit 接 --audio、--asr、--script、--report、--output；按实际气口设置后试听重音。具体参数类型以部署版 --help 为准。
- 混音：python src/mix_planned_bgm.py <计划JSON> --project-id <本期ID> --stem <人声及同期声WAV> --output <混音WAV> --no-register（本地测试）。发布登记按环境流程。原入口读取已校验 tracks，输出 48 kHz、24 位，按人声动态压低并限峰约 −1.3 dBFS，生成 mix_plan.json。以对白高于底乐约 14–20 dB 起混，逐句用耳确认。真实关门、按键等关键原声可短时让出配乐。
- 40 秒内至多一首，40–60 秒可一或两首，60–120 秒至多两首，更长至多三首。有真实情绪转折才换。只在不同曲目交界设前曲末 8 秒淡出、后曲前 0.5 秒淡入，按转折词或重拍对齐。单曲维持连续乐句。用户指定无音乐时从干净分轨生成。

## 3Q 工作站接入与实测

现行 3Q 源码工作站的配音入口为 `python apps/3q-video/scripts/fish_tts.py --skill video-style-15-owner-ugc --text 带情绪标签稿.txt --plain-text 原稿.txt --output 新人声.wav`。音色在同目录 narration-profiles.json，确认东北男 ID 与首页一致。由工作站提供 DSH_HOME 和 Fish 配置，随包文件无需保存凭据。该入口请求 44.1 kHz 单声道 PCM，prosody speed=1.0、volume=0，temperature/top_p 均为 0.7，封装为 WAV。ASR 入口为 `python apps/3q-video/scripts/fish_asr.py --audio 新人声.wav --output 词时码.json`。参数描述是入口预设，旧片采用的实际请求和原始人声规格未归档。

本次公司库找曲实测返回 273 条带指定标签且可选的记录。以 RC-b8c63e852b69b94dc527 的库内乐段 SG-b8c63e852b69b94dc527-CLX1-00111-00129 验证 111–129 秒，边界检查通过；这首仅用于接口验证。273 条录音的 commercial_use 均为 unknown，库内可检索与商业发行许可分别登记。源片整混测得 −15.8 LUFS、LRA 2.1 LU、真峰 −1.3 dBTP，可供参考。重剪按本期人声与所选音乐实际混音。
