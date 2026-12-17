# 036 N70 实景舞台与自由动效速查（v3.5.0）

**核心原则：讲解具体汽车车型 + 该车型的真实机械原理/结构；内置动效只是参考积木，强烈鼓励智能体为每台车自由创作专属 2D 动效，彻底拒绝 PPT 感。**

## 1. 必守硬规则（`qa.py` 前置拦截）

- **具体车型实车必现**：正式成片（≥4 镜且 ≥25s）必须包含目标车型的实车镜头（`hero`/`drive`/`wind`/`overhead`/`cutaway` + `car`），车型应参与解释，开头和收尾跟随口播对象。按[联动接口](vehicle-link.md)启用 `vehicle_link`。
- **拒绝纯色 PPT 底板**：≥5 镜正式成片中，**超过 50% 的镜头必须有带纵深与冷暖光影的暗调实景/工业空景 `background`**（汽车车间钢架、夜间试车场、俯视城市道路、测试弯道等），引擎自动叠加轻暗幕（`mid_scrim=92`，可用 `mid_scrim` 按需微调）。
- **拒绝纯文字流程图堆砌**：严禁连续使用纯文字方框流程图（`flow` 全片最多 1 镜，优先不用），把概念转化为具象机械、物理粒子、实车姿态或场景动画。
- **严禁张冠李戴**：没有空气悬架的车绝不能硬套 `suspension`（它会画气囊）；没有内置匹配组件时，直接用 `custom` 自己画！
- **统一 N70 包装**：每镜必填以具体车型名开头的 `section`（如 `"凯迪拉克 CT5 / 磁流变阻尼"`）、左对齐标题、右下角单行 `note`；相邻镜禁止复用同一静帧背景，单张背景占比 ≤ 38%。

## 2. 王牌组合：「原生真动车引擎 + `overlay_module` 自由 2D 叠加」（强烈推荐）

**核心原则：整车必须由 Skill 原生引擎驱动（轮子真转、路面跟拍、四轮真转向、绝不穿帮），自由 2D 动效通过 `overlay_module` 或 `layers` 叠加在活车上方！**

1. **有整车的镜头**：使用 `drive`（正侧拆轮真转动 + 路面跟拍 + `bounce`）、`overhead`（俯视开轴窗 + 四轮转角胎纹）、`hero`（停驻 + `zoom` + `glint`）或 `cutaway`（局部透视），并直接挂载 **`overlay_module: "ov_xxx.py"`**（导出 `draw(im, d, u, n, f, s)`）在活车上叠加引线、高亮圈、扭矩分配条、受力箭头或阻尼波形：

```json
{
  "kind": "drive",
  "purpose": "识别制动盘如何随轮转动",
  "fixed": "后轮中心与轮拱",
  "action": "轮辐渐隐，原轮心揭开制动盘",
  "next_subject": "制动钳",
  "bind": ["wheel0"],
  "side_view": true,
  "car": "car_side.png",
  "car_view": "正侧面水平视角，车头朝右",
  "car_record": "car_side_record.json",
  "wheels": [[0.24, 0.72, 0.11], [0.76, 0.72, 0.11]],
  "facing": "right",
  "track": 1,
  "bounce": 0,
  "glint": true,
  "overlay_module": "ov_features.py",
  "section": "Model 3 高性能版 / 底盘与电控",
  "background": "bg_track_side.png",
  "lead": "20英寸锻造轮毂与红色卡钳",
  "title": "刹车盘随轮转动",
  "frames": 192,
  "note": "行驶与结构标注示意",
  "subtitle": "压过颠簸路面时 车轮贴地吸收冲击"
}
```

2. **纯内部机械原理镜头（无整车）**：优先复用匹配的内置机械组件（`damper`/`gears`/`differential`/`reservoir`）或用 **AI 透明机械部件图（`layers` 的 `part` 铰点运动）+ `overlay_module` / `custom`** 合成高质感金属/流体/光效动图。**严禁在 `custom` 里用 Pillow 梯形/矩形手绘简笔画假车，也严禁在 `custom` 里把整车 PNG 当死贴图硬贴或硬旋转！**

```python
# ov_features.py / custom_xxx.py 通用骨架（im: 1080x1920 PIL.Image, d: ImageDraw, u: 镜内帧, n: 镜总帧, f: 全片绝对帧）
from layout import label, INK, WHITE, MINT, GOLD, SOFT, LINE
def draw(im, d, u, n, f, s):
    # 在 y=560..1460 安全舞台区叠加高精 2D 引线、光效、粒子、波形或仪表读数
    ...
```

## 3. 内置参考动效积木（仅在与当前车型真实匹配时选用）

| `kind` | 适用场景（严禁硬套不匹配结构） | 关键字段 |
|---|---|---|
| `hero` / `drive` / `wind` / `overhead` / `cutaway` | 实车亮相、侧视动态跟拍、顺逆风实验、俯视转向、局部透视 | 需传入实拍生成的透明车层 `car` + `car_record` + `background` |
| `custom` | **推荐** 任意车型专属 2D 物理/机械/结构动效 | `module: "xxx.py"` + `background`（暗调实景底图） |
| `layers` | 多透明部件 PNG 平移/缩放/旋转 + 动态读数/仪表盘叠加 | `layers: [{kind:'part'|'dial'|'text'|'cells'|...}]` |
| `curve` | 真实工况动态双曲线（阻尼响应、快充功率、扭矩曲线） | `series`, 可选 `threshold`, `x_label`, `y_label`, `summary` |
| `compare` | 双指标分格条对比（支持 `colors: ["gold","mint"]` 锁定语义） | `rows`, `unit`, `colors`, `summary`, `beats` |
| `charging` / `engine` / `electric` / `awd` / `suspension` / `gears` / `steering` / `route` / `energy` / `weekly` / `years` | 仅当当前车型确实具备该对应结构（如真有空悬气囊、真有增程器、真有后轮转向）时复用 | 详见 `runtime.md` |

## 4. 图片理解与多层次使用（灵活原则，不设硬配额）

- **先读图建档，再定分镜**：先识别每张上传实拍的机位（前 45° / 正侧 / 后 45° / 局部 / 内饰）与真实外观特征（车漆、轮毂、卡钳、灯组、套件）。用户给了多张不同角度实拍时，按口播内容顺势分配给对应机位，避免只用第 1 张而闲置其余好图；若只给了单张斜前图，不强行脑补看不见的写实车尾或车顶。
- **从整车进入细节。** 有行驶动作时始终用原生车层，把放大、遮罩和引线挂在实测轮心或车身锚点。轮辐跟轮转，固定件跟车身。局部切出时保留外轮廓和引线。
- **写实车体与 2D 工程视角双轨自由**：实车气场与动态行驶用写实透明车层；涉及 `top`（垂直正俯视：转向半径、泊车与窄路空间、四轮扭矩/传感器协同、座舱格局）、`underside`、`front`/`rear` 等结构或空间示意时，可根据参考图完整度自由选择写实车图或干净的 2D 蓝图/线框/半透车体，不硬套重流程。
