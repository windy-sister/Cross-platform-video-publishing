# V2 五大核心光学与破框推演技法（对标原片级灰棚控光）

所有预处理脚本位于 [template/scripts/](../template/scripts/)，60fps 渲染原语封装于 [template/src/studio_primitives.cjs](../template/src/studio_primitives.cjs)。

## 1. 同机位受控分层资产（`layer_prep.py`）
单张死光 PNG 无法关灯或单独照亮曲面。开拍前统一运行 `layer_prep.py` 产出 `1:1` 像素对齐图层：
- `<prefix>_dark.png`：熄灭灯芯白斑、软膝压低烤死高光、将风挡玻璃与黑灯腔压沉至 `<24` 影棚暗度，留足动态扫光对比度；
- `<prefix>_clay.png`：双边滤波中性雕塑泥模（车身 `#868c95` + 玻璃/轮胎哑光深灰 `#343942`），配合 `clayToPaintReveal()` 实现“先白模讲规则 → 扫光褪回真漆点名车型”；
- `<prefix>_mask.png`：**纯车漆受光蒙版**（色相/明度分割 + 形态学黑帽提取钣金接缝黑线），确保扫光 `100%` 只落在车漆上，过门缝自动断开；
- `<prefix>_lamp.png`：独立灯具自发光层（支持成对亮暗图 ECC 对齐差分或单图灯腔提取）；
- `<prefix>_sil_warm.png` / `_sil_cool.png`：抗锯齿橙/青剪影层，用于多车同轮心重叠比轮廓。

## 2. 冷灰连续无影棚与几何锚点锁死（`greyCoveBg` / `drawAnchoredCar`）
- **冷灰无影棚 `greyCoveBg(dim, horizonY)`**：中性炭灰渐变（`#101216 → #58606c → #0b0d11`）+ 低饱和顶棚柔光漫射 + 双层轮胎接触 AO 暗影 + `3.2%` 极微弱地面漫射光，彻底告别商业看板式的蓝紫背景和浮夸强倒影。
- **零跳变几何锚点 `drawAnchoredCar(viewId, img, anchorX, groundY, refPpm, { lock })`**：读取 `anchor_align.py` 输出的 `anchors.json`，切换不同车型侧面时强制锁死 **`rearWheel`（后轮轮心）+ 真实毫米比例 `pxPerMm`**；切换正脸/车尾时锁死 **`axis`（车标对称中轴）+ 接地线**，观众视线零跳动。

## 3. 纯漆面曲率扫光、灯具调度与多区控光（零色块贴纸）
- **纯漆面曲率扫光 `sweepPaintLight(maskImg, crop, dest, sweepU, opts)`**：
  - 柔光带在机盖两端或后轮拱处自动按 `flareAtEnds` 随曲率放宽，可叠加 `creasePts` 折线亮芯；
  - 经 `destination-in` 裁剪于 `_mask.png` 后以 `screen` 叠回暗车，绝不把不发光的车漆涂成金色日行灯。
- **灯具导演调度 `lampChoreography(lampImg, crop, dest, state)`**：
  - `emitAlpha: 0` 熄灯纯粹看漆面；
  - `hypoBarProgress` + `dividerDrop` 演示完整贯穿灯铺开后被上方落下的车标/饰件一分为二；
  - `overload: 1` 演示中标、竖灯、横灯、主灯与地面反光同时冲眼抢戏。
- **同机位分区控光 `zoneRelight(drawFullFn, zones, weights, ambientFloor)`**：
  - 同一构图先压暗全局至 `22%`，按口播列举顺序依次提亮局部（如中控 → 门板 → 全亮；或灯腔边界 → 邻接车漆 → 咬合全貌）。

## 4. 动态空间推演与跨媒介破框
- **遮名叠影 `silhouetteOverlap(carA, carB, p)`**：黑条遮住车名 → 化为橙/青剪影滑入同一后轮心重叠比车顶与车尾 → 分离还原并衔接 `turnSequence()` 转正脸。
- **零件拆离 `detachComponent(carImg, crop, dest, poly, offset, p)`**：原位生成暗腔阴影，零件沿物理方向平滑抽出再归位，“一个动词只配一个动作”。
- **失焦网页破框化车 `webSearchBreakout(...)`**：背景车散景失焦 → 搜索框输入 → 放大纯净无水印官方卡片 → **网页边框消隐，卡片里的车直接留在灰棚地面上成为下一幕主角**。
- **压暗评价联动提亮 `quoteStageOverlay(...)`**：下方实车压暗至 `20%` 留轮廓，上方出脱敏原句卡，提到具体部件时仅该部位柔和亮起。
- **粒子面积数据 `particleAreaChart(...)` + `lockedCounter(...)`**：黄金角有机粒子团面积直观呈现销量级差，数字在口播报完前 `76%` 进度处提前停稳。

## 5. 三步观察法与 7 条严禁反模式
- **标准观察顺序**：① 无标注纯车扫光让肉眼先发现 → ② `singleAnchorMetric()` 锁定同一轮心“旧数先退、新数再出”（同屏 ≤1 个数字）→ ③ `extractReflectionLines()` 车身退黑，只留两条高光轨迹线悬空作结。
- **严禁出现的 7 种旧版反模式**：
  1. 严禁在待观察漆面上填充半透明金色/彩色多边形（如 `#ffce8358`）；
  2. 严禁在扫光前先用青色/金色描线把“亮面/阴影”答案画在车门上；
  3. 严禁切换对比车侧面时不对齐后轮中心与真实比例；
  4. 严禁在画面上方硬贴带第三方网站水印的亮底方框截图；
  5. 严禁常驻顶栏眉标横线、常驻大号黄白 PPT 标题及车身折线文字框；
  6. 严禁口播已报完最终数字而画面计数器仍在滚动；
  7. 严禁使用高于 `0.05` 透明度的浮夸地面镜面伪倒影。
