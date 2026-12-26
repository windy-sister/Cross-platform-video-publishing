# 036 v3.2 · 纯二维工程

先读主入口的审稿规则。新项目用 scenes，从本期问题和已审文案出发。兼容入口 n70-reference 只重放历史工程。下面的工具由智能体按需调用，无需用户填写配置。仅参考文案或布局时，无需安装依赖。

## 最小运行与复检

解压到本地。在包根使用 Python 3.12 和 requirements.txt。Pillow 读取透明层，NumPy 和 OpenCV 检查整车来源，imageio-ffmpeg 提供编码器。字体默认微软雅黑粗体与 Arial Bold，也可用 N70_FONT、N70_NUM_FONT 指向合法字体。以下命令使用历史字幕的二维技术测试，输出路径须未占用。

```sh
python scripts/qa.py examples/turn.json plan-review.json
python scripts/render.py examples/turn.json turn.mp4
python scripts/qa.py examples/turn.json final-review.json turn.mp4
```

[气室开闭](../examples/air.json)、[高速风阻](../examples/drag.json)、[俯视转向](../examples/turn.json)均为可独立运行的基础图解，不含历史车图。新版[手机预览](../036-创作参考.html#studies)使用历史项目图层，另见[参数和素材摘要](visual-studies.json)。后者用于学习，不作新项目的直接渲染输入。新题按实际项目另存计划。路径相对计划目录，禁止直接在共享库运行或修改已登记文件。用 `python scripts/segments.py plan.json preview.mp4 --shots 2 3` 无声预览指定镜头，镜号从 1 开始，使用全片时间并保留相邻转场。`python scripts/stills.py plan.json frames-check --frames 0 42 90` 输出指定全片绝对帧和对照图，省略 --frames 自动抽取镜头起止、中点、转场边界和触发帧。转场前半段会提前显示下一镜，字幕在中心切换。正式渲染时重新混音。项目顶层 `cache: true` 可在 .036-cache 中缓存无损 PNG 帧，磁盘占用可能较大，默认关闭。脚本、字体、图层、相邻镜头、起始帧和主题变更会使相关缓存失效。更换音频后重做关键词对齐。

## 美术、机位和素材来源

[历史镜头库](gallery/打开动态预览.html)包含 10 个项目的原片片段。artboard.py 在每镜的“选镜参考”里按标题、解释目标、动作和组件提供最多两条自动建议。可由智能体在分镜用 gallery_ids 指定编号列表，例如 [8, 2]，用 [] 跳过。没有匹配时自由设计。建议不参与渲染，路径相对 Skill 根目录。无法播放时打开静帧，结合[索引](gallery/原片索引.json)里的 note 和 adapt 理解动作和换题方法。

定稿后先由智能体设定本期 art，在同一套风格下决定每镜的变化。art.look 给整体风格，lighting 定主光色温和方向，texture 定材质，palette 的 base、mid、ink、accent、flow 使用六位十六进制颜色，控制底色、渐变、文字、强调和路径。历史组件内部部分颜色有独立语义，需另看实帧。镜头可写 purpose、fixed、action、environment 和 space，说明目标、固定参照、变化、环境与留白。

`python scripts/artboard.py plan.json art-tasks.json` 按本期方案输出每镜任务及空景与车图提示词。顶层 vehicles 以车辆代号为键，每辆填 model、trim、paint、rims、lamps、reference 和 source。镜头用 vehicle 指向代号，缺省 main。传入第三方参考文件并实际调用图生图工具的责任在制作方，任务清单不等于生成回执。

整车读[车图验证](car-generation.md)。在合成前跑 `python scripts/provenance.py plan.json review-board`，输出多机位对照图，核对输入、原图、透明层和回执。项目中如有整车，渲染器和质检都会核验。禁止在自由图层或背景里藏入裁剪车图。图解底色由代码单独绘制，不再回退到 N70 的湖畔或机械台。新题不用 stage。使用 AI 空景、foreground、整车或默认 AI 来源的图片部件时，在首个涉及 AI 的镜头设 first_ai 为 true。显式标注 ai 为 true 可声明其他 AI 图层。纯代码镜头不加。首次预显时自动提前至转场起点。所有示意说明放 note，避免复写 AI 字样。

### 从解释目标选画面

先看[机位和透视选择](camera.md)。artboard 默认给出每镜 AI 空景任务，即使 environment 还没写。可用 environment 和 space 改写环境与留白，用 purpose 描述解释目标。智能体按构图合并同场空景任务，并核实建议。view 是机位代号，car_view 是传给生成工具并写入回执的原文，二者描述同一个姿态。使用任务中返回的车图机位原文作为 car_view。整车必须有 car、car_record、car_view、background 四项。禁止把提示词当回执。

- art.background_mode 或单镜 background_mode 选 ai 时必须传入实际空景。licensed 需要独立空景和 background_source，保存来源和授权依据。没有 AI 层的授权空景无需声明。studio 为程序棚景，diagram 为图解底色，适用于独立部件与读数。兼容旧图解时未指定类型且没图会提示待复核。新项目选择 AI 空景时显式写 ai，避免空景未到位就输出。
- scrim 是顶部与底部的遮罩强度，取 0–255。scene_push 是背景额外推近比例。若地面必须精确对齐，不要单推背景。侧面或停驻车可开 glint，行驶可用带透明通道的 wheel_texture。只使用与本车轮毂一致的素材，默认在合格生成车层上按标定拆轮。
- typography 支持 at（标题锚点）、align（left / center / right）、size、min_size、width、second、second_size、line_gap、subtitle_y。位置是 1080×1920 像素坐标。启用后重跑安全区检查，避免标题、副题、字幕压到说明目标。

| 镜头 | 标定与控制 |
| --- | --- |
| overhead | 正俯视，车头向上。axles 依次为前后轴距车图上边占图高比例、轮距占图宽比例。front_fixed 为 true。front_deg 和 rear_deg 为前后轴等效角，左正右负。wheelbase 与 track 为同单位的轴距和轮距。rear_at 为后轮开始变化的镜内比例。open_at 为开窗帧。可用 yaw_at 和 yaw_deg 演示跟拍下的航向变化，不作轨迹测量 |
| cutaway | 显式写 view。interior 为同画布透明机构图，window_mask 用黑保留、白揭示，structure_source 写结构依据。reveal 为起止帧，restore 可选，须在揭示完成后。wipe 可沿竖向打开。用 center 和 width 统一定位车与机构 |
| wind | 正侧、车头向右、水平跟拍，沿用 drive 轮心、速度、接地点。horizon 为路面起始行，moving_road 可关。v1、v2、unit 给两档相对风速，beats 依次显示基准、加速与结论。speed 是画面位移速度，与标注的物理量分开，变化比例应一致。流线仅作原理示意 |
| reservoir | 三气室的原理剖面。valves_at 控制闭阀起帧。可加与画布同尺寸的透明 mechanism 外壳。不要从气室动画推出实车刚度或响应速度 |
| hero | view 选 top 或 underside 时以 center 定位垂直车图。其他视角按地面接触点定位。换视角另生图，借轮心、车轴或相同轮廓交接 |

## 干声与词级触发

口播用已审稿，配音调用由宿主完成。开启 narration 并填写 narration_path。从已审稿选关键动作的触发词。同一句里的后续动作可以沿用前一动作的进度或按实际帧号编排，不为对时补写口播。新配音、更换分句或增删停顿后必须重新对齐。

```sh
python scripts/storyboard.py draft.json timed.json --words words.json
python scripts/storyboard.py draft.json timed.json --model 本机模型目录
```

两条命令任选一条，输出与源计划放同一目录。第一条使用来自真实干声的词级时间戳，JSON 根对象含 audio_sha256 和 words 数组，每项为 word、start、end（全片秒数），可附 probability。第二条依赖另装 faster-whisper 与已下载的本机模型，不上传语音，不自动下载权重，同时另存词表。顶层 glossary 可写本期简体中文术语，approved_text 可放已审原文。脚本把识别和定稿的差异及时间写入 alignment.transcript_check，需复听核实，不会擅改口播或字幕。

仅在使用可选的 anchors 字段时，提供三个按时间递增的关键词，映射为 drive（engine、electric、awd）或 beats（compare、bill、interval、charging、years、steering、weekly、energy、drag、wind）。例如 `"anchors":["发电","带动","电机"]`。词组可跨多个识别词，使用首词起点。单个图层可设 keyword。字幕可设 phrases 数组，每项含 on 和 text，显示至下一条或镜末。重复词用 `{"word":"车轮","nth":2,"offset":-2}` 指明镜内第几次及帧偏移。未命中、歧义、低置信或超界时先复听，不能编造时间。输出 alignment.matches 供核对。无语音时直接用帧号。

## 组件与排版

坐标为 1080×1920，24 fps。整片 frames 需为 192–4320，宿主时长约束优先。每个 shot 至少有 kind、title、frames，镜头总长与全片一致。lead 是条件，align 可选 left、center，result_title 按结果帧替换。主标题和 subtitle 支持自动缩放与两行显示，过长时拆句，原稿正文保持不变。字幕 cues 含 start、end、text，按镜内帧先闭后开。三个 beats 为镜内递增帧。新组件和原有组件可自由组合。

| kind | 使用方法 |
|---|---|
| hero | 停驻车。car、car_record、car_view、background 必填。width、zoom 控制推近，x、ground 控制位置。fade_out 为车层消隐起止帧，后面可放独立机构 |
| drive | 使用相同车图证据，限定正侧面，side_view 为 true。wheels 每组依次为轮心横向占车图宽、纵向占车图高、半径占车图宽。整车宽度按 width 标定。轮心必须在合格生成图上实测 |
| engine / electric / awd | drive 数组为动力开始、第二级、完成三帧。wheel_dps 为示意每秒顺时针角度，可调，跨镜保留轮相位 |
| damper / chambers / suspension | 弹簧减振器用 travel 和 period 控制行程像素与周期秒数。气室用 valves_at 指定关闭帧。suspension 为历史结构示意 |
| gears / differential | 两个 teeth 齿数和主动轮 speed_deg。等齿开放式差速器用 bias 设归一化左右差，范围 0–1 |
| steering | front_deg、rear_deg、wheelbase、track。front_fixed 为 true 可锁定前轮，rear_at 指开始切换的镜内进度。只有核实几何条件才用于具体车型 |
| drag / charging | drag 用 v1、v2、unit 比较其余条件一致时的空气阻力。充电示意用 power_kw、low_v、high_v 做理想直流计算 |
| layers | 自由编排的纯图层镜头，允许在其他组件上叠加同样的 layers |
| compare / interval | compare 用两组 rows 名称和数值及共同 unit。interval 用 distance、base、upgrade、scale，换状态保持比例 |
| route / energy | route 需要七位 0/1 字符串 days、起始帧 calendar、value、caption。energy 用 source 为 oil 或 power，正数 rate 和 usage |
| weekly / years / bill | weekly 核对 oil、power、weeks 和 annual_value。years 需要 price、annual。bill 提供两行 rows、total 和 caption，跨镜须核对单位与金额 |

普通行驶用 track=1，facing 指定车头朝向 left 或 right，省略 speed 即按每秒 6.6 圈计算并启用轮辐和路面运动模糊。新题不要复制旧例中的慢速数值。自编动画按投影半径 r 计算每秒路程 2πr × 6.6，常用每秒 5 至 8 圈。高帧率渲染按实际采样间隔算旋转和曝光，回看车道线与轮辐。

显式 speed 为相对路面像素每秒，正值朝右，0 表示停车。保留原速度曲线和 road_test 指定的速度。仅在低速挪车等特殊场景使用 `[[0,0],[48,180],[96,0]]` 这类缓慢起停。track 为跟拍比例，1 表示车身位置不变。road 控制路面标线，bounce 设车身起伏像素。相邻同车同尺度同机位可用 continue_drive 续接。车辆转角取决于积分路程与轮径，和镜头推近无关。

## 分层及动态文字

layers 每项有 kind、start、end，按数组顺序绘制。plane 默认 front，back 放在主体后。at 是起始坐标，by 是移动量，duration 为动作帧数，linear 为 true 时匀速。颜色用 color，宽度用 width。可在本期代码中扩展，组件名不限制自定义表现。

- part 需透明 src 和 role（part、mask 或 environment）。pivot 是图层内归一化铰点，at 是其在画面中的坐标。rotate 为逆时针角度，scale 为终点缩放，alpha、to_alpha 控制透明度。可实现车门绕铰点打开、部件拆合、灯光变化。attach 与 label_at 绑定移动部件标注。parallax 使用相对路程控制横向循环。
- line、path、pointer、arrow 支持 points 路径，按总长度推进。text 的 text 为前缀，from、value、digits、unit 动态生成读数。dial、meter、cells 通过 fraction 表示目标比例。reflection 与 sparks 用 width、height 限定区域。
- 当前组件假设结构和轮心经过标定。车门打开需有本期独立门层与门后内饰，不能靠旋转整车伪造。透明化前补好遮挡区域。复杂转向、非正侧行驶应另做符合投影的二维分层，禁止强行套用正侧圆轮。

## 转场与交付

首镜 cut。后镜 transition 按语义选择，transition_frames 为 6–16 帧，前后镜至少 16 帧。hub、canopy、route、scale、lift、account 保留原来的轴心、斜向、路线、标尺、上下和账目衔接。focus 以 focus 坐标为中心揭示，shape 用圆角遮罩，trace 沿 trace 点列展开。split、gather、curtain、occlude 为分开、合拢、纵向揭示和遮挡。fade、light 控制溶解和明暗。match 用相同车层和尺寸做环境匹配。inherit 需要前后相同的 carry 文本和单位，carry_at 分别给出起止坐标。真正的部件拆分与重组另用 part 独立设定 by、rotate、scale。没有共同信息时直接切。

开启 bgm 时设置 bgm_path、bgm_volume，默认线性幅度 0.14。短音轨尾部补静音，长轨截到片长。先按真实口播安排总帧数，避免切断语音。宿主的 THREEQ_ASPECT、THREEQ_MIN_SECONDS、THREEQ_MAX_SECONDS、THREEQ_SUBTITLES、THREEQ_BGM、THREEQ_NARRATION 优先。先查计划和最终编码，再人工复听、看片。复核提示与自动检查分开，缺少来源、真实视角、授权或听看证据时不得宣称通过。
