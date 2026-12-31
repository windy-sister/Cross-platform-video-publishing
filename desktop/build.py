"""Build the Windows x64 installer from a clean staging tree (Python 3.12 x64)."""
import hashlib
from importlib.metadata import distribution
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".build"
MEDIA = "媒体工作台"
NUGET = "https://api.nuget.org/v3-flatcontainer/"
PACKAGES = {
    "python-embed.zip": (
        "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
        "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"),
    "webview.zip": (
        NUGET + "microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg",
        "ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74"),
    "inno673.zip": (
        NUGET + "tools.innosetup/6.7.3/tools.innosetup.6.7.3.nupkg",
        "f780898e402ff80612cc8d9fcb8c6e02932bd1cb4c900ffdaa31f9341cfb49f4"),
    "zh.isl": (
        "https://raw.githubusercontent.com/jrsoftware/issrc/main/Files/Languages/ChineseSimplified.isl",
        "e0b0b350e2245f3c5e65586dfe43d574f6e7f06f2261149aba284954b3fc9a8d"),
}


def fetch_packages():
    CACHE.mkdir(exist_ok=True)
    for name, (url, expected) in PACKAGES.items():
        target = CACHE / name
        if not target.is_file():
            download = target.with_suffix(".part")
            subprocess.run(["curl.exe", "-fLSs", "--retry", "2", "-o", download, url], check=True)
            download.replace(target)
        if hashlib.sha256(target.read_bytes()).hexdigest() != expected:
            raise ValueError(f"校验失败，请检查 {target}")


def copy_file(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def stage_sources(stage):
    # Only tracked app code and static assets, never a recursive copy of the pool.
    tracked = subprocess.check_output(["git", "ls-files", "-z", ".panel", MEDIA],
                                      cwd=ROOT).decode().split("\0")
    for name in tracked:
        path = Path(name)
        if not name:
            continue
        if path.parent == Path(".panel"):
            allowed = path.name in {"covers.py", "init_pool.py", "panel_features.py", "server.py", "collection_queue.py",
                                    "douyin-accounts.example.json", "index.html", "panel.css",
                                    "panel.js", "favicon.ico", "favicon.svg", "icon.png"} or path.match("douyin_*.mjs")
        elif path.parent == Path(MEDIA):
            allowed = path.suffix in {".ps1", ".mjs"} or path.name in {"package.json", "settings.json"}
        else:
            allowed = name.startswith((MEDIA + "/tools/sph/", MEDIA + "/workspace/可视化看板/",
                                       MEDIA + "/workspace/视频号复盘/", MEDIA + "/extensions/视频号扩展/")) and (
                path.suffix in {".mjs", ".html", ".css"} or
                path.name in {"app.js", "manifest.json", "background.js", "content.js", "page-bridge.js", "popup.js"})
        if allowed:
            copy_file(ROOT / path, stage / path)
    # Include collection modules referenced by local changes before they are tracked.
    for module in ("video-insights.mjs", "wechat-insights.mjs", "insight-store.mjs"):
        source = ROOT / MEDIA / module
        if source.is_file():
            copy_file(source, stage / MEDIA / module)
    copy_file(ROOT / "desktop/desktop.py", stage / ".panel/desktop.py")


def stage_node(target):
    media = ROOT / MEDIA
    for folder, files in {"node": ["node.exe", "LICENSE"], "ffmpeg": ["ffprobe.exe", "LICENSE", "README.txt"]}.items():
        for name in files:
            rel = Path("runtime") / folder / name
            copy_file(media / rel, target / rel)
    for dll in (media / "runtime/node").glob("*.dll"):
        copy_file(dll, target / "runtime/node" / dll.name)
    packages = json.loads((media / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    for name, spec in packages.items():
        if not name or (name.startswith("node_modules/@node-llama-cpp/") and
                        name != "node_modules/@node-llama-cpp/win-x64"):
            continue
        folder = media / name
        if not folder.is_dir() and spec.get("optional"):
            continue
        if json.loads((folder / "package.json").read_text(encoding="utf-8"))["version"] != spec["version"]:
            raise ValueError(f"依赖版本不一致，请先执行 npm ci：{name}")
        shutil.copytree(folder, target / name, ignore=shutil.ignore_patterns(
            "node_modules", ".git", ".env*", "*.log", "*.gguf", "gitRelease.bundle", "*.tmp"))
    node = target / "runtime/node/node.exe"
    imports = "import 'playwright-core'; import 'node-llama-cpp'; import '../.panel/douyin_collect.mjs';"
    if (target / "wechat-insights.mjs").exists():
        imports += "import './wechat-insights.mjs';"
    subprocess.run([node, "--input-type=module", "-e", imports],
                   cwd=target, check=True)
    subprocess.run([target / "runtime/ffmpeg/ffprobe.exe", "-version"], stdout=subprocess.DEVNULL, check=True)


def stage_python(target):
    with ZipFile(CACHE / "python-embed.zip") as archive:
        archive.extractall(target)
    (target / "python312._pth").write_text("python312.zip\n.\n../.panel\n", encoding="ascii")
    pillow = distribution("Pillow")
    for path in pillow.files:
        if path.suffix != ".pyc" and (path.parts[0] in ("PIL", "pillow.libs") or "licenses" in path.parts):
            copy_file(pillow.locate_file(path), target / path)
    subprocess.run([target / "python.exe", "-B", "-c", "import server, init_pool; from PIL import _imaging"],
                   cwd=target, check=True)


def build():
    if sys.version_info[:2] != (3, 12) or sys.maxsize < 2**32 or os.name != "nt":
        raise RuntimeError("请使用 Windows Python 3.12 x64 构建")
    fetch_packages()
    with TemporaryDirectory(dir=CACHE) as temp:
        stage = Path(temp) / "app"
        stage_sources(stage)
        stage_python(stage / "python")
        stage_node(stage / MEDIA)
        with ZipFile(CACHE / "webview.zip") as webview:
            for name in ("LICENSE.txt", "NOTICE.txt"):
                (stage / ("WebView2-" + name)).write_bytes(webview.read(name))
            for name in ("lib/net462/Microsoft.Web.WebView2.Core.dll",
                         "lib/net462/Microsoft.Web.WebView2.WinForms.dll", "build/native/x64/WebView2Loader.dll"):
                (stage / Path(name).name).write_bytes(webview.read(name))
        compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        subprocess.run([compiler, "/nologo", "/target:winexe", "/platform:x64", "/codepage:65001",
                        r"/win32icon:.panel\launcher.ico", "/out:" + str(stage / "Workbench.exe"),
                        "/reference:" + str(stage / "Microsoft.Web.WebView2.Core.dll"),
                        "/reference:" + str(stage / "Microsoft.Web.WebView2.WinForms.dll"),
                        ROOT / "desktop/Workbench.cs"], cwd=ROOT, check=True)
        with ZipFile(CACHE / "inno673.zip") as inno:
            inno.extractall(temp)
        subprocess.run([Path(temp) / "tools/ISCC.exe", "/Q", "/DStage=" + str(stage),
                        ROOT / "desktop/setup.iss"], cwd=ROOT, check=True)
        subprocess.run([sys.executable, "-X", "utf8", ROOT / "desktop/smoke.py", stage], check=True)


if __name__ == "__main__":
    build()
