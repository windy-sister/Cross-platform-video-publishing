# 物理程序音效与光学版式全帧质检规范（V2）

配套脚本：[soundbase.py](../template/scripts/soundbase.py)、[mix_template.py](../template/scripts/mix_template.py)、[batch.py](../template/scripts/batch.py)、[qc.py](../template/scripts/qc.py)。

## 1. 声音与节奏设计
- **干声拼接（`soundbase.py`）**：Fish Audio `drama-3` 冷静克制工业设计叙事口吻，`48 kHz` 采样，自动剥离首尾静音并在转折点留出 `0.35–0.50s` 呼吸停顿（原片在换观察方向前均留约半秒近静音给观众重置视线）。
- **物理微音效（`mix_template.py`）**：
  - `air`：镜头平滑推近、网页破框散景与柔光掠过漆面；
  - `tap`：单锚点参数浮现或搜索框回车（克制低电平）；
  - `latch` / `thud`：部件物理拆离归位、车标落下截断灯带、剪影落位；
  - `rule`：极简标尺展开；
  - `flecks`：粒子团展开（数字停稳瞬间收声）。
- **BGM 与响度**：自动切除配乐内部静音空洞，有人声段侧链避让，成片整体响度 **`-16.0 ± 0.5 LUFS`**，真峰值 **`≤ -1.5 dBTP`**。

## 2. V2 全帧与光学版式自动化质检（`qc.py`）
每次出片必须运行 `python scripts/qc.py <mp4路径>`，全部通过方可交付：
1. **帧级硬指标**：`1080×1920 @ 60/1 fps` BT.709，总解码帧数与 `data.json` 时间轴完全一致，`0` 时间戳跳变、`0` 音频 PTS 缝隙、非退黑抽线段 `0` 意外黑帧。
2. **毫秒级音画同步**：逐句与 `record/dry.wav` 做归一化互相关（`TM_CCORR_NORMED`），全片滞后误差 **`|lag| ≤ 15 ms`**。
3. **时长门禁**：默认成片时长 **`≤ 180.0s`**（超过 3 分钟须显式传 `--allow-longform`）。
4. **反 PPT 套壳代码与光学扫描**：
   - 自动扫描 `src/paint.cjs`，若检出旧版半透明色块遮罩（`#ffce8358` 等）或高频常驻 `eyebrow(` 顶栏套壳立即告警；
   - 自动核验 `public/assets/layers/*_mask.png` 与 `*_dark.png` 是否已生成，确保风挡/非漆面暗部均值显著低于车漆均值（`< 32`），杜绝把不发光车漆或风挡玻璃扫成日行灯。
