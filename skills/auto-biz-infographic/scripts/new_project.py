import argparse
import json
import os
import shutil
import subprocess as sp
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
TEMPLATE_DIR = SKILL_DIR / "template"
DEFAULT_SHARED_CANDIDATES = [
    os.environ.get("REMOTION_SHARED_MODULES", ""),
    r"d:\skill开发\02_商业复盘_Remotion\Fangchengbao_Tai7_BizReview\node_modules",
]


def find_shared_modules(cli_path: str | None) -> Path | None:
    candidates = [cli_path] if cli_path else DEFAULT_SHARED_CANDIDATES
    for c in candidates:
        if c:
            p = Path(c)
            if p.exists() and (p / ".bin" / "remotion.cmd").exists():
                return p
    return None


def main():
    parser = argparse.ArgumentParser(
        description="Initialize a new auto-biz-infographic Remotion 60fps project."
    )
    parser.add_argument("target", help="Target project directory path")
    parser.add_argument("--brand", default="3Q智能", help="Top-right brand badge text (pass '' to hide)")
    parser.add_argument("--title", default="车型商业复盘", help="Project title")
    parser.add_argument("--fps", type=int, default=60, help="Video FPS (default: 60)")
    parser.add_argument("--shared-modules", default=None, help="Optional path to shared Remotion node_modules")
    parser.add_argument("--no-link-modules", action="store_true", help="Skip junction-linking shared node_modules")
    args = parser.parse_args()

    dst = Path(args.target).resolve()
    if dst.exists():
        raise SystemExit(f"Target already exists: {dst}")

    shutil.copytree(TEMPLATE_DIR, dst)
    for sub in ("qa", "out", "publish", "voice", "public/audio", "public/assets"):
        (dst / sub).mkdir(parents=True, exist_ok=True)

    cfg_path = dst / "project.config.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    cfg["brandName"] = args.brand
    cfg["showBrand"] = bool(args.brand.strip())
    cfg["fps"] = args.fps
    cfg["title"] = args.title
    cfg_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    nm_dst = dst / "node_modules"
    shared = None if args.no_link_modules else find_shared_modules(args.shared_modules)
    if shared and not nm_dst.exists() and os.name == "nt":
        sp.run(["cmd", "/c", "mklink", "/J", str(nm_dst), str(shared)], check=True)
        print(f"Linked shared Remotion node_modules -> {nm_dst}")
    else:
        print("Note: Run `npm.cmd install` (or `npm install`) inside the project directory before rendering.")

    print(f"Project ready: {dst}")
    print(f"Brand deployed: {cfg['brandName']!r} (showBrand={cfg['showBrand']}, fps={cfg['fps']})")
    print(f'Preview: cd "{dst}" ; .\\node_modules\\.bin\\remotion.cmd studio src/index.jsx')


if __name__ == "__main__":
    main()
