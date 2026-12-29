"""一键初始化 auto-design-compare V2（60fps 冷灰无影棚受控光影与多车破框推演）新工程。"""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

SKILL_ROOT = Path(__file__).resolve().parents[1]
TPL = SKILL_ROOT / "template"


def main():
    ap = argparse.ArgumentParser(description="初始化 V2 60fps 冷灰无影棚汽车设计拆解工程")
    ap.add_argument("target", type=Path, help="目标工程目录，例如 ./design/film")
    ap.add_argument("--title", default="汽车工业设计拆解", help="本期内部项目名")
    args = ap.parse_args()

    dst = args.target.resolve()
    for sub in (
        "engine",
        "src",
        "scripts",
        "public/assets",
        "public/assets/layers",
        "public/sequences",
        "public/audio",
        "voice",
        "record",
        "parts",
        "qa",
        "out",
    ):
        (dst / sub).mkdir(parents=True, exist_ok=True)

    shutil.copy2(TPL / "engine" / "render.cjs", dst / "engine" / "render.cjs")
    shutil.copy2(TPL / "src" / "studio_primitives.cjs", dst / "src" / "studio_primitives.cjs")
    shutil.copy2(SKILL_ROOT / "assets" / "logo_3q.png", dst / "public" / "assets" / "logo_3q.png")
    for pyf in ("layer_prep.py", "anchor_align.py", "soundbase.py", "mix_template.py", "batch.py", "qc.py"):
        shutil.copy2(TPL / "scripts" / pyf, dst / "scripts" / pyf)

    if not (dst / "src" / "assets.json").exists():
        (dst / "src" / "assets.json").write_text(json.dumps({}, indent=2, ensure_ascii=False), encoding="utf-8")
    if not (dst / "src" / "layer_jobs.json").exists():
        (dst / "src" / "layer_jobs.json").write_text(
            json.dumps({"outputManifest": "layers_manifest.json", "jobs": []}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
    if not (dst / "src" / "anchor_config.json").exists():
        (dst / "src" / "anchor_config.json").write_text(
            json.dumps({"views": []}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
    if not (dst / "src" / "data.json").exists():
        (dst / "src" / "data.json").write_text(
            json.dumps({"title": args.title, "ts": [0.0, 5.0], "beats": [[0.0]], "cuts": [], "cues": []}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    if not (dst / "src" / "paint.cjs").exists():
        (dst / "src" / "paint.cjs").write_text(
            "'use strict';\n"
            "const { createStudio } = require('./studio_primitives.cjs');\n\n"
            "function draw(c, A, T, t, cover = false) {\n"
            "  const s = createStudio(c, A, t);\n"
            "  c.translate(0, s.Y0);\n"
            "  s.greyCoveBg(0.08);\n"
            "  s.drawMinimal3Q('top_right');\n"
            "  if (t < 3.5 || cover) s.drawAiTag('画面为AI示意');\n"
            "}\n\n"
            "module.exports = { draw };\n",
            encoding="utf-8",
        )
    print(f"[auto-design-compare V2] 灰棚控光工程初始化完成: {dst}")


if __name__ == "__main__":
    main()
