# 036 3.3.0 与 3Q 的接入

## 任务如何到达本包

3Q 流程卡选择平台、时长、音色、字幕和 BGM。写稿服务读取通用 short-video-copywriting 和 [本模板写法](copywriting.md)。原文成片沿用已确认文本。视觉偏好放进制作要求，不要混进口播框。宿主通过已登录会话控制报价和确认，模型密钥由工作站账号管理，不进入计划、附件和日志。

| 环节 | 责任方和输入 | 结果与恢复 |
| --- | --- | --- |
| 定稿 | 3Q 对话或派单服务。生成稿由 prepare_video 提交 topic、script。批量给 items，每条独立，count 与条数一致 | 只展示方案。用户已有定稿时沿用原文，未确认不执行付费步骤 |
| 报价和确认 | 网页请求 api/generation-quote，展示条数、音色、开关和绿电。报价返回 id、count、total、expires。确认后由网页以 quote 对应报价 id 请求 api/confirm-generation | 以任务卡状态为准。报价变化回到确认页，网络中断先查原任务，避免重复提交 |
| 制作 | 工作站准备已确认版本。读取任务内 3q-runtime.md、3q-brief.json、confirmed-script.txt 和本包主入口。按 [分镜规则](visual-intent.md) 整理要求 | 仅处理该任务可访问的附件和素材。若不清楚实拍或授权来源，补查或向用户说明缺口 |
| 画面 | 通过 stage_production_upload 核对本条实拍。用 generate_production_image 或 generate_production_images 分开提交整车与空景。vehicle 使用本次确认的 uploadId 或任务内 reference 二选一，并给出 model、source、view、prompt。background 只写空景描述 | 保留 car、car_record、car_view 与背景 name，按返回值入镜。保留参考图、生成原图及哈希。无权限、无模型或回执不符时回到该步骤，禁止手编记录。封面单独用 portrait 和 landscape，按[封面设计](cover.md)分别做 3:4 竖版和 4:3 横版。宿主通用封面规范与本期汽车素材要求共同适用。保留 3Q 和单行 AI 声明，详见[排版与复核](cover-tool.md) |
| 时间轴 | 有旁白时 synthesize_production_voice 用确认稿与 cues，align_production_voice 对齐。根据实际音轨填镜内起止帧。无旁白按阅读时间排 | TTS 未完成时不要用占位音轨交付。脚本原生 24 fps，输出竖屏 1080×1920。推荐时长 60–120 秒，原生检查默认允许 8–180 秒，两端包含，超出先处理时长冲突 |
| 验收与回传 | 在任务目录运行下方命令。提供 final.mp4、plan.json、需要时的字幕.srt、封面、来源与制作记录和发布文案 | 拒绝结果定位具体镜头后重做。宿主另查正片回执、音频和重复画面，按流程交付后再看结算。不要自动发布 |

## 输入映射

独立计划中 subtitles、bgm、narration 分别对应字幕、音乐、旁白，显式布尔值优先于默认。原生入口的 THREEQ_SUBTITLES、THREEQ_BGM、THREEQ_NARRATION 若设置为 0 或 1，会覆盖计划。交付时核对宿主是否负责后混，避免双重混音。3Q 目前对汽车解说可按流程指定合成旁白。单独的无旁白网页开关在此版本未验证。不要把推荐音色当成授权。

- subtitles_enabled 默认开。关闭时 subtitles=false，另行跳过字幕排版和导出。为动作同步所需的音频识别仍可进行。
- bgm_enabled 默认关。关闭后不检索、生成、读取或混入音乐，保留旁白和动作音效。开启时查许可，独立计划用 bgm_path 和 bgm_volume，需预先准备好裁切、淡入淡出和人声避让。宿主后混时原生 bgm=false。
- generate_narration 独立默认关。启用时用确认的音色、语速与文本生成干声。已有原声文件只在明确选择时作为主音轨传入 narration_path 并设 narration=true，跳过 TTS。原生 narration 是载入音轨的标志。关闭并且不使用原声时无需音频文件。关闭开关不会消除原素材内烧录字幕和已混入的配乐。

## 离线入口

Python 3.12 环境按 requirements.txt 解析依赖，默认字体可用 N70_FONT 与 N70_NUM_FONT 指定。最小例仅检查渲染，不消耗服务。输出名需未占用。

```sh
python scripts/render.py examples/intent-smoke.json final.mp4
python scripts/qa.py examples/intent-smoke.json check.json final.mp4
```

正式工程使用任务内 plan.json 替代示例。接入 3Q 需要同时更新共享版本入口、参考文件、运行包和相应摘要。旧任务仍绑定既有版本。

参见 [最小需求示例](../examples/brief.json) 与 [离线验收记录](acceptance.md)。示例已手动转换为分镜，无需把 brief 当作渲染计划。
