# 制作流程

```mermaid
flowchart LR
    A["0 选题"] --> B["1 事实核验"] --> C["2 口播稿"]
    C -->|"用户确认"| D["3 分镜表"]
    D --> E["4 素材"]
    D --> F["5 配音 + 时间轴"]
    F --> G["6 混音"]
    E --> H["7 渲染"]
    G --> H
    H --> I["8 质检"] -->|"有失败项"| H
    I --> J["9 交付"]
```

## 标准工程目录

```
<车型_主题>/
  script.json      口播稿：字幕原文（| 为分拍点）、朗读文本、情绪指令、句后停顿
  shots.md         分镜表
  sfx.json         动作音效事件
  film.py          场景代码（基于 fxkit，新建后即可运行）
  README.md        本工程运行步骤
  sheets/          档案 8 张制作表
  ref/             第三方实拍参考 + sources.json
  assets/          car_side.png / car_front_a.png / car_front_b.png / car_top_a.png / car_top_b.png / sets.png
  voice/           Fish 逐句干声
  qa/              单帧、关键帧、预览、图板、验收报告
  （生成）dialogue.wav  track.json  字幕.srt  mix_raw.wav  sound.m4a  mix_report.txt  成片_vN.mp4
```

## 各阶段

### 0 选题
近 7 天热度，列 3 个候选，选 1 个讲透。记录日期、来源和热度信号。

### 1 事实核验
车型后缀、年款、指导价、配置、CLTC/WLTC、官方标称；区分官方、实测、推算，推算写清假设。

### 2 口播稿（审稿门槛）
直接写进 `script.json`，**用户明确认可前不进入后续阶段**。

```json
{"text": "能加油，|为什么还要背着一块|七十六度的大电池？", "direction": "energetic, curious, crisp hook", "pause": 0.4}
```

- `|` 是分拍点（参考 `sheets/N70逐句时间表.tsv`），朗读时会去掉。每拍触发一次画面变化。
- 写法参考 N70：反差提问开场 → 价差 → 原理 → 用户场景 → 算账 → 反转细节 → 补充价值 → 回扣结论。

### 3 分镜表
审稿通过后填写 `shots.md` 和 `shots.json`。按本期问题选择必要场景，列清观察点、景别、动作、切点与声音。先跑 `python qa_kit.py mix <工程目录>` 核算预估秒数，再制作 3D 三帧与 3–5 秒样片，样片过审后继续。配音后按实际 track.json 复算。把最终转场时间写入 sheets/05背景转场.tsv。成片使用 `python qa_kit.py cuts 成片.mp4 8.6-9.4 20.5-21.8 --out qa/转场.jpg`，示例秒数换成本期区间，核对每行五个时点和切换前后各一帧，逐项记录证据。

### 4 素材
1. 第三方实拍参考（汽车之家、Wikimedia Commons 等，记录许可）。
2. 用参考图生成车图：正侧面（车头朝右）、平视正面 A/B、90° 顶视 A/B，白底后抠图（从四边 flood fill，白车身不会被抠穿）。
3. 生成 4 张写实场景（无车无人无字，竖构图），拼成 2×2 的 `sets.png`（每格 512×768 或更大）。
4. `qa_kit.py hubs assets/car_side.png` 校验轮心，红圈要贴住轮胎外缘。

### 5 配音 + 时间轴
```powershell
$env:FISH_API_KEY = "<密钥>"
python audio_kit.py speak <工程>          # 已有干声跳过；--force 3,7 重配指定句
python audio_kit.py track <工程>          # 24 fps；生成 track.json（含 marks_sec 分拍点）和字幕
```
分拍点按字数比例估算，看片后可手动微调 `marks_sec`。`track` 会打印时长预算偏差，超出 ±20% 先告知用户。读音写在 `meta.pronounce`；配音默认沉稳（rules §28）。换配音后 3D 不重渲：`fx.Renderer(..., warp_from="track_v1.json")`，场景里用 `c.osec` / `c.ou` 读 3D 序列。

### 6 混音
`script.json` 的 `meta.bgm` 填共享库曲目；`sfx.json` 写动作音效（road / thud / motor / whoosh / rise）。
```powershell
python audio_kit.py mix <工程>
```

### 7 渲染
`film.py` 里按句注册绘制函数，同镜跨句复用同一函数及全局时间：

```python
@R.scene(1)
def price(c):
    im = SETS.view(1, c.f)                        # 场景背景，缓慢漂移
    fx.head(im, R.model, "上市指导价")
    fx.title(im, "Pro 对比 Max", "差价 3 万元")
    for k, (name, val, col, w, n) in enumerate(ROWS):
        y = 630 + k * 399
        fx.txt(im, 95, y, name, 53, col, "lm", 630)
        fx.bat(im, 99, y + 90, w, 179, .72 + .28 * c.q(k), col, n, c.f)   # 第 k 拍到来时充满
    fx.note(im, "电池容量差 24 kWh   ·   配置也不同")
    return im
```

- `c.q(k)`：第 k 拍开始后 0.58 秒内从 0 平滑到 1，用来驱动分拍入场。
- `c.p`：本句进度；`c.u`：本句已过秒数；`c.f`：帧号（驱动流管、车轮、扫光）。
- 同镜跨句不重置运动。换镜时优先动作匹配，硬轮廓错位时避免叠化。

```powershell
python film.py --still 3.5   |   --keys   |   --preview 0 8   |   （全片）
```

### 8 质检
```powershell
python qa_kit.py probe <成片>
python qa_kit.py grid  <成片> track.json --per 5
python qa_kit.py mix   <工程>          # 画面配比
python qa_kit.py edges <成片>          # 文字出画线索
python qa_kit.py still <成片>          # 主体低变化线索
python qa_kit.py spots <成片> 3.4 30.1 70.8
```
按 `rules.md` 清单逐条过，失败项修完另存新版本。

### 9 交付
成片、字幕、音轨、关键帧图、验收报告、待核验项。发布需用户另外授权。
