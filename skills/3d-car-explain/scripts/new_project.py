"""
新建 3Q 场景解说标准工程（N70 为主、理想 i8 为辅）

    python new_project.py "d:\\skill开发\\01_3Q机械解说\\<车型_主题>" --title "<标题>" --vehicle "<车型>"
"""
from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
SCRIPTS = SKILL / "scripts"

SCRIPT_TEMPLATE = {
    "meta": {
        "title": "",
        "vehicle": "",
        "voice_ref": "041fa06be79d429d88496bb304d9ded9",
        "model": "drama-3",
        "speed": 1.0,
        "temperature": 0.6,
        "top_p": 0.72,
        "scene_world": "本期场景世界：4 张写实场景（地点、光色），生成后拼成 assets/sets.png（2×2）",
        "motif": "贯穿物件 / 类比：开头埋、中间用、结尾回收",
        "pronounce": {},
        "duration_budget_sec": 0,
        "bgm": {"path": "", "id": "", "title": "", "offset": 0.0, "duck_db": 17.5},
    },
    "lines": [
        {"text": "能加油，|为什么还要背着一块|七十六度的大电池？", "direction": "calm, curious, low-key hook", "pause": 0.4},
        {"text": "Pro版五十二度电，|Max版七十六度电，|差价三万。", "direction": "calm, clear numbers", "pause": 0.3},
        {"text": "很多人以为……|其实关键在于……", "direction": "calm, measured contrast", "pause": 0.3},
        {"text": "原理一句话，|再落到你每天的用车场景。", "direction": "measured, vivid explanation", "pause": 0.3},
        {"text": "按假设算一笔账，|每一步都能数得清。", "direction": "steady, transparent calculation", "pause": 0.3},
        {"text": "所以买之前，|先问自己一个问题。", "direction": "warm, unhurried conclusion", "pause": 0.8},
    ],
}

SHOTS_JSON_TEMPLATE = [{"line": i, "shot": f"S{i:02}", "type": "A", "estimate_sec": 0, "visual": "", "camera": "", "anchor": "", "cut": ""} for i in range(len(SCRIPT_TEMPLATE["lines"]))]  # A 图解 / B 透视窗 / C 纯 3D，见 visual_mix.md

SFX_TEMPLATE = [
    {"type": "road", "line": 0, "at": 0.0, "dur": 3.0, "gain": 1.0, "_说明": "开场车辆驶入的路噪"},
    {"type": "thud", "line": 1, "at": 0.6, "gain": 1.0, "_说明": "价格卡 / 电池落位"},
    {"type": "motor", "line": 3, "at": 0.2, "gain": 1.0, "_说明": "动力路径里车轮开始转"},
    {"type": "whoosh", "line": 4, "at": 0.0, "gain": 0.8, "_说明": "换场景时的轻风声"},
]

SHOTS_TEMPLATE = """# 分镜表

开场能看到的疑问 → 解释它的动作 → 同一参照下的结果

按需要选场景与参考角度。每行写一个动作段，跨句延续时沿用镜号。删掉示例，按确认稿同步 shots.json 的行数、类型与预估时长。

| 镜号 | 句号与触发词 | 类型 / 秒 | 场景、机位与景别 | 观察点 / 固定参照 | 起幅 → 关键动作 → 落幅 | 运镜与停止时机 | 下镜接点与声音 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 示例 | 0 接触 | B / 3 | 侧跟全景到轮端近景 | 轮心 / 轮眉 | 轮胎接近凸起 → 接触 → 间距变小 | 沿轮心推近，接触前停镜 | 沿活塞杆接剖面，保留路噪 |

转场起止秒、光色和接地线填 sheets/05背景转场.tsv。按实配时间轴复核字幕、落点、轮速及音效。

| 类型 | 句号 | 预估秒 | 实际秒 | 实际占比 |
| --- | --- | --- | --- | --- |
| A 图解 | | | | |
| B 透视 | | | | |
| C 机械特写 | | | | |
"""

