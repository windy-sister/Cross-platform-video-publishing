---
name: 3d-car-explain
description: 3Q 智能汽车竖屏解说视频的风格规范、制作流程、硬性规则和可复用工具。核心形式是“图解为主 + 3D 为辅”，汽车参考权重依次为：① 小米澎程 N70（总基线）、② 凯迪拉克 CT5（顶栏版式与高精 3D 机械质感）、③ 理想 i8（多空间原理可视化）、④ 岚图泰山（沉稳配音与多腔物理拆解）、⑤ 小米 SU7（材质光影与票据组件）、少量单项参考（M4 拓扑 / 星越 L 顶视）。包含 Python 渲染内核 fxkit、Fish drama-3 配音与混音工具、Three.js 透明 3D 渲染器、工程脚手架和质检工具。常规机械解说或搭建混合图解工程时使用。N70 独立叙事模板、3Q 纯二维图解用 2d-car-explain，纯实拍剪辑用 ugc-auto-video。
---

# 3Q 汽车解说视频体系

用户指定“N70 叙事模板”或“3Q 纯二维图解”时，转到 [2d-car-explain](../2d-car-explain/SKILL.md)，跳过本页混合画面配方。常规机械解说仍以 N70 为图解参考，按本页规则执行。工作区 `AGENTS.md` 规定跨项目底线。用户本期明确要求优先。

## 先读（按顺序）

0. **[画面配方](references/visual_mix.md)**：图解 ≥ 50%、透视窗 20–35%、纯 3D ≤ 20%；按观察点选机位、动作切点与转场；整车不建 3D；3D 样片过审与退回条件。
1. [规则与验收](references/rules.md)：文案、车图、版式、背景、转场、声音（默认沉稳配音）、封面、流程关卡、质检清单 Q1–Q12、踩过的坑。
2. [风格系统](references/style.md)：分层、色彩语义、3 套背景基底、组件对照表、动效、节奏、叙事路径。
3. [制作流程](references/pipeline.md)：各阶段产物和命令。
4. [案例库与参考权重](references/cases.md)：**N70（权重1）> 凯迪拉克 CT5（权重2）> 理想 i8（权重3）> 岚图泰山（权重4）> 小米 SU7（权重5）** 及 M4 拓扑 / 星越 L 单项参考。

冲突处理：用户要求 > AGENTS.md > visual_mix.md > rules.md > style.md。发现冲突就修订条款本身，不新增平行版本或版本号。

## 工具（`scripts/`）

| 脚本 | 用途 |
| --- | --- |
| `new_project.py` | 新建标准工程（script.json 沉稳默认、shots.json 配比表、sfx.json、制作表、film.py） |
| `audio_kit.py speak / track / mix` | drama-3 配音（`meta.pronounce` 每期读音字典、默认沉稳标签）→ 时间轴 + 字幕 + **时长预算偏差提示** → BGM 闪避（短曲自动交叉淡化循环）+ 音效 + -16 LUFS |
| `fxkit.py` | 渲染内核：版式、组件、车辆合成、转场；**`callout` 安全边距引出线、`xray_window` 前轮透视、`inset_3d` 3D 小窗 + 同步读数、`load_seq` 读 3D 序列、`Renderer(warp_from=)` 换配音不重渲 3D** |
| `three_render.mjs` | Headless Chrome 离线 3D 渲染（`--alpha` 透明、帧区间并行、`--port`） |
| `qa_kit.py probe / grid --per 5 / cuts / spots / mix / edges / still / hubs` | 流信息、每句 5 帧图板、画面配比、文字出画线索、主体低变化线索、轮心校验 |
| `demo_components.py` | 组件调用范例 |

```powershell
$S = ".\skills\3d-car-explain\scripts"
$P = "python"
& $P "$S\new_project.py" ".\01_3Q机械解说\<车型_主题>" --title "<标题>" --vehicle "<车型>"
# 写 script.json → 用户审稿通过 → shots.json 逐句标 A/B/C → qa_kit mix 配比过关 → 3D 样片过审
& $P "$S\qa_kit.py" mix <工程>    # 无正式时间轴时按分段 estimate_sec 预检
& $P "$S\audio_kit.py" speak <工程>    # 密钥只从环境变量 / 官方本机配置读取
& $P "$S\audio_kit.py" track <工程>    # 打印时长预算偏差
& $P "$S\audio_kit.py" mix <工程>
& $P <工程>\film.py --still 3 ; & $P <工程>\film.py --keys ; & $P <工程>\film.py
& $P "$S\qa_kit.py" cuts <成片.mp4> <起秒-止秒> --out <转场.jpg>
& $P "$S\qa_kit.py" grid <成片.mp4> <工程>\track.json --per 5
& $P "$S\qa_kit.py" mix <工程> ; & $P "$S\qa_kit.py" edges <成片.mp4> ; & $P "$S\qa_kit.py" still <成片.mp4>
```