FILM_TEMPLATE = r'''"""__TITLE__ 场景代码（3Q 场景解说：N70 为主、理想 i8 为辅）"""
import sys
from pathlib import Path

sys.path.insert(0, r"__SCRIPTS__")
import fxkit as fx

ROOT = Path(__file__).resolve().parent
A = ROOT / "assets"
R = fx.Renderer(ROOT, out="成片_v1.mp4", model="__MODEL__")

# ---------- 资产 ----------
# sets.png：本期 4 个写实场景拼成 2×2（每格 512×768），N70 / i8 都是这样做的
SETS = fx.SceneSheet(A / "sets.png") if (A / "sets.png").exists() else None
CAR = None
if (A / "car_side.png").exists():
    CAR = fx.VehicleKit(
        side=A / "car_side.png",
        front={k: A / f"car_front_{k}.png" for k in "ab" if (A / f"car_front_{k}.png").exists()},
        top={k: A / f"car_top_{k}.png" for k in "ab" if (A / f"car_top_{k}.png").exists()},
        # hubs=((247, 391), (1084, 391)), r_out=108,   # 先跑 qa_kit.py hubs 看校验图
    )


def env(c, idx=0, teal=0):
    """场景拼图第 idx 格（缓慢漂移）；没有拼图时用程序暗场。"""
    return SETS.view(idx, c.f) if SETS else fx.teal_bg(teal)


# ---------- 第 0 句：开场亮车 ----------
@R.scene(0)
def hook(c):
    im = env(c, 0)
    if CAR:
        CAR.side(im, 540, 1405, 902 + 112 * fx.ease(c.p), sweep=True)
    fx.head(im, R.model, "栏目名")
    fx.title(im, "第一行：反差", "第二行：问题？")
    fx.subline(im, "52 kWh   /   76 kWh")
    fx.ai_tag(im)
    return im


# ---------- 第 1 句：价格对比（分格电池按分拍充满） ----------
@R.scene(1)
def price(c):
    im = env(c, 1, 1)
    fx.head(im, R.model, "上市指导价")
    fx.title(im, "A 对比 B", "差价 X 万元")
    rows = [("A    20.99 万元", "52 度", fx.MINT, 574, 13), ("B    23.99 万元", "76 度", fx.AMBER, 840, 19)]
    for k, (name, val, col, w, n) in enumerate(rows):
        y = 630 + k * 399
        fx.txt(im, 95, y, name, 53, col, "lm", 630)
        fx.txt(im, 976, y, val, 61, col, "rm", 320)
        fx.bat(im, 99, y + 90, w, 179, .72 + .28 * c.q(k), col, n, c.f)
    fx.note(im, "电池容量差 24 kWh   ·   配置也不同")
    return im


def beats(c):
    """占位：按 | 分拍逐拍亮出标签。正式制作请换成真实画面。"""
    im = fx.teal_bg(c.idx % 3)
    fx.head(im, R.model, f"第 {c.idx} 句")
    fx.title(im, f"第 {c.idx} 句标题", "第二行强调", fx.MINT)
    for k in range(min(4, len(c.line.get("marks_sec", [])))):
        q = c.q(k)
        if q > 0:
            fx.label(im, 540, 720 + k * 150 + int(54 * (1 - q)), f"第 {k + 1} 拍出现", fx.MIST, 42)
    return im


for i in range(2, len(R.lines)):
    R.scene(i)(beats)

if __name__ == "__main__":
    R.cli()
'''

README_TEMPLATE = r"""# __TITLE__

工具目录：`__SCRIPTS__`

1. 写 `script.json`（`|` 是分拍点，每拍触发一次画面变化），交用户审稿。**确认后**再往下。
2. 填 `shots.md` 和 `shots.json`，用 `python "__SCRIPTS__\qa_kit.py" mix .` 预检时长。3D 总成先交三帧及 3–5 秒样片，确认后再批量渲染。
3. 素材：`ref/` 放实拍参考和 sources.json；`assets/` 放 car_side.png、car_front_a/b.png、car_top_a/b.png、sets.png。
   `python "__SCRIPTS__\qa_kit.py" hubs assets\car_side.png` 校验轮心。
4. 配音和时间轴：
   ```powershell
   $env:FISH_API_KEY = "<密钥>"
   python "__SCRIPTS__\audio_kit.py" speak .
   python "__SCRIPTS__\audio_kit.py" track .
   ```
5. 填 `script.json` 的 `meta.bgm` 和 `sfx.json`，然后 `python "__SCRIPTS__\audio_kit.py" mix .`
6. 写 `film.py`：`python film.py --still 3` 看单帧，`--keys` 出逐句关键帧，`--preview 0 8` 片段，无参数全片。
7. 按实际转场区间抽帧（示例秒数需替换） `python "__SCRIPTS__\qa_kit.py" cuts 成片_v1.mp4 1.2-1.8 --out qa/转场.jpg`。质检：`python "__SCRIPTS__\qa_kit.py" grid 成片_v1.mp4 track.json`，按 rules.md 清单验收，填 `sheets/01逐项验收.tsv`。
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dir")
    ap.add_argument("--title", default="新视频")
    ap.add_argument("--vehicle", default="")
    a = ap.parse_args()
    root = Path(a.dir)
    if (root / "script.json").exists():
        raise SystemExit(f"{root} 已经是工程，未覆盖")
    for sub in ("ref", "assets", "voice", "qa", "sheets"):
        (root / sub).mkdir(parents=True, exist_ok=True)
    s = json.loads(json.dumps(SCRIPT_TEMPLATE))
    s["meta"]["title"], s["meta"]["vehicle"] = a.title, a.vehicle
    (root / "script.json").write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding="utf-8")
    (root / "sfx.json").write_text(json.dumps(SFX_TEMPLATE, ensure_ascii=False, indent=2), encoding="utf-8")
    (root / "shots.json").write_text(json.dumps(SHOTS_JSON_TEMPLATE, ensure_ascii=False, indent=2), encoding="utf-8")
    (root / "shots.md").write_text(SHOTS_TEMPLATE, encoding="utf-8")
    (root / "ref" / "sources.json").write_text("[]", encoding="utf-8")
    rep = {"__TITLE__": a.title, "__SCRIPTS__": str(SCRIPTS), "__MODEL__": a.vehicle or a.title}
    for name, tpl in (("film.py", FILM_TEMPLATE), ("README.md", README_TEMPLATE)):
        for k, v in rep.items():
            tpl = tpl.replace(k, v)
        (root / name).write_text(tpl, encoding="utf-8")
    for f in (SKILL / "assets" / "sheets").glob("*.tsv"):
        shutil.copy2(f, root / "sheets" / f.name)
    print("工程已创建:", root)


if __name__ == "__main__":
    main()
